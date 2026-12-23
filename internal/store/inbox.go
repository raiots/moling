package store

import "time"

type approval struct {
	Time           time.Time `json:"time"`
	Action         string    `json:"action"`
	DocID          string    `json:"docId"`
	Revision       string    `json:"revision"`
	TargetParentID *string   `json:"targetParentId"`
	Actor          string    `json:"actor"`
}

// 省略目标时采用建议，显式 nil 表示移到根目录。
func (s *Store) Approve(id, ifMatch string, target ...*string) (Document, error) {
	return s.decide(id, ifMatch, "approve", target)
}

func (s *Store) Archive(id, ifMatch string) (Document, error) {
	return s.decide(id, ifMatch, "archive", nil)
}

func (s *Store) decide(id, ifMatch, action string, target []*string) (Document, error) {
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
	if action == "approve" {
		parent := d.ProposedParentID
		if len(target) == 1 {
			parent = target[0]
		}
		if _, err := docs.depth(parent, id); err != nil {
			return Document{}, err
		}
		d.ReviewStatus = "approved"
		d.ParentID = parent
		d.SortOrder = len(docs.siblings(parent, ""))
	} else {
		d.ReviewStatus = "archived"
		d.ParentID = nil
	}
	d.ProposedParentID = nil
	d.ProposedReason = ""
	d.revise(time.Now().UTC())
	event := approval{Time: d.UpdatedAt, Action: action, DocID: id, Revision: d.Revision, TargetParentID: d.ParentID, Actor: "human:owner"}
	return d, s.commitBatch([]Document{d}, &event)
}
