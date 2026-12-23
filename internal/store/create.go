package store

import (
	"crypto/rand"
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"strings"
	"time"
)

type CreateRequest struct {
	Kind          string          `json:"kind"`
	ParentID      *string         `json:"parentId"`
	Tags          []string        `json:"tags"`
	Citations     []string        `json:"citations"`
	SchemaVersion *int            `json:"schemaVersion"`
	Title         string          `json:"title"`
	HumanDoc      json.RawMessage `json:"humanDoc"`
	HumanMarkdown *string         `json:"humanMarkdown"`
}

func (s *Store) Create(req CreateRequest) (Document, error) {
	return s.CreateAs("human:owner", req)
}

func (s *Store) CreateAs(actor string, req CreateRequest) (Document, error) {
	if req.Kind != "doc" && req.Kind != "memo" || req.Kind == "memo" && req.ParentID != nil ||
		req.SchemaVersion != nil && *req.SchemaVersion != 1 {
		return Document{}, ErrInvalid
	}
	h := Human{SchemaVersion: 1, Title: req.Title, HumanDoc: req.HumanDoc}
	if h.HumanDoc == nil {
		h.HumanDoc = json.RawMessage(`{"type":"doc","content":[]}`)
	}
	node := h.validatedDoc()
	if node == nil {
		return Document{}, ErrInvalid
	}
	h.HumanMarkdown = humanMarkdown(h.Title, *node)
	if req.HumanMarkdown != nil && *req.HumanMarkdown != h.HumanMarkdown {
		return Document{}, ErrInvalid
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	docs, err := s.catalog()
	if err != nil {
		return Document{}, err
	}
	now := time.Now().UTC()
	var b [16]byte
	rand.Read(b[:])
	id := fmt.Sprintf("%s-%x", req.Kind, b)
	if _, err := os.Lstat(s.path(id)); !errors.Is(err, os.ErrNotExist) {
		return Document{}, ErrConflict
	}
	d := Document{Human: h, Metadata: humanMeta(req.Kind, now), DocID: id, Revision: "rev-1", UpdatedAt: now, Runs: []Run{}}
	d.CreatedBy = actor
	if strings.HasPrefix(actor, "agent:") {
		if req.Kind != "memo" {
			return Document{}, ErrInvalid
		}
		d.Authorship = "ai"
	}
	tags, refs, ok := normalize(id, req.Tags, req.Citations)
	if !ok || !docs.hasRefs(refs) {
		return Document{}, invalid("标签或引用无效")
	}
	d.Tags, d.Citations = tags, refs
	if d.Kind == "doc" {
		if _, err := docs.depth(req.ParentID, id); err != nil {
			return Document{}, err
		}
		d.ParentID = req.ParentID
		d.SortOrder, err = docs.appendOrder(d.ParentID)
		if err != nil {
			return Document{}, err
		}
	}
	return d, s.save(d)
}
