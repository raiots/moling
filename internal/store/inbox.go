package store

import "time"

// 省略目标时采用建议，显式 nil 表示移到根目录。
func (s *Store) Approve(id, ifMatch string, target ...*string) (Document, error) {
	return s.ApproveAs("human:owner", id, ifMatch, target...)
}

func (s *Store) ApproveAs(actor, id, ifMatch string, target ...*string) (Document, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	docs, err := s.catalog()
	if err != nil {
		return Document{}, err
	}
	d, ok := docs[id]
	if !ok {
		return Document{}, ErrUnknown
	}
	if d.ETag() != ifMatch {
		return d, ErrConflict
	}
	if d.ReviewStatus != "pending" || len(target) > 1 {
		return Document{}, invalid("仅可处理待确认的提案")
	}

	parent := d.ProposedParentID
	if len(target) == 1 {
		parent = target[0]
	}
	if _, err := docs.depth(parent, id); err != nil {
		return Document{}, err
	}
	d.ReviewStatus = "approved"
	d.ParentID = parent
	d.SortOrder, err = docs.appendOrder(d.ParentID)
	if err != nil {
		return Document{}, err
	}
	d.ProposedParentID = nil
	d.ProposedReason = ""
	d.revise(time.Now().UTC())
	event := approval{At: d.UpdatedAt, Action: "approve", DocID: id, Revision: d.Revision, ParentID: d.ParentID, Actor: actor}
	return d, s.commitBatch([]Document{d}, &event)
}
