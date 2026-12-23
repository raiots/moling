package store

import (
	"encoding/json"
	"errors"
	"os"
	"path/filepath"
	"reflect"
	"slices"
	"testing"
)

func library(t *testing.T) *Store {
	t.Helper()
	s, err := New(t.TempDir(), "../../fixtures")
	if err != nil {
		t.Fatal(err)
	}
	return s
}

func getDoc(t *testing.T, s *Store, id string) Document {
	t.Helper()
	d, err := s.Read(id)
	if err != nil {
		t.Fatal(id, err)
	}
	return d
}

func treeTag(t *testing.T, s *Store) string {
	t.Helper()
	list, v, err := s.List()
	if err != nil || v == "" {
		t.Fatal(v, err)
	}
	seen := map[string][]int{}
	for _, d := range list {
		if d.Kind != "doc" || d.ReviewStatus == "pending" {
			continue
		}
		parent := ""
		if d.ParentID != nil {
			parent = *d.ParentID
		}
		seen[parent] = append(seen[parent], d.SortOrder)
	}
	for p, orders := range seen {
		slices.Sort(orders)
		for i, n := range orders {
			if i != n {
				t.Fatal(p, orders)
			}
		}
	}
	return `"` + v + `"`
}

func TestTreeDepthCycleAndReorder(t *testing.T) {
	s := library(t)
	root, child, leaf := "sample", "wing-modes", "sensor-grid"
	tag := treeTag(t, s)
	for _, p := range []string{root, child, leaf} {
		if _, err := s.Move(root, tag, &p, 0); !errors.Is(err, ErrInvalid) {
			t.Fatal(p, err)
		}
	}
	if _, err := s.Create(CreateRequest{Kind: "doc", ParentID: &leaf}); !errors.Is(err, ErrInvalid) {
		t.Fatal(err)
	}
	if _, err := s.Move(leaf, tag, nil, 0); err != nil {
		t.Fatal(err)
	}
	if d := getDoc(t, s, "draft"); d.SortOrder != 1 || d.Revision != "rev-2" {
		t.Fatal(d)
	}
	if _, err := s.Move(leaf, tag, &child, 0); err != ErrConflict {
		t.Fatal(err)
	}
	if _, err := s.Move(leaf, treeTag(t, s), &child, 0); err != nil {
		t.Fatal(err)
	}
	draft := "draft"
	parent, err := s.Create(CreateRequest{Kind: "doc", ParentID: &draft})
	if err != nil {
		t.Fatal(err)
	}
	tag = treeTag(t, s)
	if _, err := s.Move(child, tag, &parent.DocID, 0); !errors.Is(err, ErrInvalid) || treeTag(t, s) != tag {
		t.Fatal(err)
	}
	if _, err := s.Move(child, tag, &draft, 0); err != nil {
		t.Fatal(err)
	}
	if d := getDoc(t, s, leaf); *d.ParentID != child {
		t.Fatal(d)
	}
	if d := getDoc(t, s, parent.DocID); d.SortOrder != 1 || d.Revision != "rev-2" {
		t.Fatal(d)
	}
	if _, err := s.Move(parent.DocID, treeTag(t, s), &draft, 0); err != nil {
		t.Fatal(err)
	}
	if d := getDoc(t, s, child); d.SortOrder != 1 {
		t.Fatal(d)
	}
	treeTag(t, s)
}

func TestMoveRenameCitationsAndRuns(t *testing.T) {
	s := library(t)
	initial := getDoc(t, s, "sample")
	memo, err := s.Create(CreateRequest{Kind: "memo", Tags: []string{" 实验 ", "实验"}})
	if err != nil || !slices.Equal(memo.Tags, []string{"实验"}) {
		t.Fatal(memo, err)
	}
	cited := []string{memo.DocID, "draft"}
	edit := func(d Document, refs []string) Document {
		t.Helper()
		d.Title = "修订稿"
		d.HumanMarkdown = humanMarkdown(d.Title, *d.validatedDoc())
		body, err := json.Marshal(struct {
			Human
			Citations []string `json:"citations,omitempty"`
		}{d.Human, refs})
		if err != nil {
			t.Fatal(err)
		}
		out, err := s.Update(d.DocID, d.ETag(), body)
		if err != nil {
			t.Fatal(err)
		}
		return out
	}
	edit(initial, append(cited, memo.DocID))
	if _, err := s.Move("wing-modes", treeTag(t, s), nil, 0); err != nil {
		t.Fatal(err)
	}
	draft := "draft"
	if _, err := s.Move("sample", treeTag(t, s), &draft, 0); err != nil {
		t.Fatal(err)
	}
	edit(getDoc(t, s, "sample"), nil)
	next, err := New(s.data, s.fixtures)
	if err != nil {
		t.Fatal(err)
	}
	d := getDoc(t, next, "sample")
	if d.Title != "修订稿" || *d.ParentID != draft || !slices.Equal(d.Citations, cited) ||
		!reflect.DeepEqual(initial.Runs, d.Runs) || !reflect.DeepEqual(initial.validatedDoc(), d.validatedDoc()) ||
		!initial.CreatedAt.Equal(d.CreatedAt) {
		t.Fatal(d)
	}
	for _, id := range []string{"sample", memo.DocID, "wing-modes", "sensor-grid"} {
		mustRead(t, filepath.Join(s.data, id+".json"))
	}
}

func TestSeedsLegacyAndSymlinks(t *testing.T) {
	s := library(t)
	path := filepath.Join(s.data, "memo-2.json")
	if err := os.Remove(path); err != nil {
		t.Fatal(err)
	}
	legacy := `{"docId":"draft","revision":"rev-9","runs":[],"updatedAt":"2026-10-10T00:00:00Z",` + update[1:]
	if err := os.WriteFile(filepath.Join(s.data, "draft.json"), []byte(legacy), 0600); err != nil {
		t.Fatal(err)
	}
	next, err := New(s.data, s.fixtures)
	if err != nil {
		t.Fatal(err)
	}
	d := getDoc(t, next, "draft")
	if d.Kind != "doc" || d.Revision != "rev-9" || d.CreatedAt.IsZero() || d.Tags == nil {
		t.Fatal(d)
	}
	if _, err := next.Read("memo-2"); err != ErrUnknown {
		t.Fatal(err)
	}
	if err := os.Symlink(filepath.Join(s.data, "draft.json"), path); err != nil {
		t.Fatal(err)
	}
	if _, err := next.Read("memo-2"); err != ErrCorrupt {
		t.Fatal(err)
	}
	if _, _, err := next.List(); err != ErrCorrupt {
		t.Fatal(err)
	}
}
