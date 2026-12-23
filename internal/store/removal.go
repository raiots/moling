package store

import (
	"slices"
	"time"
)

func (s *Store) Archive(id, ifMatch string) (Document, error) {
	return s.removePage(id, ifMatch, true)
}

func (s *Store) Delete(id, ifMatch string) (Document, error) {
	return s.removePage(id, ifMatch, false)
}

func (s *Store) removePage(id, ifMatch string, archive bool) (Document, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	docs, err := s.catalog()
	if err != nil {
		return Document{}, err
	}
	root, ok := docs[id]
	if !ok {
		return Document{}, ErrUnknown
	}
	if ifMatch != root.ETag() && (!root.inTree() || ifMatch != `"`+docs.version()+`"`) {
		return root, ErrConflict
	}
	if !root.inTree() && !(archive && root.ReviewStatus == "pending") {
		return Document{}, invalid("仅可处理目录页面或归档待确认提案")
	}
	subtree := map[string]bool{}
	var collect func(string)
	collect = func(key string) {
		subtree[key] = true
		for _, child := range docs.siblings(&key, "") {
			collect(child.DocID)
		}
	}
	collect(id)
	now := time.Now().UTC()
	changed := map[string]Document{}
	var removed []string
	var event *approval
	for key := range subtree {
		if !archive {
			removed = append(removed, key)
			continue
		}
		d := docs[key]
		d.ReviewStatus = "archived"
		d.ParentID, d.SortOrder = nil, 0
		d.ProposedParentID, d.ProposedReason = nil, ""
		changed[key] = d
	}
	if root.inTree() {
		for i, d := range docs.siblings(root.ParentID, id) {
			if d.SortOrder != i {
				d.SortOrder = i
				changed[d.DocID] = d
			}
		}
	}
	if !archive {
		for key, d := range docs {
			if subtree[key] || !slices.ContainsFunc(d.Citations, func(ref string) bool { return subtree[ref] }) {
				continue
			}
			if reordered, ok := changed[key]; ok {
				d = reordered
			}
			d.Citations = slices.DeleteFunc(d.Citations, func(ref string) bool { return subtree[ref] })
			changed[key] = d
		}
	}
	changes := make([]Document, 0, len(changed))
	for key, d := range changed {
		d.revise(now)
		changes = append(changes, d)
		if key == id {
			root = d
			event = &approval{At: now, Action: "archive", DocID: id, Revision: d.Revision, Actor: "human:owner"}
		}
	}
	return root, s.commitBatch(changes, event, removed...)
}
