package store

import (
	"bytes"
	"encoding/json"
	"errors"
	"os"
	"regexp"
	"slices"
	"strings"
	"time"
	"unicode/utf8"
)

type ChangeSet struct {
	ChangeRequest
	ID                string         `json:"id"`
	Status            string         `json:"status"`
	Actor             string         `json:"actor"`
	CreatedAt         time.Time      `json:"createdAt"`
	ReviewedAt        *time.Time     `json:"reviewedAt,omitempty"`
	ReviewedBy        string         `json:"reviewedBy,omitempty"`
	RevertedAt        *time.Time     `json:"revertedAt,omitempty"`
	RevertedBy        string         `json:"revertedBy,omitempty"`
	CreatedIDs        map[int]string `json:"createdIds,omitempty"`
	Preview           []Summary      `json:"preview"`
	AppliedDocIDs     []string       `json:"appliedDocIds,omitempty"`
	BeforeSnapshots   catalog        `json:"beforeSnapshots,omitempty"`
	AfterSnapshots    catalog        `json:"afterSnapshots,omitempty"`
	RevertedSnapshots catalog        `json:"revertedSnapshots,omitempty"`
}

var changeID = regexp.MustCompile("^cr-[a-f0-9]{32}$")
var createdID = regexp.MustCompile("^doc-[a-f0-9]{32}$")

func (c ChangeSet) valid() bool {
	if !changeID.MatchString(c.ID) || c.CreatedAt.IsZero() || strings.TrimSpace(c.Title) == "" || c.Actor == "" || len(c.Operations) == 0 || len(c.Preview) == 0 {
		return false
	}
	created := map[string]bool{}
	for i, op := range c.Operations {
		if !op.valid() {
			return false
		}
		if op.Op == "create_doc" {
			id := c.CreatedIDs[i]
			if !createdID.MatchString(id) || created[id] {
				return false
			}
			created[id] = true
		}
	}
	if len(created) != len(c.CreatedIDs) {
		return false
	}
	if c.Status == "pending" {
		if c.ReviewedAt != nil || c.ReviewedBy != "" {
			return false
		}
	} else if c.ReviewedAt == nil || c.ReviewedBy == "" {
		return false
	}
	if c.Status == "reverted" {
		if c.RevertedAt == nil || c.RevertedBy == "" || len(c.RevertedSnapshots) != len(c.AppliedDocIDs) {
			return false
		}
	} else if c.RevertedAt != nil || c.RevertedBy != "" || len(c.RevertedSnapshots) > 0 {
		return false
	}
	if c.Status == "pending" || c.Status == "dismissed" {
		return len(c.AppliedDocIDs)+len(c.BeforeSnapshots)+len(c.AfterSnapshots) == 0
	}
	if c.Status != "approved" && c.Status != "reverted" || len(c.AppliedDocIDs) == 0 || len(c.BeforeSnapshots)+len(created) != len(c.AppliedDocIDs) {
		return false
	}
	if len(c.AfterSnapshots) != len(c.AppliedDocIDs) && len(c.AfterSnapshots) != len(c.Preview) {
		return false
	}
	preview := map[string]bool{}
	for _, item := range c.Preview {
		if preview[item.DocID] || !idPattern.MatchString(item.DocID) || !revisionPattern.MatchString(item.Revision) {
			return false
		}
		preview[item.DocID] = true
	}
	for id := range c.AfterSnapshots {
		if !preview[id] {
			return false
		}
	}
	for _, snapshots := range []catalog{c.BeforeSnapshots, c.AfterSnapshots, c.RevertedSnapshots} {
		for id, d := range snapshots {
			data, err := json.Marshal(d)
			if err != nil {
				return false
			}
			if _, err := parseDocument(id, data); err != nil {
				return false
			}
		}
	}
	seen := map[string]bool{}
	for _, id := range c.AppliedDocIDs {
		_, prior := c.BeforeSnapshots[id]
		if seen[id] || created[id] == prior || c.AfterSnapshots[id].DocID != id || c.Status == "reverted" && c.RevertedSnapshots[id].DocID != id {
			return false
		}
		seen[id] = true
	}
	return true
}

func decodeChanges(data []byte) ([]ChangeSet, error) {
	var list []ChangeSet
	dec := json.NewDecoder(bytes.NewReader(data))
	dec.DisallowUnknownFields()
	if !utf8.Valid(data) || !json.Valid(data) || dec.Decode(&list) != nil || list == nil {
		return nil, ErrCorrupt
	}
	seen := map[string]bool{}
	for _, c := range list {
		if seen[c.ID] || !c.valid() {
			return nil, ErrCorrupt
		}
		seen[c.ID] = true
	}
	return list, nil
}

func (s *Store) changes() ([]ChangeSet, error) {
	if s.failure != nil {
		return nil, s.failure
	}
	data, err := regular(s.path("changesets"))
	if errors.Is(err, os.ErrNotExist) {
		return []ChangeSet{}, nil
	}
	if err != nil {
		return nil, err
	}
	return decodeChanges(data)
}

func (c *ChangeSet) isolateDrafts() {
	for _, snapshots := range []catalog{c.BeforeSnapshots, c.AfterSnapshots, c.RevertedSnapshots} {
		for id, d := range snapshots {
			snapshots[id] = d.ClientSnapshot()
		}
	}
}

func (s *Store) ChangeSets(status string, summary bool) ([]ChangeSet, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	list, err := s.changes()
	if err != nil {
		return nil, err
	}
	if status != "" && status != "all" && status != "pending" && status != "history" {
		return nil, ErrInvalid
	}
	result := []ChangeSet{}
	for _, c := range list {
		if status == "pending" && c.Status != "pending" || status == "history" && c.Status == "pending" {
			continue
		}
		if summary {
			c.BeforeSnapshots, c.AfterSnapshots, c.RevertedSnapshots = nil, nil, nil
			for i := range c.Operations {
				c.Operations[i].Markdown = nil
				c.Operations[i].HumanDoc = nil
			}
		} else {
			c.isolateDrafts()
		}
		result = append(result, c)
	}
	return result, nil
}

func (s *Store) CreateChangeSet(actor string, req ChangeRequest, dry bool) (ChangeSet, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	if len(req.Operations) == 0 || len(req.Operations) > 500 || strings.TrimSpace(req.Title) == "" {
		return ChangeSet{}, ErrInvalid
	}
	docs, err := s.catalog()
	if err != nil {
		return ChangeSet{}, err
	}
	c := ChangeSet{ID: newID("cr"), ChangeRequest: req, Actor: actor, CreatedAt: time.Now().UTC(), Status: "pending", CreatedIDs: map[int]string{}}
	for i, op := range c.Operations {
		if op.Op == "create_doc" {
			c.CreatedIDs[i] = newID("doc")
		}
	}
	if _, err := c.plan(docs, c.CreatedAt); err != nil {
		return ChangeSet{}, err
	}
	c.BeforeSnapshots, c.AfterSnapshots, c.AppliedDocIDs = nil, nil, nil
	if dry {
		return c, nil
	}
	list, err := s.changes()
	if err != nil {
		return ChangeSet{}, err
	}
	return c, s.saveChanges(slices.Insert(list, 0, c), nil, nil)
}

func (s *Store) ReviewChangeSet(id, action, actor, etag string) (ChangeSet, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	list, err := s.changes()
	if err != nil {
		return ChangeSet{}, err
	}
	i := slices.IndexFunc(list, func(c ChangeSet) bool { return c.ID == id })
	if i < 0 {
		return ChangeSet{}, ErrUnknown
	}
	c := &list[i]
	if actor != "human:owner" && (action != "dismiss" || c.Actor != actor) {
		return ChangeSet{}, ErrForbidden
	}
	docs, err := s.catalog()
	if err != nil {
		return ChangeSet{}, err
	}
	now := time.Now().UTC()
	var changed []Document
	var created map[int]string
	switch action {
	case "approve", "dismiss":
		if c.Status != "pending" {
			return ChangeSet{}, ErrInvalid
		}
		c.ReviewedAt, c.ReviewedBy = &now, actor
		c.Status = "dismissed"
		if action == "approve" {
			if etag != "" && etag != `"`+docs.version()+`"` {
				return ChangeSet{}, ErrConflict
			}
			c.Status = "approved"
			changed, err = c.plan(docs, now)
			created = c.CreatedIDs
		}
	case "revert":
		if c.Status != "approved" {
			return ChangeSet{}, ErrInvalid
		}
		c.Status, c.RevertedAt, c.RevertedBy = "reverted", &now, actor
		changed, err = c.rollback(docs, now)
	default:
		return ChangeSet{}, ErrInvalid
	}
	if err != nil {
		return ChangeSet{}, err
	}
	if err := s.saveChanges(list, changed, created); err != nil {
		return ChangeSet{}, err
	}
	c.isolateDrafts()
	return *c, nil
}

func (s *Store) saveChanges(list []ChangeSet, changed []Document, created map[int]string) error {
	data, err := json.Marshal(list)
	if err != nil {
		return err
	}
	if _, err := decodeChanges(data); err != nil {
		return err
	}
	if len(changed) == 0 {
		return replace(s.path("changesets"), data)
	}
	return s.commitFiles(changed, nil, data, created)
}
