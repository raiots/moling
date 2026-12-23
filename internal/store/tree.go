package store

import (
	"fmt"
	"slices"
	"time"
)

func invalid(reason string) error { return fmt.Errorf("%w：%s", ErrInvalid, reason) }

func (docs catalog) depth(parent *string, moving string) (int, error) {
	depth := 0
	for parent != nil {
		if *parent == moving {
			return 0, invalid("页面不能移到自身或后代页面下")
		}
		p, ok := docs[*parent]
		if !ok || !p.inTree() {
			return 0, invalid("父页面不存在或未进入目录")
		}
		depth++
		if depth >= 3 {
			return 0, invalid("页面层级最多为三级")
		}
		parent = p.ParentID
	}
	return depth, nil
}

func (docs catalog) height(id string) int {
	height := 1
	for _, child := range docs.siblings(&id, "") {
		height = max(height, 1+docs.height(child.DocID))
	}
	return height
}

func (s *Store) Move(id, ifMatch string, parent *string, index int) (Document, error) {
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
	if ifMatch != d.ETag() && ifMatch != `"`+docs.version()+`"` {
		return d, ErrConflict
	}
	if !d.inTree() {
		return Document{}, invalid("随记、待确认和已归档文稿不能移动")
	}
	depth, err := docs.depth(parent, id)
	if err != nil {
		return Document{}, err
	}
	if depth+docs.height(id) > 3 {
		return Document{}, invalid("移动后子页面超过三级")
	}
	next := docs.siblings(parent, id)
	if index < 0 || index > len(next) {
		return Document{}, invalid("目标位置超出范围")
	}
	changes := []Document{}
	now := time.Now().UTC()
	reorder := func(group []Document) {
		for i, item := range group {
			if item.SortOrder == i && item.DocID != id {
				continue
			}
			item.SortOrder = i
			item.revise(now)
			changes = append(changes, item)
			docs[item.DocID] = item
		}
	}
	if key(d.ParentID) != key(parent) {
		reorder(docs.siblings(d.ParentID, id))
	}
	d.ParentID = parent
	reorder(slices.Insert(next, index, d))
	return docs[id], s.commitBatch(changes, nil)
}
