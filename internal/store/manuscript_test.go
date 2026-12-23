package store

import (
	"encoding/json"
	"errors"
	"os"
	"strings"
	"testing"
)

func TestManuscriptRequiresExactOuterKeys(t *testing.T) {
	s := library(t)
	doc := getDoc(t, s, "draft")
	before := mustRead(t, s.path(doc.DocID))
	for _, input := range []string{
		strings.Replace(update, `"humanDoc"`, `"HumanDoc"`, 1),
		strings.Replace(update, `"title"`, `"Title":"稿件","title"`, 1),
	} {
		if _, err := s.Update(doc.DocID, doc.ETag(), []byte(input)); !errors.Is(err, ErrInvalid) {
			t.Errorf("expected invalid update, got %v", err)
		}
	}
	if string(mustRead(t, s.path(doc.DocID))) != string(before) {
		t.Fatal("invalid update changed the document")
	}
	for _, name := range []string{"humanDoc", "revision", "docId"} {
		input := strings.Replace(string(before), `"`+name+`"`, `"`+strings.ToUpper(name)+`"`, 1)
		if _, err := parseDocument(doc.DocID, []byte(input)); !errors.Is(err, ErrCorrupt) {
			t.Errorf("accepted mis-cased snapshot key %s: %v", name, err)
		}
	}
}

func TestManuscriptRequiresExactNodeKeys(t *testing.T) {
	s := library(t)
	before := treeTag(t, s)
	doc := getDoc(t, s, "draft")
	for _, key := range []string{"Content", "Type", "Attrs", "Text", "Marks", "Id"} {
		t.Run(key, func(t *testing.T) {
			body := []byte(strings.ReplaceAll(update, `"`+strings.ToLower(key)+`":`, `"`+key+`":`))
			var h Human
			if err := json.Unmarshal(body, &h); err != nil {
				t.Fatal(err)
			}
			if _, err := s.Create(CreateRequest{Kind: "doc", Title: h.Title, HumanDoc: h.HumanDoc}); !errors.Is(err, ErrInvalid) {
				t.Errorf("create: %v", err)
			}
			if _, err := s.Update(doc.DocID, doc.ETag(), body); !errors.Is(err, ErrInvalid) {
				t.Errorf("update: %v", err)
			}
			if _, err := s.Propose("agent:test", ProposalRequest{Title: h.Title, HumanDoc: h.HumanDoc}); !errors.Is(err, ErrInvalid) {
				t.Errorf("propose: %v", err)
			}
			req := ChangeRequest{Title: "Add", Operations: []Operation{{Op: "create_doc", Title: h.Title, HumanDoc: h.HumanDoc}}}
			if _, err := s.CreateChangeSet(owner, req, false); !errors.Is(err, ErrInvalid) {
				t.Errorf("change set: %v", err)
			}
		})
	}
	if treeTag(t, s) != before {
		t.Fatal("invalid manuscript changed the catalog")
	}
}

func TestOversizeBlockAppendIsAtomic(t *testing.T) {
	s := library(t)
	part := strings.Repeat("x", 550000)
	doc, err := s.Create(CreateRequest{Kind: "doc", Markdown: &part})
	if err != nil {
		t.Fatal(err)
	}
	before := mustRead(t, s.path(doc.DocID))
	ops := []BlockOperation{{Op: "insert_after", Markdown: &part}}
	for _, dry := range []bool{true, false} {
		if _, err := s.PatchBlocks(doc.DocID, doc.ETag(), false, ops, dry); !errors.Is(err, ErrTooLarge) {
			t.Fatalf("dry=%t: %v", dry, err)
		}
	}
	if string(mustRead(t, s.path(doc.DocID))) != string(before) {
		t.Fatal("oversized patch changed the document")
	}
}

func TestReplacePropagatesDirectorySyncFailure(t *testing.T) {
	dir := t.TempDir()
	if err := os.Chmod(dir, 0300); err != nil {
		t.Fatal(err)
	}
	defer os.Chmod(dir, 0700)
	if file, err := os.Open(dir); err == nil {
		file.Close()
		t.Skip("directory remains readable with elevated permissions")
	} else if !errors.Is(err, os.ErrPermission) {
		t.Fatal(err)
	}
	path := dir + "/snapshot"
	if err := replace(path, []byte("new")); !errors.Is(err, os.ErrPermission) {
		t.Fatalf("expected directory sync error after rename, got %v", err)
	}
	if string(mustRead(t, path)) != "new" {
		t.Fatal("rename did not complete before directory sync")
	}
}

func TestHumanUpdateSizeIncludesNormalizedMetadata(t *testing.T) {
	s := library(t)
	req := CreateRequest{Kind: "doc", Tags: []string{""}, Citations: []string{"memo-1"}}
	h, err := manuscript("", nil, nil)
	if err != nil {
		t.Fatal(err)
	}
	base, err := json.Marshal(humanUpdate{Human: h, Tags: req.Tags, Citations: req.Citations})
	if err != nil {
		t.Fatal(err)
	}
	req.Tags[0] = strings.Repeat("x", MaxHumanUpdateBytes-len(base))
	if _, err := s.Create(req); err != nil {
		t.Fatal("rejected exact limit", err)
	}
	req.Tags[0] += "x"
	if _, err := s.Create(req); !errors.Is(err, ErrTooLarge) {
		t.Fatal("accepted one byte over the limit", err)
	}
}
