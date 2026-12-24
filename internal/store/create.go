package store

import (
	"encoding/json"
	"errors"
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
	Markdown      *string         `json:"markdown"`
}

type ProposalRequest struct {
	Title            string          `json:"title"`
	ProposedParentID *string         `json:"proposedParentId"`
	ProposedReason   string          `json:"proposedReason"`
	Tags             []string        `json:"tags"`
	Markdown         *string         `json:"markdown"`
	HumanDoc         json.RawMessage `json:"humanDoc"`
}

func (s *Store) Create(req CreateRequest) (Document, error) {
	return s.CreateAs("human:owner", req)
}

func (s *Store) CreateAs(actor string, req CreateRequest) (Document, error) {
	if strings.HasPrefix(actor, "agent:") && req.Kind != "memo" {
		return Document{}, ErrInvalid
	}
	return s.create(actor, req, nil)
}

func (s *Store) Propose(actor string, req ProposalRequest) (Document, error) {
	if strings.TrimSpace(req.Title) == "" {
		return Document{}, ErrInvalid
	}
	return s.create(actor, CreateRequest{Kind: "doc", Title: req.Title, Tags: req.Tags, Markdown: req.Markdown, HumanDoc: req.HumanDoc}, &req)
}

func (s *Store) create(actor string, req CreateRequest, proposal *ProposalRequest) (Document, error) {
	if req.Kind != "doc" && req.Kind != "memo" || req.Kind == "memo" && req.ParentID != nil || req.SchemaVersion != nil && *req.SchemaVersion != 1 {
		return Document{}, ErrInvalid
	}
	h, err := manuscript(req.Title, req.HumanDoc, req.Markdown)
	if err != nil || req.HumanMarkdown != nil && *req.HumanMarkdown != h.HumanMarkdown {
		return Document{}, ErrInvalid
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	docs, err := s.catalog()
	if err != nil {
		return Document{}, err
	}
	id := newID(req.Kind)
	if _, err := os.Lstat(s.path(id)); !errors.Is(err, os.ErrNotExist) {
		return Document{}, ErrConflict
	}
	d, err := docs.newDocument(id, req.Kind, actor, h, req.Tags, req.Citations, time.Now().UTC())
	if err != nil {
		return Document{}, err
	}
	if proposal != nil {
		if _, err := docs.depth(proposal.ProposedParentID, id); err != nil {
			return Document{}, err
		}
		d.Authorship, d.ReviewStatus = "ai", "pending"
		d.ProposedParentID, d.ProposedReason = proposal.ProposedParentID, proposal.ProposedReason
	} else if d.Kind == "doc" {
		if _, err := docs.depth(req.ParentID, id); err != nil {
			return Document{}, err
		}
		d.ParentID = req.ParentID
		d.SortOrder, err = docs.appendOrder(d.ParentID)
		if err != nil {
			return Document{}, err
		}
	}
	d = d.ClientSnapshot()
	return d, s.save(d)
}

func (docs catalog) newDocument(id, kind, actor string, h Human, tags, refs []string, now time.Time) (Document, error) {
	d := Document{Human: h, Metadata: humanMeta(kind, now), DocID: id, Revision: "rev-1", UpdatedAt: now, Runs: []Run{}}
	d.CreatedBy = actor
	if strings.HasPrefix(actor, "agent:") {
		d.Authorship = "ai"
	}
	tags, refs, ok := normalize(id, tags, refs)
	if !ok || !docs.hasRefs(refs) {
		return Document{}, invalid("标签或引用无效")
	}
	d.Tags, d.Citations = tags, refs
	return d, d.checkUpdateSize()
}
