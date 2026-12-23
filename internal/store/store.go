package store

import (
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"sync"
	"time"
)

type Store struct {
	mu             sync.Mutex
	data, fixtures string
}

func New(data, fixtures string) (*Store, error) {
	src, err := os.Stat(fixtures)
	if err != nil {
		return nil, err
	}
	if err := os.MkdirAll(data, 0700); err != nil {
		return nil, err
	}
	dst, err := os.Stat(data)
	if err != nil {
		return nil, err
	}
	if !src.IsDir() || !dst.IsDir() || os.SameFile(src, dst) {
		return nil, errors.New("演示数据目录与固定样例目录须为两个独立目录")
	}
	return &Store{data: data, fixtures: fixtures}, nil
}

func (s *Store) Read(id string) (Document, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.read(id)
}

func (s *Store) read(id string) (Document, error) {
	if id != "draft" && id != "sample" {
		return Document{}, ErrUnknown
	}
	path := filepath.Join(s.data, id+".json")
	info, err := os.Lstat(path)
	seed := errors.Is(err, os.ErrNotExist)
	if err != nil && !seed {
		return Document{}, err
	}
	if !seed && !info.Mode().IsRegular() {
		return Document{}, ErrCorrupt
	}
	source := path
	if seed {
		source = filepath.Join(s.fixtures, id+".json")
	}
	data, err := os.ReadFile(source)
	if err != nil {
		return Document{}, err
	}
	doc, err := parseDocument(id, data)
	if err != nil {
		return Document{}, err
	}
	if seed {
		err = replace(path, data)
	}
	return doc, err
}

func (s *Store) Update(id, etag string, data []byte) (Document, error) {
	human, err := parseHuman(data)
	if err != nil {
		return Document{}, err
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	doc, err := s.read(id)
	if err != nil {
		return Document{}, err
	}
	if etag != doc.ETag() {
		return doc, ErrConflict
	}
	doc.Human = human
	doc.Revision = fmt.Sprintf("rev-%d", doc.version()+1)
	doc.UpdatedAt = time.Now().UTC()
	snapshot, err := json.Marshal(doc)
	if err != nil {
		return Document{}, err
	}
	return doc, replace(filepath.Join(s.data, id+".json"), snapshot)
}

func (d Document) ETag() string {
	return `"` + d.Revision + `"`
}

func replace(path string, data []byte) error {
	f, err := os.CreateTemp(filepath.Dir(path), ".snapshot-*")
	if err != nil {
		return err
	}
	defer os.Remove(f.Name())
	_, err = f.Write(data)
	if err == nil {
		err = f.Sync()
	}
	closeErr := f.Close()
	if err != nil {
		return err
	}
	if closeErr != nil {
		return closeErr
	}
	return os.Rename(f.Name(), path)
}
