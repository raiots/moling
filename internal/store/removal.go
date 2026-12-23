package store

import "time"

func (s *Store) Archive(id, ifMatch string) (Document, error) {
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
	if !root.inTree() && root.ReviewStatus != "pending" {
		return Document{}, invalid("仅可归档目录页面或待确认提案")
	}
	now := time.Now().UTC()
	var changes []Document
	var archive func(Document)
	archive = func(d Document) {
		d.ReviewStatus = "archived"
		d.ParentID, d.SortOrder = nil, 0
		d.ProposedParentID, d.ProposedReason = nil, ""
		d.revise(now)
		changes = append(changes, d)
		for _, child := range docs.siblings(&d.DocID, "") {
			archive(child)
		}
	}
	archive(root)
	if root.inTree() {
		for i, d := range docs.siblings(root.ParentID, id) {
			if d.SortOrder == i {
				continue
			}
			d.SortOrder = i
			d.revise(now)
			changes = append(changes, d)
		}
	}
	archived := changes[0]
	event := approval{At: now, Action: "archive", DocID: id, Revision: archived.Revision, Actor: "human:owner"}
	return archived, s.commitBatch(changes, &event)
}
