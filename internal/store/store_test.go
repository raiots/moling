package store

import (
	"bytes"
	"encoding/json"
	"os"
	"path/filepath"
	"reflect"
	"strings"
	"sync"
	"testing"
)

func mustRead(t *testing.T, path string) []byte {
	t.Helper()
	data, err := os.ReadFile(path)
	if err != nil {
		t.Fatal(err)
	}
	return data
}

func newStore(t *testing.T) *Store {
	t.Helper()
	fixtures := t.TempDir()
	for _, id := range []string{"draft", "sample"} {
		path := id + ".json"
		data := mustRead(t, filepath.Join("../../fixtures", path))
		if err := os.WriteFile(filepath.Join(fixtures, path), data, 0444); err != nil {
			t.Fatal(err)
		}
	}
	s, err := New(filepath.Join(t.TempDir(), "data"), fixtures)
	if err != nil {
		t.Fatal(err)
	}
	return s
}

const update = `{"schemaVersion":1,"title":"稿件","humanDoc":{"type":"doc","content":[{"type":"paragraph","attrs":{"id":"p5"},"content":[{"type":"text","text":"正文","marks":[{"type":"bold"}]}]}]},"humanMarkdown":"# 稿件\n\n**正文**"}`

func TestAtomicSaveAndRestart(t *testing.T) {
	s := newStore(t)
	fixture := filepath.Join(s.fixtures, "sample.json")
	path := filepath.Join(s.data, "sample.json")
	original := mustRead(t, fixture)
	first, err := s.Read("sample")
	if err != nil || !bytes.Equal(original, mustRead(t, path)) {
		t.Fatal("initialization failed", err)
	}
	old, err := os.Stat(path)
	if err != nil {
		t.Fatal(err)
	}
	saved, err := s.Update("sample", first.ETag(), []byte(update))
	if err != nil || saved.Revision != "rev-2" || saved.Title != "稿件" || saved.UpdatedAt.Equal(first.UpdatedAt) {
		t.Fatal(saved, err)
	}
	current, err := os.Stat(path)
	if err != nil || os.SameFile(old, current) {
		t.Fatal("file was not replaced", err)
	}
	entries, err := os.ReadDir(s.data)
	if err != nil || len(entries) != 1 {
		t.Fatal("temporary files remain", err)
	}
	reopened, err := New(s.data, s.fixtures)
	if err != nil {
		t.Fatal(err)
	}
	doc, err := reopened.Read("sample")
	if err != nil || !reflect.DeepEqual(doc, saved) || !reflect.DeepEqual(doc.Runs, first.Runs) {
		t.Fatal("failed to restore snapshot", err)
	}
	if !bytes.Equal(original, mustRead(t, fixture)) {
		t.Fatal("fixture was modified")
	}
}

func TestConcurrentUpdates(t *testing.T) {
	s := newStore(t)
	var wg sync.WaitGroup
	results := make(chan error, 10)
	for range cap(results) {
		wg.Go(func() {
			doc, err := s.Update("draft", `"rev-1"`, []byte(update))
			if doc.Revision != "rev-2" {
				t.Errorf("unexpected revision %q", doc.Revision)
			}
			results <- err
		})
	}
	wg.Wait()
	close(results)
	successes := 0
	for err := range results {
		if err == nil {
			successes++
		} else if err != ErrConflict {
			t.Fatal(err)
		}
	}
	if successes != 1 {
		t.Fatalf("unexpected number of successful writes: %d", successes)
	}
}

func TestPreserveCorruption(t *testing.T) {
	s := newStore(t)
	path := filepath.Join(s.data, "sample.json")
	original := string(mustRead(t, filepath.Join(s.fixtures, "sample.json")))
	cases := []string{"{", "null", "{}", original + "{}", strings.Replace(original, "p3", "p1", 1),
		strings.Replace(original, "sha256:", "broken:", 1), strings.Replace(original, `"doc"`, `"text"`, 1),
		strings.Replace(original, `"title"`, `"unknown"`, 1), strings.Replace(original, `"sample"`, `"draft"`, 1),
		strings.Replace(original, `# 机翼载荷反演笔记\n\n`, "", 1)}
	for i, data := range cases {
		if err := os.WriteFile(path, []byte(data), 0600); err != nil {
			t.Fatal(err)
		}
		if _, err := s.Read("sample"); err != ErrCorrupt {
			t.Errorf("reading corrupt fixture %d: %v", i, err)
		}
		if _, err := s.Update("sample", `"rev-1"`, []byte(update)); err != ErrCorrupt {
			t.Errorf("writing corrupt fixture %d: %v", i, err)
		}
		if string(mustRead(t, path)) != data {
			t.Fatalf("corrupt file %d was overwritten", i)
		}
	}
}

func TestPathIsolation(t *testing.T) {
	s := newStore(t)
	for _, id := range []string{"", "..", "../sample", "a/b", `..\draft`, "test", "draft.json"} {
		if _, err := s.Read(id); err != ErrUnknown {
			t.Fatal(id, err)
		}
		if _, err := s.Update(id, "", []byte(update)); err != ErrUnknown {
			t.Fatal(id, err)
		}
	}
	link := filepath.Join(t.TempDir(), "alias")
	if err := os.Symlink(s.fixtures, link); err != nil {
		t.Fatal(err)
	}
	if _, err := New(link, s.fixtures); err == nil {
		t.Fatal("accepted data directory pointing to fixtures")
	}
	if err := os.Symlink(filepath.Join(s.fixtures, "draft.json"), filepath.Join(s.data, "draft.json")); err != nil {
		t.Fatal(err)
	}
	if _, err := s.Read("draft"); err != ErrCorrupt {
		t.Fatal(err)
	}
}

func TestFormattedDigest(t *testing.T) {
	const content = `[{"type":"text","text":"<机翼>&\u2028","marks":[{"type":"link","attrs":{"href":"/a?b=1&c=2"}},{"type":"bold"}]},{"type":"hardBreak"}]`
	var nodes []node
	if err := json.Unmarshal([]byte(content), &nodes); err != nil {
		t.Fatal(err)
	}
	if got := paragraphDigest(nodes); got != "sha256:6f67b45bcf4b9f6bb148ac24926cf860aa28af48e7ad0d5aa69e69392a73cdb3" {
		t.Fatal(got)
	}
}

func TestOriginDigest(t *testing.T) {
	const content = `[{"type":"text","text":"<机","marks":[{"type":"link","attrs":{"href":"/a?b=1&c=2"}},{"type":"bold"}]},
{"type":"text","text":"翼>&\u2028","marks":[{"type":"externalPaste"},{"type":"link","attrs":{"href":"/a?b=1&c=2"}},{"type":"bold"}]},
{"type":"hardBreak"}]`
	var nodes []node
	if err := json.Unmarshal([]byte(content), &nodes); err != nil {
		t.Fatal(err)
	}
	if got := paragraphDigest(nodes); got != "sha256:6f67b45bcf4b9f6bb148ac24926cf860aa28af48e7ad0d5aa69e69392a73cdb3" {
		t.Fatal(got)
	}
}
