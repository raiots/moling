package store

import (
	"bytes"
	"crypto/sha256"
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"reflect"
	"strings"
	"testing"
)

var compatVersions = map[string]string{
	"v0-m0":  "1d495856da0881e058e436c99769771866fd0cdc3d2e747952bce00725abf476",
	"v1-m1a": "938ae1ee3954f1e6fe646c916729c7012380bf6d3399d4e4a2161dd3054539cc",
}

func compatFiles(t *testing.T, dir string) map[string][]byte {
	t.Helper()
	entries, err := os.ReadDir(dir)
	if err != nil {
		t.Fatal(err)
	}
	files := make(map[string][]byte)
	for _, entry := range entries {
		files[entry.Name()] = mustRead(t, filepath.Join(dir, entry.Name()))
	}
	return files
}

func copyCompat(t *testing.T, version string) string {
	t.Helper()
	src := filepath.Join("../../testdata/compat", version)
	entries, err := os.ReadDir(src)
	if err != nil {
		t.Fatal(err)
	}
	dir := t.TempDir()
	sum := sha256.New()
	for _, entry := range entries {
		name := entry.Name()
		data := mustRead(t, filepath.Join(src, name))
		fmt.Fprintf(sum, "%s\x00%s\x00", name, data)
		if err := os.WriteFile(filepath.Join(dir, name), data, 0600); err != nil {
			t.Fatal(err)
		}
	}
	if fmt.Sprintf("%x", sum.Sum(nil)) != compatVersions[version] {
		t.Fatalf("%s frozen baseline changed, check historical files", version)
	}
	return dir
}

func openCompat(t *testing.T, dir string) *Store {
	t.Helper()
	s, err := New(dir, "../../fixtures")
	if err != nil {
		t.Fatal(err)
	}
	return s
}

func compatJSON(t *testing.T, data []byte) map[string]any {
	t.Helper()
	var fields map[string]any
	if err := json.Unmarshal(data, &fields); err != nil {
		t.Fatal(err)
	}
	return fields
}

func compatMarshal(t *testing.T, v any) []byte {
	t.Helper()
	data, err := json.Marshal(v)
	if err != nil {
		t.Fatal(err)
	}
	return data
}

type compatDocs map[string]map[string]any

func compatExpected(t *testing.T, version string, files map[string][]byte) compatDocs {
	t.Helper()
	docs := compatDocs{}
	for _, id := range []string{"draft", "sample", "wing-modes", "sensor-grid", "memo-1", "memo-2", "ai-inbox-1"} {
		name := id + ".json"
		data := files[name]
		if version == "v0-m0" && id != "draft" && id != "sample" {
			data = mustRead(t, filepath.Join("../../fixtures", name))
		}
		d := compatJSON(t, data)
		if version == "v0-m0" && (id == "draft" || id == "sample") {
			d["kind"], d["parentId"], d["sortOrder"] = "doc", nil, float64(0)
			if id == "sample" {
				d["sortOrder"] = float64(1)
			}
			d["createdAt"], d["authorship"], d["createdBy"] = d["updatedAt"], "human", "human:owner"
			d["reviewStatus"], d["proposedParentId"], d["proposedReason"] = "none", nil, ""
			d["tags"], d["citations"] = []any{}, []any{}
		}
		docs[id] = d
	}
	return docs
}

func checkCompatFields(t *testing.T, id string, got, want map[string]any) {
	t.Helper()
	for key, value := range want {
		if actual, ok := got[key]; !ok || !reflect.DeepEqual(actual, value) {
			t.Fatalf("%s.%s got %v, want %v", id, key, actual, value)
		}
	}
}

func (want compatDocs) check(t *testing.T, s *Store) {
	t.Helper()
	list, _, err := s.List()
	if err != nil || len(list) != len(want) {
		t.Fatalf("catalog returned %d snapshots, want %d, error: %v", len(list), len(want), err)
	}
	seen := map[string]bool{}
	for _, item := range list {
		id := item.DocID
		if seen[id] || want[id] == nil {
			t.Fatal("duplicate or unknown catalog ID", id)
		}
		seen[id] = true
		got := getDoc(t, s, id)
		checkCompatFields(t, id, compatJSON(t, compatMarshal(t, got)), want[id])
		if !reflect.DeepEqual(item.Metadata, got.Metadata) || item.Revision != got.Revision {
			t.Fatal("catalog does not match snapshot", id)
		}
	}
	treeTag(t, s)
}

func (want compatDocs) revised(t *testing.T, d Document, err error) {
	t.Helper()
	if err != nil {
		t.Fatal(err)
	}
	fields := want[d.DocID]
	var n int
	if _, err := fmt.Sscanf(fields["revision"].(string), "rev-%d", &n); err != nil {
		t.Fatal(err)
	}
	fields["revision"] = fmt.Sprintf("rev-%d", n+1)
	got := compatJSON(t, compatMarshal(t, d))
	if d.UpdatedAt.IsZero() || got["updatedAt"] == fields["updatedAt"] {
		t.Fatal("revision timestamp was not updated", d.DocID)
	}
	fields["updatedAt"] = got["updatedAt"]
	checkCompatFields(t, d.DocID, got, fields)
}

func TestCompatUpgrade(t *testing.T) {
	for version := range compatVersions {
		t.Run(version, func(t *testing.T) {
			dir := copyCompat(t, version)
			before := compatFiles(t, dir)
			want := compatExpected(t, version, before)
			s := openCompat(t, dir)
			want.check(t, s)
			for name, data := range before {
				if !bytes.Equal(data, mustRead(t, filepath.Join(dir, name))) {
					t.Fatal("initial read modified historical data", name)
				}
			}

			draft := want["draft"]
			for k, v := range compatJSON(t, []byte(update)) {
				draft[k] = v
			}
			saved, err := s.Update("draft", getDoc(t, s, "draft").ETag(), []byte(update))
			want.revised(t, saved, err)

			sample := getDoc(t, s, "sample")
			human := sample.Human
			human.HumanDoc = bytes.Replace(human.HumanDoc, []byte("我把"), []byte("复核后，我把"), 1)
			human.HumanMarkdown = strings.Replace(human.HumanMarkdown, "我把", "复核后，我把", 1)
			if human.HumanMarkdown == sample.HumanMarkdown {
				t.Fatal("manual edit left the second paragraph unchanged")
			}
			want["sample"]["humanDoc"] = compatJSON(t, human.HumanDoc)
			want["sample"]["humanMarkdown"] = human.HumanMarkdown
			saved, err = s.Update("sample", sample.ETag(), compatMarshal(t, human))
			want.revised(t, saved, err)

			parent := "draft"
			for index, id := range []string{"wing-modes", "sample"} {
				want[id]["parentId"], want[id]["sortOrder"] = parent, float64(index)
				moved, err := s.Move(id, treeTag(t, s), &parent, index)
				want.revised(t, moved, err)
			}
			want.check(t, s)

			const id = "ai-inbox-1"
			pending := getDoc(t, s, id)
			proposal := want[id]
			proposal["reviewStatus"], proposal["parentId"] = "approved", "sample"
			proposal["proposedParentId"], proposal["proposedReason"] = nil, ""
			approved, err := s.Approve(id, pending.ETag())
			want.revised(t, approved, err)

			next := openCompat(t, dir)
			want.check(t, next)
			for id, fields := range want {
				checkCompatFields(t, id, compatJSON(t, mustRead(t, next.path(id))), fields)
			}
			log := mustRead(t, next.logPath())
			appended, ok := bytes.CutPrefix(log, before["approvals.jsonl"])
			if !ok || bytes.Count(appended, []byte{'\n'}) != 1 || !bytes.HasSuffix(appended, []byte{'\n'}) {
				t.Fatalf("approval history changed or unexpected number of entries appended: %s", log)
			}
			checkCompatFields(t, "approvals.jsonl", compatJSON(t, appended), map[string]any{
				"action": "approve", "docId": id, "revision": approved.Revision,
				"actor": "human:owner", "parentId": "sample", "at": proposal["updatedAt"],
			})
		})
	}
}

func TestCompatCorruption(t *testing.T) {
	for version := range compatVersions {
		for _, tc := range []struct{ scenario, name, suffix string }{
			{"invalid-snapshot", "sample.json", "{"},
			{"truncated-log", "approvals.jsonl", `{"truncated":`},
			{"invalid-event", "approvals.jsonl", "{}\n"},
		} {
			t.Run(version+"/"+tc.scenario, func(t *testing.T) {
				dir := copyCompat(t, version)
				s := openCompat(t, dir)
				sample := getDoc(t, s, "sample")
				pending := getDoc(t, s, "ai-inbox-1")
				files := compatFiles(t, dir)
				files[tc.name] = append(files[tc.name], tc.suffix...)
				if err := os.WriteFile(filepath.Join(dir, tc.name), files[tc.name], 0600); err != nil {
					t.Fatal(err)
				}
				next, err := New(dir, "../../fixtures")
				if err == nil {
					if tc.name == "sample.json" {
						if _, err := next.Read("sample"); !errors.Is(err, ErrCorrupt) {
							t.Fatal("expected ErrCorrupt when reading damaged document, got", err)
						}
						_, err = next.Update("sample", sample.ETag(), []byte(update))
					} else {
						_, err = next.Approve(pending.DocID, pending.ETag())
					}
				}
				if !errors.Is(err, ErrCorrupt) {
					t.Fatal("expected corrupt data to be rejected, got", err)
				}
				if !reflect.DeepEqual(files, compatFiles(t, dir)) {
					t.Fatal("corrupt file or neighboring data was modified")
				}
			})
		}
	}
}
