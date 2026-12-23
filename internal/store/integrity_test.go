package store

import (
	"bytes"
	"encoding/json"
	"errors"
	"os"
	"slices"
	"strings"
	"testing"
)

func TestNewHierarchyAndIncomingReferences(t *testing.T) {
	s := library(t)
	var parent *string
	for depth := 1; depth <= 3; depth++ {
		d, err := s.Create(CreateRequest{Kind: "doc", ParentID: parent})
		if err != nil || key(d.ParentID) != key(parent) || d.Kind != "doc" || d.Authorship != "human" ||
			d.ReviewStatus != "none" || d.CreatedBy != "human:owner" || d.CreatedAt.IsZero() || d.Tags == nil || d.Citations == nil {
			t.Fatal(d, err)
		}
		parent = &d.DocID
	}
	if _, err := s.Create(CreateRequest{Kind: "doc", ParentID: parent}); !errors.Is(err, ErrInvalid) {
		t.Fatal(err)
	}
	refs := []string{*parent, "memo-1"}
	citing, err := s.Create(CreateRequest{Kind: "doc", Citations: refs})
	if err != nil {
		t.Fatal(err)
	}
	moved, err := s.Move(*parent, treeTag(t, s), nil, 4)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := s.Update(*parent, moved.ETag(), []byte(update)); err != nil {
		t.Fatal(err)
	}
	if d := getDoc(t, s, citing.DocID); !slices.Equal(d.Citations, refs) || d.Revision != citing.Revision {
		t.Fatal(d)
	}
	treeTag(t, s)
}

func TestMetadataDamagePreserved(t *testing.T) {
	s := library(t)
	path := s.path("memo-1")
	original := string(mustRead(t, path))
	for _, pair := range [][2]string{
		{`"kind": "memo"`, `"kind": "note"`}, {`"parentId": null`, `"parentId": "draft"`},
		{`"sortOrder": 0`, `"sortOrder": -1`}, {`"载荷反演"`, `" "`},
		{`"authorship": "human"`, `"authorship": "other"`}, {`"createdBy": "human:owner"`, `"createdBy": ""`},
		{`"reviewStatus": "none"`, `"reviewStatus": "pending"`}, {`"citations": []`, `"citations": ["missing"]`},
		{`"citations": []`, `"citations": ["memo-1"]`}, {`"tags":`, `"missing":`},
	} {
		bad := strings.Replace(original, pair[0], pair[1], 1)
		if err := os.WriteFile(path, []byte(bad), 0600); err != nil {
			t.Fatal(err)
		}
		if _, err := s.Read("memo-1"); err != ErrCorrupt {
			t.Fatal(pair, err)
		}
		if _, err := s.Update("memo-1", `"rev-1"`, []byte(update)); err != ErrCorrupt {
			t.Fatal(pair, err)
		}
		if string(mustRead(t, path)) != bad {
			t.Fatal(pair)
		}
	}
}

func TestRecoverInterruptedApproval(t *testing.T) {
	s := library(t)
	const id = "ai-inbox-1"
	before := mustRead(t, s.path(id))
	existing := []byte(`{"time":"2026-12-01T00:00:00Z","action":"archive","docId":"old","revision":"rev-2","targetParentId":null,"actor":"human:owner"}` + "\n")
	if err := os.WriteFile(s.logPath(), existing, 0600); err != nil {
		t.Fatal(err)
	}
	if _, err := s.Approve(id, `"rev-1"`); err != nil {
		t.Fatal(err)
	}
	log := mustRead(t, s.logPath())
	if !bytes.HasPrefix(log, existing) {
		t.Fatal("旧事件被改写")
	}
	undo := undoBatch{Before: map[string][]byte{id: before}, Offset: int64(len(existing)), Append: log[len(existing):]}
	data, err := json.Marshal(undo)
	if err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(s.journal(), data, 0600); err != nil {
		t.Fatal(err)
	}
	if err := os.Truncate(s.logPath(), int64(len(log)-4)); err != nil {
		t.Fatal(err)
	}
	next, err := New(s.data, s.fixtures)
	if err != nil {
		t.Fatal(err)
	}
	if !bytes.Equal(mustRead(t, next.path(id)), before) || !bytes.Equal(mustRead(t, next.logPath()), existing) {
		t.Fatal("中断审批未完整回滚")
	}
	if _, err := os.Lstat(next.journal()); !errors.Is(err, os.ErrNotExist) {
		t.Fatal(err)
	}
	d, err := next.Archive(id, `"rev-1"`)
	if err != nil || d.ReviewStatus != "archived" {
		t.Fatal(d, err)
	}
	reopened, err := New(next.data, next.fixtures)
	if err != nil {
		t.Fatal(err)
	}
	if d := getDoc(t, reopened, id); d.ReviewStatus != "archived" {
		t.Fatal(d)
	}
}

func TestStableIDBounds(t *testing.T) {
	s := library(t)
	d := getDoc(t, s, "memo-1")
	d.DocID = "A_0-" + strings.Repeat("b", 60)
	if err := s.save(d); err != nil {
		t.Fatal(err)
	}
	if got := getDoc(t, s, d.DocID); got.DocID != d.DocID {
		t.Fatal(got)
	}
	for _, id := range []string{d.DocID + "z", "-memo", "_memo", "中文", "../sample", "a/b", "a.json", "m.e"} {
		if _, err := s.Read(id); err != ErrUnknown {
			t.Fatal(id, err)
		}
	}
}

func TestRejectIncompleteLogAndChooseParent(t *testing.T) {
	s := library(t)
	id, parent := "ai-inbox-1", "wing-modes"
	initial := treeTag(t, s)
	if err := os.WriteFile(s.logPath(), []byte("{"), 0600); err != nil {
		t.Fatal(err)
	}
	if _, err := s.Approve(id, `"rev-1"`, &parent); !errors.Is(err, ErrCorrupt) {
		t.Fatal(err)
	}
	if string(mustRead(t, s.logPath())) != "{" || treeTag(t, s) != initial {
		t.Fatal("损坏日志被写入或目录发生变化")
	}
	if err := os.Remove(s.logPath()); err != nil {
		t.Fatal(err)
	}
	d, err := s.Approve(id, `"rev-1"`, &parent)
	if err != nil || key(d.ParentID) != parent || d.SortOrder != 1 {
		t.Fatal(d, err)
	}
	treeTag(t, s)
}

func TestRecoverInterruptedDeletion(t *testing.T) {
	s := library(t)
	version := treeTag(t, s)
	before := map[string][]byte{}
	ids := []string{"sample", "wing-modes", "sensor-grid"}
	for _, id := range ids {
		before[id] = mustRead(t, s.path(id))
	}
	data, err := json.Marshal(undoBatch{Before: before, Removed: ids})
	if err != nil {
		t.Fatal(err)
	}
	if err = os.WriteFile(s.journal(), data, 0600); err != nil {
		t.Fatal(err)
	}
	if err = os.WriteFile(s.deletedSeed("sample"), []byte("1\n"), 0600); err != nil {
		t.Fatal(err)
	}
	for _, id := range ids[:2] {
		if err = os.Remove(s.path(id)); err != nil {
			t.Fatal(err)
		}
	}
	next, err := New(s.data, s.fixtures)
	if err != nil || treeTag(t, next) != version {
		t.Fatal(err)
	}
	if _, err = os.Stat(s.deletedSeed("sample")); !errors.Is(err, os.ErrNotExist) {
		t.Fatal(err)
	}
	for _, id := range ids {
		if !bytes.Equal(mustRead(t, next.path(id)), before[id]) {
			t.Fatal(id)
		}
	}
}
