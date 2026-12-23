package store

import (
	"bytes"
	"os"
	"os/exec"
	"path/filepath"
	"testing"
)

func TestDuplicateSiblingOrderPreserved(t *testing.T) {
	for _, parent := range []*string{nil, new("sample")} {
		s := library(t)
		d, err := s.Create(CreateRequest{Kind: "doc", ParentID: parent})
		if err != nil {
			t.Fatal(err)
		}
		tag := treeTag(t, s)
		d.SortOrder = 0
		if err := s.save(d); err != nil {
			t.Fatal(err)
		}
		path := s.path(d.DocID)
		bad := mustRead(t, path)
		if _, _, err := s.List(); err != ErrCorrupt {
			t.Errorf("expected duplicate sort orders to be rejected, got %v", err)
		}
		if _, err := s.Move(d.DocID, tag, nil, 0); err != ErrCorrupt {
			t.Errorf("expected move to fail with a corrupt catalog, got %v", err)
		}
		if _, err := s.Update(d.DocID, d.ETag(), []byte(update)); err != ErrCorrupt {
			t.Errorf("expected write to fail with a corrupt catalog, got %v", err)
		}
		if !bytes.Equal(mustRead(t, path), bad) {
			t.Fatal("document with duplicate sort order was overwritten")
		}
	}
}

func TestRestoreMissingSeedWithOccupiedOrder(t *testing.T) {
	for _, id := range []string{"draft", "sample"} {
		s := library(t)
		if _, err := s.Move("sensor-grid", treeTag(t, s), nil, 0); err != nil {
			t.Fatal(err)
		}
		first := mustRead(t, s.path("sensor-grid"))
		if err := os.Remove(s.path(id)); err != nil {
			t.Fatal(err)
		}
		if id == "draft" {
			getDoc(t, s, id)
		}
		treeTag(t, s)
		if !bytes.Equal(mustRead(t, s.path("sensor-grid")), first) {
			t.Fatal("restoring missing fixtures modified an existing document")
		}
	}
}

func TestAppendWithOrderGaps(t *testing.T) {
	s := library(t)
	sample := getDoc(t, s, "sample")
	sample.SortOrder = 2
	if err := s.save(sample); err != nil {
		t.Fatal(err)
	}
	d, err := s.Create(CreateRequest{Kind: "doc"})
	if err != nil || d.SortOrder != 3 {
		t.Fatal(d.SortOrder, err)
	}
	d, err = s.Approve("ai-inbox-1", `"rev-1"`, nil)
	if err != nil || d.SortOrder != 4 {
		t.Fatal(d.SortOrder, err)
	}
	if _, _, err := s.List(); err != nil {
		t.Fatal(err)
	}
}

func demoStore(t *testing.T) (*Store, func() error) {
	t.Helper()
	root := t.TempDir()
	makefile, err := filepath.Abs("../../Makefile")
	if err != nil {
		t.Fatal(err)
	}
	reset := func() error {
		cmd := exec.Command("make", "-f", makefile, "reset-demo")
		cmd.Dir = root
		return cmd.Run()
	}
	data := filepath.Join(root, ".kb-data")
	s, err := New(data, "../../fixtures")
	if err != nil {
		t.Fatal(err)
	}
	return s, reset
}

func TestResetDemo(t *testing.T) {
	s, reset := demoStore(t)
	data := s.data
	initial := treeTag(t, s)
	if _, err := s.Move("wing-modes", initial, nil, 0); err != nil {
		t.Fatal(err)
	}
	if _, err := s.Approve("ai-inbox-1", `"rev-1"`); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(s.journal(), []byte("interrupted"), 0600); err != nil {
		t.Fatal(err)
	}
	if err := reset(); err != nil {
		t.Fatal(err)
	}
	if entries, err := os.ReadDir(data); err != nil || len(entries) != 0 {
		t.Fatal(entries, err)
	}
	next, err := New(data, s.fixtures)
	if err != nil || treeTag(t, next) != initial {
		t.Fatal(err)
	}
	for _, id := range []string{"draft", "sample", "wing-modes", "sensor-grid", "memo-1", "memo-2", "ai-inbox-1"} {
		if !bytes.Equal(mustRead(t, next.path(id)), mustRead(t, filepath.Join(s.fixtures, id+".json"))) {
			t.Fatal(id)
		}
	}
	other := filepath.Join(filepath.Dir(data), "custom")
	if err := os.Rename(data, other); err != nil {
		t.Fatal(err)
	}
	if err := os.Symlink(other, data); err != nil {
		t.Fatal(err)
	}
	if reset() == nil || !bytes.Equal(mustRead(t, next.path("draft")), mustRead(t, filepath.Join(s.fixtures, "draft.json"))) {
		t.Fatal("reset accepted a symlinked directory")
	}
}

func TestResetDemoClearsHistoryAndPreservesUserData(t *testing.T) {
	s, reset := demoStore(t)
	keep := map[string][]byte{}
	for _, kind := range []string{"doc", "memo"} {
		d, err := s.Create(CreateRequest{Kind: kind, Title: "Keep"})
		if err != nil {
			t.Fatal(err)
		}
		keep[s.path(d.DocID)] = mustRead(t, s.path(d.DocID))
	}
	keep[s.path("tokens")] = []byte("[]")
	if err := os.WriteFile(s.path("tokens"), keep[s.path("tokens")], 0600); err != nil {
		t.Fatal(err)
	}
	req := ChangeRequest{Title: "Move", Operations: []Operation{{Op: "move", DocID: "wing-modes"}}}
	if _, err := s.CreateChangeSet(owner, req, false); err != nil {
		t.Fatal(err)
	}
	if err := reset(); err != nil {
		t.Fatal(err)
	}
	if _, err := os.Stat(s.path("changesets")); !os.IsNotExist(err) {
		t.Fatal("change history survived reset", err)
	}
	for path, original := range keep {
		if !bytes.Equal(mustRead(t, path), original) {
			t.Fatal("reset changed user data", path)
		}
	}
}
