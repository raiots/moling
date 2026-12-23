package store

import (
	"bytes"
	"encoding/json"
	"errors"
	"os"
	"reflect"
	"slices"
	"testing"
)

const owner = "human:owner"

func TestApprovalRefreshesSubtreeSnapshots(t *testing.T) {
	for _, test := range []struct {
		name string
		ops  []Operation
	}{
		{"move", []Operation{{Op: "move", DocID: "wing-modes"}}},
		{"nested moves", []Operation{{Op: "move", DocID: "sensor-grid", ParentID: new("wing-modes"), Index: new(1)}, {Op: "move", DocID: "wing-modes"}}},
		{"archive", []Operation{{Op: "archive", DocID: "wing-modes"}}},
	} {
		t.Run(test.name, func(t *testing.T) {
			s := library(t)
			if _, err := s.Create(CreateRequest{Kind: "doc", ParentID: new("wing-modes")}); err != nil {
				t.Fatal(err)
			}
			c, err := s.CreateChangeSet(owner, ChangeRequest{Title: "Organize", Operations: test.ops}, false)
			if err != nil {
				t.Fatal(err)
			}
			child, err := s.Create(CreateRequest{Kind: "doc", ParentID: new("wing-modes")})
			if err != nil {
				t.Fatal(err)
			}
			if _, err := s.ReviewChangeSet(c.ID, "approve", owner, ""); err != nil {
				t.Fatal(err)
			}
			list, err := openCompat(t, s.data).ChangeSets("history", false)
			if err != nil || len(list) != 1 {
				t.Fatal("missing approval", err)
			}
			approved := list[0]
			got := getDoc(t, s, child.DocID)
			if !reflect.DeepEqual(approved.AfterSnapshots[child.DocID], got) ||
				!slices.ContainsFunc(approved.Preview, func(item Summary) bool { return reflect.DeepEqual(item, got.summary()) }) {
				t.Fatal("approval did not record the latest child snapshot and preview")
			}
			if test.name == "archive" {
				if got.ReviewStatus != "archived" {
					t.Fatal("new child escaped archive")
				}
			} else if got.Revision != child.Revision {
				t.Fatal("moving the parent revised the new child")
			}
			if _, err := s.ReviewChangeSet(c.ID, "revert", owner, ""); err != nil {
				t.Fatal("unchanged subtree should revert", err)
			}
		})
	}
}

func TestRevertRejectsNewMovedSubtreeMembers(t *testing.T) {
	for _, action := range []string{"create", "move"} {
		t.Run(action, func(t *testing.T) {
			s := library(t)
			parent := "wing-modes"
			c, err := s.CreateChangeSet(owner, ChangeRequest{Title: "Move", Operations: []Operation{{Op: "move", DocID: parent}}}, false)
			if err != nil {
				t.Fatal(err)
			}
			if _, err := s.ReviewChangeSet(c.ID, "approve", owner, ""); err != nil {
				t.Fatal(err)
			}
			destination := parent
			if action == "move" {
				destination = "draft"
			}
			child, err := s.Create(CreateRequest{Kind: "doc", ParentID: &destination})
			if err != nil {
				t.Fatal(err)
			}
			if action == "move" {
				if _, err := s.Move(child.DocID, treeTag(t, s), &parent, 1); err != nil {
					t.Fatal(err)
				}
			}
			tree := treeTag(t, s)
			history := mustRead(t, s.path("changesets"))
			_, err = s.ReviewChangeSet(c.ID, "revert", owner, "")
			var conflict ChangeConflict
			if !errors.Is(err, ErrConflict) || !errors.As(err, &conflict) || conflict.DocID != child.DocID {
				t.Fatal("expected a conflict for the new descendant", err)
			}
			if treeTag(t, s) != tree || !bytes.Equal(history, mustRead(t, s.path("changesets"))) {
				t.Fatal("failed revert changed the catalog or history")
			}
		})
	}
}

func TestChangeHistoryRecovery(t *testing.T) {
	s := library(t)
	tree := treeTag(t, s)
	req := ChangeRequest{Title: "Gather", Operations: []Operation{
		{Op: "move", DocID: "draft", ParentTempID: "root"},
		{Op: "create_doc", TempID: "root", Title: "Root", Citations: []string{"memo-1"}},
	}}
	c, err := s.CreateChangeSet(owner, req, false)
	if err != nil {
		t.Fatal(err)
	}
	originals := map[string][]byte{}
	for _, d := range c.Preview {
		if d.DocID != c.CreatedIDs[1] && d.Revision != getDoc(t, s, d.DocID).Revision {
			originals[d.DocID] = mustRead(t, s.path(d.DocID))
		}
	}
	history := mustRead(t, s.path("changesets"))
	approved, err := s.ReviewChangeSet(c.ID, "approve", owner, tree)
	if err != nil {
		t.Fatal(err)
	}
	id := approved.CreatedIDs[1]
	d := getDoc(t, s, id)
	if d.Authorship != "human" || d.ReviewStatus != "approved" || d.CreatedBy != owner || d.Citations[0] != "memo-1" {
		t.Fatal(d)
	}
	if len(approved.BeforeSnapshots) != len(originals) || len(approved.AfterSnapshots) != len(originals)+1 {
		t.Fatal("incomplete snapshots")
	}
	recovered := openCompat(t, s.data)
	list, err := recovered.ChangeSets("history", false)
	if err != nil || len(list) != 1 || list[0].Status != "approved" || list[0].ReviewedAt == nil {
		t.Fatal(list, err)
	}
	undo := undoBatch{Before: originals, Changes: history, Created: map[string][]byte{id: mustRead(t, s.path(id))}}
	data, err := json.Marshal(undo)
	if err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(s.journal(), data, 0600); err != nil {
		t.Fatal(err)
	}
	next := openCompat(t, s.data)
	if treeTag(t, next) != tree || !bytes.Equal(history, mustRead(t, next.path("changesets"))) {
		t.Fatal("incomplete recovery")
	}
	if _, err := next.Read(id); !errors.Is(err, ErrUnknown) {
		t.Fatal("orphan page", err)
	}
	for id, before := range originals {
		if !bytes.Equal(before, mustRead(t, s.path(id))) {
			t.Fatal("snapshot changed during recovery", id)
		}
	}
	if _, err := next.ReviewChangeSet(c.ID, "approve", owner, tree); err != nil {
		t.Fatal(err)
	}
	if _, err := next.ReviewChangeSet(c.ID, "revert", owner, ""); err != nil {
		t.Fatal(err)
	}
	list, err = openCompat(t, s.data).ChangeSets("history", false)
	if err != nil || list[0].RevertedAt == nil || list[0].RevertedBy != owner || list[0].RevertedSnapshots[id].ReviewStatus != "archived" {
		t.Fatal(list, err)
	}
}

func TestChangeSetRejectsNewDependentsAndPreservesRuns(t *testing.T) {
	s := library(t)
	c, err := s.CreateChangeSet(owner, ChangeRequest{Title: "Add", Operations: []Operation{{Op: "create_doc", Title: "Root"}}}, false)
	if err != nil {
		t.Fatal(err)
	}
	if _, err = s.ReviewChangeSet(c.ID, "approve", owner, ""); err != nil {
		t.Fatal(err)
	}
	parent := c.CreatedIDs[0]
	child, err := s.Create(CreateRequest{Kind: "doc", ParentID: &parent})
	if err != nil {
		t.Fatal(err)
	}
	tree := treeTag(t, s)
	var conflict ChangeConflict
	if _, err = s.ReviewChangeSet(c.ID, "revert", owner, ""); !errors.As(err, &conflict) || conflict.DocID != child.DocID || treeTag(t, s) != tree {
		t.Fatal(err)
	}
	c, err = s.CreateChangeSet(owner, ChangeRequest{Title: "Reorder", Operations: []Operation{{Op: "move", DocID: "sample"}}}, false)
	if err != nil {
		t.Fatal(err)
	}
	old := getDoc(t, s, "sample")
	approved, err := s.ReviewChangeSet(c.ID, "approve", owner, tree)
	if err != nil {
		t.Fatal(err)
	}
	var run RunRequest
	if err := json.Unmarshal([]byte(`{"groups":[{"sourceId":"p1","expectedDigest":"`+old.Blocks()[0].Digest+`","action":"delete"}]}`), &run); err != nil {
		t.Fatal(err)
	}
	added, err := s.AppendRun("sample", owner, run)
	if err != nil {
		t.Fatal(err)
	}
	if _, err = s.ReviewChangeSet(approved.ID, "revert", owner, ""); err != nil {
		t.Fatal(err)
	}
	next := getDoc(t, s, "sample")
	if !reflect.DeepEqual(old.Metadata, next.Metadata) || !reflect.DeepEqual(added.Runs, next.Runs) {
		t.Fatal(next)
	}
}

func TestCorruptChangesPreserved(t *testing.T) {
	s := library(t)
	path := s.path("changesets")
	original := []byte("[{}]")
	if err := os.WriteFile(path, original, 0600); err != nil {
		t.Fatal(err)
	}
	if _, err := s.CreateChangeSet(owner, ChangeRequest{Title: "test", Operations: []Operation{{Op: "archive", DocID: "draft"}}}, false); !errors.Is(err, ErrCorrupt) {
		t.Fatal(err)
	}
	if !bytes.Equal(mustRead(t, path), original) {
		t.Fatal("corrupt history overwritten")
	}
	treeTag(t, s)
}

func TestRollbackRejectsSiblingOrderGaps(t *testing.T) {
	s := library(t)
	c, err := s.CreateChangeSet(owner, ChangeRequest{Title: "Add", Operations: []Operation{{Op: "create_doc", Title: "Root"}}}, false)
	if err != nil {
		t.Fatal(err)
	}
	if _, err = s.ReviewChangeSet(c.ID, "approve", owner, ""); err != nil {
		t.Fatal(err)
	}
	sibling, err := s.Create(CreateRequest{Kind: "doc"})
	if err != nil {
		t.Fatal(err)
	}
	tree := treeTag(t, s)
	var conflict ChangeConflict
	if _, err = s.ReviewChangeSet(c.ID, "revert", owner, ""); !errors.As(err, &conflict) || conflict.DocID != sibling.DocID || treeTag(t, s) != tree {
		t.Fatal("rollback broke sibling order", err)
	}
}

func TestRevertChecksMovedDescendantsWithoutRewritingThem(t *testing.T) {
	for _, action := range []string{"unchanged", "move", "archive", "legacy"} {
		t.Run(action, func(t *testing.T) {
			s := library(t)
			id := "sensor-grid"
			before := mustRead(t, s.path(id))
			req := ChangeRequest{Title: "Move", Operations: []Operation{{Op: "move", DocID: "wing-modes"}}}
			c, err := s.CreateChangeSet(owner, req, false)
			if err != nil {
				t.Fatal(err)
			}
			if _, err := s.ReviewChangeSet(c.ID, "approve", owner, ""); err != nil {
				t.Fatal(err)
			}
			if action == "legacy" {
				list, err := s.ChangeSets("all", false)
				if err != nil {
					t.Fatal(err)
				}
				delete(list[0].AfterSnapshots, id)
				if err := s.saveChanges(list, nil, nil); err != nil {
					t.Fatal(err)
				}
			}
			s = openCompat(t, s.data)
			switch action {
			case "legacy":
				_, err = s.Update(id, getDoc(t, s, id).ETag(), []byte(update))
			case "move":
				_, err = s.Move(id, treeTag(t, s), new("draft"), 0)
			case "archive":
				_, err = s.Archive(id, treeTag(t, s))
			}
			if err != nil {
				t.Fatal(err)
			}
			tree := treeTag(t, s)
			_, err = s.ReviewChangeSet(c.ID, "revert", owner, "")
			if action == "unchanged" {
				if err != nil || !bytes.Equal(before, mustRead(t, s.path(id))) || key(getDoc(t, s, "wing-modes").ParentID) != "sample" {
					t.Fatal("unexpected descendant rewrite on revert", err)
				}
				return
			}
			var conflict ChangeConflict
			if !errors.As(err, &conflict) || conflict.DocID != id || treeTag(t, s) != tree {
				t.Fatal("expected descendant conflict without writes", err)
			}
		})
	}
}
