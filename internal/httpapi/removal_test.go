package httpapi

import (
	"bytes"
	"encoding/json"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"testing"

	"moling/internal/store"
)

func TestArchiveSubtree(t *testing.T) {
	for _, id := range []string{"draft", "sample", "wing-modes"} {
		t.Run(id, func(t *testing.T) {
			s := start(t)
			target := docs + "/" + id + "/archive"
			archived := []string{id}
			if id == "sample" {
				archived = append(archived, "wing-modes", "sensor-grid")
			}
			if id == "wing-modes" {
				archived = append(archived, "sensor-grid")
			}
			snapshots := map[string][]byte{}
			for _, key := range archived {
				data, err := os.ReadFile(filepath.Join("../../fixtures", key+".json"))
				if err != nil {
					t.Fatal(err)
				}
				snapshots[key] = data
			}
			_, old := s.request(t, "GET", docs, "", "", 200)
			parent := "null"
			if id == "wing-modes" {
				parent = `"sample"`
			}
			s.request(t, "POST", docs, "", `{"kind":"doc","parentId":`+parent+`}`, 201)
			before, h := s.request(t, "GET", docs, "", "", 200)
			s.request(t, "POST", target, "", "", 428)
			for _, tag := range []string{old.Get("ETag"), v1, v2, "*", "rev-1"} {
				s.request(t, "POST", target, tag, "", 412)
			}
			if got, _ := s.request(t, "GET", docs, "", "", 200); got != before {
				t.Fatal("catalog changed after conflict")
			}
			s.request(t, "POST", target, h.Get("ETag"), "", 200)
			after, h2 := s.request(t, "GET", docs, "", "", 200)
			var list []store.Summary
			if h2.Get("ETag") == h.Get("ETag") || json.Unmarshal([]byte(after), &list) != nil || len(list) != 8-len(archived) {
				t.Fatal(after)
			}
			orders := map[string][]int{}
			for _, d := range list {
				if slices.Contains(archived, d.DocID) {
					t.Fatal(d)
				}
				if d.Kind != "doc" || d.ReviewStatus == "pending" {
					continue
				}
				key := ""
				if d.ParentID != nil {
					key = *d.ParentID
				}
				orders[key] = append(orders[key], d.SortOrder)
			}
			for _, group := range orders {
				slices.Sort(group)
				for i, v := range group {
					if i != v {
						t.Fatal(group)
					}
				}
			}
			reopened, err := store.New(s.data, "../../fixtures")
			if err != nil {
				t.Fatal(err)
			}
			for _, key := range archived {
				file := key + ".json"
				data, err := os.ReadFile(filepath.Join("../../fixtures", file))
				if err != nil || !bytes.Equal(data, snapshots[key]) {
					t.Fatal(file, err)
				}
				_, statErr := os.Stat(filepath.Join(s.data, file))
				d, err := reopened.Read(key)
				if statErr != nil || err != nil || d.ReviewStatus != "archived" || d.ParentID != nil || d.SortOrder != 0 || d.Revision != "rev-2" {
					t.Fatal(d, err)
				}
				s.request(t, "PUT", docs+"/"+key+"/human", v2, payload, 400)
				s.request(t, "POST", docs+"/"+key+"/archive", v1, "", 412)
			}
			log, err := os.ReadFile(filepath.Join(s.data, "approvals.jsonl"))
			var event map[string]any
			if err != nil || json.Unmarshal(log, &event) != nil || event["action"] != "archive" || event["docId"] != id || event["revision"] != "rev-2" {
				t.Fatal(string(log), err)
			}
		})
	}
}

func TestArchiveAfterChildCreated(t *testing.T) {
	s := start(t)
	root, original := s.request(t, "GET", sample, "", "", 200)
	_, old := s.request(t, "GET", docs, "", "", 200)
	data, _ := s.request(t, "POST", docs, "", `{"kind":"doc","parentId":"sample"}`, 201)
	var child store.Document
	if err := json.Unmarshal([]byte(data), &child); err != nil || child.ParentID == nil || *child.ParentID != "sample" {
		t.Fatal(data, err)
	}
	before, current := s.request(t, "GET", docs, "", "", 200)
	if old.Get("ETag") == current.Get("ETag") || original.Get("ETag") != v1 {
		t.Fatal(old, current, original)
	}
	if got, h := s.request(t, "GET", sample, "", "", 200); got != root || h.Get("ETag") != v1 {
		t.Fatal("creating a child changed the root page")
	}
	for _, tag := range []string{original.Get("ETag"), old.Get("ETag")} {
		s.request(t, "POST", sample+"/archive", tag, "", 412)
		if got, h := s.request(t, "GET", docs, "", "", 200); got != before || h.Get("ETag") != current.Get("ETag") {
			t.Fatal("archive conflict changed the catalog", tag)
		}
		if got, _ := s.request(t, "GET", docs+"/"+child.DocID, "", "", 200); got != data {
			t.Fatal("archive conflict changed the new child page", tag)
		}
	}
}

func TestArchivePendingWithTreeVersion(t *testing.T) {
	s := start(t)
	_, h := s.request(t, "GET", docs, "", "", 200)
	s.request(t, "POST", docs+"/ai-inbox-1/archive", h.Get("ETag"), "", 200)
}

func TestArchiveBoundariesAndReferences(t *testing.T) {
	s := start(t)
	before, _ := s.request(t, "GET", docs, "", "", 200)
	s.request(t, "DELETE", sample, v1, "", 405)
	if after, _ := s.request(t, "GET", docs, "", "", 200); before != after {
		t.Fatal("unsupported request changed the catalog")
	}
	s.request(t, "POST", docs+"/%2e%2e%2fsample/archive", v1, "", 400)
	s.request(t, "POST", docs+"/missing/archive", v1, "", 404)
	s.request(t, "POST", docs+"/memo-1/archive", v1, "", 200)
	data, _ := s.request(t, "POST", docs, "", `{"kind":"doc","citations":["memo-2","sensor-grid","memo-1"]}`, 201)
	var d store.Document
	if err := json.Unmarshal([]byte(data), &d); err != nil {
		t.Fatal(err)
	}
	_, h := s.request(t, "GET", docs, "", "", 200)
	s.request(t, "POST", sample+"/archive", h.Get("ETag"), "", 200)
	data, _ = s.request(t, "GET", docs+"/"+d.DocID, "", "", 200)
	if json.Unmarshal([]byte(data), &d) != nil || !slices.Equal(d.Citations, []string{"memo-2", "sensor-grid", "memo-1"}) || d.SortOrder != 1 || d.Revision != "rev-2" {
		t.Fatal(data)
	}
	s.request(t, "GET", docs, "", "", 200)
}

func TestMemoArchiveChecksRevisionAndRetainsReferences(t *testing.T) {
	w := workflow{t, start(t)}
	m := decodeResponse[store.Document](t, w.send("POST", docs, "", "", fields{"kind": "memo", "markdown": "archiveSearchTest"}, 201))
	d := decodeResponse[store.Document](t, w.send("POST", docs, "", "", fields{"kind": "doc", "citations": []string{m.DocID}}, 201))
	_, h := w.request(t, "GET", docs, "", "", 200)
	path := docs + "/" + m.DocID + "/archive"
	for _, tag := range []string{v2, h.Get("ETag")} {
		w.send("POST", path, "", tag, nil, 412)
	}
	w.send("POST", path, "", m.ETag(), nil, 200)
	list, updated := w.request(t, "GET", docs, "", "", 200)
	if h.Get("ETag") != updated.Get("ETag") || strings.Contains(list, `"docId":"`+m.DocID+`"`) || len(decodeResponse[[]store.SearchHit](t, w.send("GET", "/api/search?q=archiveSearchTest", "", "", nil, 200))) != 0 {
		t.Fatal(list)
	}
	archived := w.doc(m.DocID)
	if archived.Kind != "memo" || archived.ParentID != nil || archived.ReviewStatus != "archived" || w.doc(d.DocID).Citations[0] != m.DocID {
		t.Fatal(archived)
	}
	w.send("POST", path, "", archived.ETag(), nil, 400)
}
