package httpapi

import (
	"bytes"
	"encoding/json"
	"errors"
	"os"
	"path/filepath"
	"slices"
	"testing"

	"moling/internal/store"
)

func TestPageRemoval(t *testing.T) {
	for _, method := range []string{"POST", "DELETE"} {
		for _, id := range []string{"draft", "sample", "wing-modes"} {
			t.Run(method+"/"+id, func(t *testing.T) {
				s := start(t)
				target := docs + "/" + id
				status := 204
				if method == "POST" {
					target += "/archive"
					status = 200
				}
				removed := []string{id}
				if id == "sample" {
					removed = append(removed, "wing-modes", "sensor-grid")
				}
				if id == "wing-modes" {
					removed = append(removed, "sensor-grid")
				}
				snapshots := map[string][]byte{}
				for _, key := range removed {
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
				s.request(t, method, target, "", "", 428)
				for _, tag := range []string{old.Get("ETag"), v2, "*", "rev-1"} {
					s.request(t, method, target, tag, "", 412)
				}
				if got, _ := s.request(t, "GET", docs, "", "", 200); got != before {
					t.Fatal("冲突后目录发生变化")
				}
				tag := h.Get("ETag")
				if id == "draft" {
					tag = v1
				}
				s.request(t, method, target, tag, "", status)
				after, h2 := s.request(t, "GET", docs, "", "", 200)
				var list []store.Summary
				if h2.Get("ETag") == h.Get("ETag") || json.Unmarshal([]byte(after), &list) != nil || len(list) != 8-len(removed) {
					t.Fatal(after)
				}
				orders := map[string][]int{}
				for _, d := range list {
					if slices.Contains(removed, d.DocID) {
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
				for _, key := range removed {
					file := key + ".json"
					data, err := os.ReadFile(filepath.Join("../../fixtures", file))
					if err != nil || !bytes.Equal(data, snapshots[key]) {
						t.Fatal(file, err)
					}
					_, statErr := os.Stat(filepath.Join(s.data, file))
					d, err := reopened.Read(key)
					if method == "DELETE" {
						if !errors.Is(statErr, os.ErrNotExist) || err != store.ErrUnknown {
							t.Fatal(key, statErr, err)
						}
						s.request(t, "GET", docs+"/"+key, "", "", 404)
					} else {
						if statErr != nil || err != nil || d.ReviewStatus != "archived" || d.ParentID != nil || d.SortOrder != 0 || d.Revision != "rev-2" {
							t.Fatal(d, err)
						}
						s.request(t, "PUT", docs+"/"+key+"/human", v2, payload, 400)
						s.request(t, "POST", docs+"/"+key+"/archive", v1, "", 412)
					}
				}
				if method == "POST" {
					log, err := os.ReadFile(filepath.Join(s.data, "approvals.jsonl"))
					var event map[string]any
					if err != nil || json.Unmarshal(log, &event) != nil || event["action"] != "archive" || event["docId"] != id || event["revision"] != "rev-2" {
						t.Fatal(string(log), err)
					}
				}
			})
		}
	}
}

func TestDeleteBoundariesAndReferences(t *testing.T) {
	s := start(t)
	s.request(t, "DELETE", docs+"/%2e%2e%2fsample", v1, "", 400)
	s.request(t, "DELETE", docs+"/missing", v1, "", 404)
	for _, id := range []string{"ai-inbox-1", "memo-1"} {
		s.request(t, "DELETE", docs+"/"+id, v1, "", 400)
	}
	s.request(t, "POST", docs+"/memo-1/archive", v1, "", 400)
	data, _ := s.request(t, "POST", docs, "", `{"kind":"doc","citations":["memo-2","sensor-grid","memo-1"]}`, 201)
	var d store.Document
	if err := json.Unmarshal([]byte(data), &d); err != nil {
		t.Fatal(err)
	}
	s.request(t, "DELETE", sample, v1, "", 204)
	data, _ = s.request(t, "GET", docs+"/"+d.DocID, "", "", 200)
	if json.Unmarshal([]byte(data), &d) != nil || !slices.Equal(d.Citations, []string{"memo-2", "memo-1"}) || d.SortOrder != 1 || d.Revision != "rev-2" {
		t.Fatal(data)
	}
	s.request(t, "GET", docs, "", "", 200)
}
