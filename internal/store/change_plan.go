package store

import (
	"encoding/json"
	"maps"
	"slices"
	"strings"
	"time"
)

type Operation struct {
	Op           string          `json:"op"`
	DocID        string          `json:"docId,omitempty"`
	TempID       string          `json:"tempId,omitempty"`
	Title        string          `json:"title,omitempty"`
	ParentID     *string         `json:"parentId,omitempty"`
	ParentTempID string          `json:"parentTempId,omitempty"`
	Index        *int            `json:"index,omitempty"`
	Tags         []string        `json:"tags,omitempty"`
	Citations    []string        `json:"citations,omitempty"`
	Markdown     *string         `json:"markdown,omitempty"`
	HumanDoc     json.RawMessage `json:"humanDoc,omitempty"`
}

type ChangeRequest struct {
	Title      string      `json:"title"`
	Reason     string      `json:"reason"`
	Operations []Operation `json:"operations"`
}

func (op Operation) valid() bool {
	if op.ParentID != nil && op.ParentTempID != "" {
		return false
	}
	if op.Op == "create_doc" {
		return op.DocID == "" && op.Index == nil && strings.TrimSpace(op.Title) != "" && (op.TempID == "" || idPattern.MatchString(op.TempID))
	}
	if op.Title != "" || op.TempID != "" || op.Tags != nil || op.Citations != nil || op.Markdown != nil || op.HumanDoc != nil || op.DocID == "" {
		return false
	}
	return op.Op == "move" || op.Op == "archive" && op.Index == nil && op.ParentID == nil && op.ParentTempID == ""
}

func (docs catalog) renumber(items []Document) {
	for index, item := range items {
		item.SortOrder = index
		docs[item.DocID] = item
	}
}

func (docs catalog) position(d Document, parent *string, index *int) error {
	if d.inTree() && key(d.ParentID) != key(parent) {
		docs.renumber(docs.siblings(d.ParentID, d.DocID))
	}
	next := docs.siblings(parent, d.DocID)
	at := len(next)
	if index != nil {
		at = *index
	}
	if at < 0 || at > len(next) {
		return invalid("目标位置超出范围")
	}
	d.ParentID = parent
	docs.renumber(slices.Insert(next, at, d))
	return nil
}

func (docs catalog) collectSubtree(id string, ids map[string]bool) bool {
	if ids[id] {
		return false
	}
	ids[id] = true
	for _, child := range docs.siblings(&id, "") {
		if !docs.collectSubtree(child.DocID, ids) {
			return false
		}
	}
	return true
}

func samePosition(a, b Document) bool {
	return key(a.ParentID) == key(b.ParentID) && a.SortOrder == b.SortOrder && a.ReviewStatus == b.ReviewStatus
}

func (c *ChangeSet) subtreeRoots() map[string]bool {
	roots := map[string]bool{}
	for i, op := range c.Operations {
		switch op.Op {
		case "move":
			roots[op.DocID] = true
		case "create_doc":
			roots[c.CreatedIDs[i]] = true
		}
	}
	return roots
}

func (docs catalog) hasAncestor(parent *string, roots map[string]bool) bool {
	for parent != nil {
		if roots[*parent] {
			return true
		}
		parent = docs[*parent].ParentID
	}
	return false
}

func (c *ChangeSet) plan(original catalog, now time.Time) ([]Document, error) {
	docs := maps.Clone(original)
	ids := map[string]string{}
	targets, archive := map[string]bool{}, map[string]bool{}
	for i, op := range c.Operations {
		if !op.valid() {
			return nil, ErrInvalid
		}
		if op.Op == "create_doc" {
			if op.TempID != "" && ids[op.TempID] != "" {
				return nil, ErrInvalid
			}
			ids[op.TempID] = c.CreatedIDs[i]
			continue
		}
		if targets[op.DocID] || !docs[op.DocID].inTree() {
			return nil, ErrInvalid
		}
		targets[op.DocID] = true
		if op.Op == "archive" && !original.collectSubtree(op.DocID, archive) {
			return nil, ErrInvalid
		}
	}

	for id := range archive {
		d := docs[id]
		d.ReviewStatus = "archived"
		d.ParentID, d.SortOrder = nil, 0
		docs[id] = d
	}
	for _, op := range c.Operations {
		if op.Op == "archive" {
			docs.renumber(docs.siblings(original[op.DocID].ParentID, ""))
		}
	}
	for i, op := range c.Operations {
		if op.Op == "archive" {
			continue
		}
		parent := op.ParentID
		if op.ParentTempID != "" {
			id, ok := ids[op.ParentTempID]
			if !ok {
				return nil, ErrInvalid
			}
			parent = &id
		}
		d := docs[op.DocID]
		if op.Op == "create_doc" {
			id := c.CreatedIDs[i]
			if docs[id].DocID != "" || !idPattern.MatchString(id) {
				return nil, ErrInvalid
			}
			h, err := manuscript(op.Title, op.HumanDoc, op.Markdown)
			if err != nil {
				return nil, err
			}
			d, err = original.newDocument(id, "doc", c.Actor, h, op.Tags, op.Citations, now)
			if err != nil {
				return nil, err
			}
			d = d.ClientSnapshot()
			d.ReviewStatus = "approved"
			d.ParentID = parent
		} else if archive[op.DocID] {
			return nil, ErrInvalid
		}
		if err := docs.position(d, parent, op.Index); err != nil {
			return nil, err
		}
	}
	c.BeforeSnapshots, c.AfterSnapshots = catalog{}, catalog{}
	c.AppliedDocIDs = nil
	c.Preview = nil
	roots := c.subtreeRoots()
	var changed []Document
	for _, id := range slices.Sorted(maps.Keys(docs)) {
		d := docs[id]
		if _, err := docs.depth(d.ParentID, id); err != nil {
			return nil, err
		}
		old, exists := original[id]
		if !exists || targets[id] || !samePosition(d, old) {
			if exists {
				c.BeforeSnapshots[id] = old
				d.revise(now)
			}
			c.AppliedDocIDs = append(c.AppliedDocIDs, id)
			changed = append(changed, d)
		} else if !docs.hasAncestor(d.ParentID, roots) {
			continue
		}
		c.AfterSnapshots[id] = d
		c.Preview = append(c.Preview, d.summary())
	}
	return changed, nil
}

type ChangeConflict struct{ DocID string }

func (e ChangeConflict) Error() string { return "document changed: " + e.DocID }
func (e ChangeConflict) Unwrap() error { return ErrConflict }

func (c *ChangeSet) rollback(original catalog, now time.Time) ([]Document, error) {
	approved := make(map[string]bool, len(c.Preview))
	for _, item := range c.Preview {
		id := item.DocID
		approved[id] = true
		after, recorded := c.AfterSnapshots[id]
		if !recorded {
			// 早期变更单仅在批准预览中保存未改写的子页。
			after = Document{Revision: item.Revision, Metadata: item.Metadata}
		}
		d, ok := original[id]
		if !ok || d.Revision != after.Revision || !samePosition(d, after) {
			return nil, ChangeConflict{id}
		}
	}
	roots := c.subtreeRoots()
	ids := slices.Sorted(maps.Keys(original))
	for _, id := range ids {
		if !approved[id] && original.hasAncestor(original[id].ParentID, roots) {
			return nil, ChangeConflict{id}
		}
	}
	docs := maps.Clone(original)
	var changed []Document
	c.RevertedSnapshots = catalog{}
	for _, id := range c.AppliedDocIDs {
		d := docs[id]
		if before, ok := c.BeforeSnapshots[id]; ok {
			d.ParentID, d.SortOrder, d.ReviewStatus = before.ParentID, before.SortOrder, before.ReviewStatus
		} else {
			d.ParentID, d.SortOrder, d.ReviewStatus = nil, 0, "archived"
		}
		d.revise(now)
		docs[id] = d
		c.RevertedSnapshots[id] = d
		changed = append(changed, d)
	}
	type position struct {
		parent string
		order  int
	}
	seen := map[position]string{}
	counts := map[string]int{}
	for _, id := range ids {
		d := docs[id]
		if !d.inTree() {
			continue
		}
		pos := position{key(d.ParentID), d.SortOrder}
		if seen[pos] != "" {
			if _, affected := c.AfterSnapshots[id]; affected {
				return nil, ChangeConflict{seen[pos]}
			}
			return nil, ChangeConflict{id}
		}
		seen[pos] = id
		counts[pos.parent]++
		if _, err := docs.depth(d.ParentID, id); err != nil {
			return nil, ChangeConflict{id}
		}
	}
	for pos, id := range seen {
		if pos.order >= counts[pos.parent] {
			return nil, ChangeConflict{id}
		}
	}
	return changed, nil
}
