package store

import (
	"errors"
	"os"
	"path/filepath"
)

func regular(path string) ([]byte, error) {
	info, err := os.Lstat(path)
	if err != nil {
		return nil, err
	}
	if !info.Mode().IsRegular() {
		return nil, ErrCorrupt
	}
	return os.ReadFile(path)
}

func autoSeed(id string) bool                 { return id == "draft" || id == "sample" }
func (s *Store) deletedSeed(id string) string { return filepath.Join(s.data, ".deleted-"+id) }

func (s *Store) copySeed(id string) (Document, error) {
	if autoSeed(id) {
		if _, err := regular(s.deletedSeed(id)); err == nil {
			return Document{}, ErrUnknown
		} else if !errors.Is(err, os.ErrNotExist) {
			return Document{}, err
		}
	}
	data, err := regular(filepath.Join(s.fixtures, id+".json"))
	if err != nil {
		return Document{}, err
	}
	doc, err := parseDocument(id, data)
	if err != nil {
		return Document{}, err
	}
	if doc.inTree() {
		docs, err := s.storedCatalog()
		if err != nil {
			return Document{}, err
		}
		used := map[int]bool{}
		for _, d := range docs.siblings(doc.ParentID, "") {
			used[d.SortOrder] = true
		}
		if used[doc.SortOrder] {
			doc.SortOrder = 0
			for used[doc.SortOrder] {
				doc.SortOrder++
			}
			return doc, s.save(doc)
		}
	}
	return doc, replace(s.path(id), data)
}

func (s *Store) seed() error {
	marker := filepath.Join(s.data, ".seeded")
	if _, err := regular(marker); !errors.Is(err, os.ErrNotExist) {
		return err
	}
	ids := []string{"wing-modes", "sensor-grid", "memo-1", "memo-2", "ai-inbox-1"}
	if _, err := os.Lstat(filepath.Join(s.fixtures, ids[0]+".json")); errors.Is(err, os.ErrNotExist) {
		return nil
	}
	for _, id := range append([]string{"draft", "sample"}, ids...) {
		_, err := os.Lstat(s.path(id))
		if err == nil {
			continue
		}
		if !errors.Is(err, os.ErrNotExist) {
			return err
		}
		if _, err := s.copySeed(id); err != nil && err != ErrUnknown {
			return err
		}
	}
	return replace(marker, []byte("1\n"))
}
