package store

import (
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"sync"
	"time"

	"moling/internal/durable"
)

type Store struct {
	mu             sync.Mutex
	failure        error
	data, fixtures string
	seedDemo       bool
}

func New(data, fixtures string) (*Store, error) {
	return NewWithSeed(data, fixtures, true)
}

func (s *Store) SeedDemo() bool { return s.seedDemo }

func NewWithSeed(data, fixtures string, seedDemo bool) (*Store, error) {
	src, err := os.Lstat(fixtures)
	if err != nil && (seedDemo || !errors.Is(err, os.ErrNotExist)) {
		return nil, err
	}
	if err := os.MkdirAll(data, 0700); err != nil {
		return nil, err
	}
	dst, err := os.Lstat(data)
	if err != nil {
		return nil, err
	}
	if !dst.IsDir() || src != nil && (!src.IsDir() || os.SameFile(src, dst)) {
		return nil, errors.New("data and fixtures directories must be separate")
	}
	s := &Store{data: data, fixtures: fixtures, seedDemo: seedDemo}
	if err := s.recoverBatch(); err != nil {
		return nil, err
	}
	if seedDemo {
		if err := s.seed(); err != nil {
			return nil, err
		}
	}
	return s, nil
}

func (s *Store) path(id string) string { return filepath.Join(s.data, id+".json") }

func (s *Store) Read(id string) (Document, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.checked(id)
}

func (s *Store) checked(id string) (Document, error) {
	d, err := s.read(id)
	if err != nil {
		return Document{}, err
	}
	for _, ref := range d.Citations {
		if _, err := s.read(ref); err != nil {
			return Document{}, ErrCorrupt
		}
	}
	for p, depth := d.ParentID, 1; p != nil; depth++ {
		if depth >= 3 {
			return Document{}, ErrCorrupt
		}
		parent, err := s.read(*p)
		if err != nil || !parent.inTree() {
			return Document{}, ErrCorrupt
		}
		p = parent.ParentID
	}
	return d, nil
}

func (s *Store) read(id string) (Document, error) {
	if s.failure != nil {
		return Document{}, s.failure
	}
	if id == "tokens" || id == "changesets" || !idPattern.MatchString(id) {
		return Document{}, ErrUnknown
	}
	path := s.path(id)
	data, err := regular(path)
	if !errors.Is(err, os.ErrNotExist) {
		if err != nil {
			return Document{}, err
		}
		return parseDocument(id, data)
	}
	if !s.seedDemo || !autoSeed(id) {
		return Document{}, ErrUnknown
	}
	return s.copySeed(id)
}

func (s *Store) Update(id, etag string, data []byte) (Document, error) {
	h, err := parseUpdate(data)
	if err != nil {
		return Document{}, err
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	doc, err := s.checked(id)
	if err != nil {
		return Document{}, err
	}
	if etag != doc.ETag() {
		return doc, ErrConflict
	}
	doc = doc.ClientSnapshot()
	if doc.Kind == "doc" && doc.Authorship == "ai" && h.Title != "" && h.Title == doc.AITitle {
		h.Title = ""
		h.HumanMarkdown = humanMarkdown(h.Title, *h.validatedDoc())
	}
	if doc.ReviewStatus == "archived" || doc.ReviewStatus == "pending" && h.Title != doc.Title && (h.PreviousTitle == nil || *h.PreviousTitle != doc.Title) {
		return Document{}, invalid("已归档页面或待审标题不可编辑")
	}
	if doc.inTree() {
		if _, err := s.storedCatalog(); err != nil {
			return Document{}, err
		}
	}
	if h.Tags == nil {
		h.Tags = doc.Tags
	}
	if h.Citations == nil {
		h.Citations = doc.Citations
	}
	tags, refs, ok := normalize(id, h.Tags, h.Citations)
	if !ok {
		return Document{}, ErrInvalid
	}
	for _, ref := range refs {
		if _, err := s.read(ref); err == ErrUnknown {
			return Document{}, ErrInvalid
		} else if err != nil {
			return Document{}, err
		}
	}
	if doc.repeatsDraft(h.Human) {
		return Document{}, invalid("人工稿中包含原始 AI 初稿，请重新读取文稿")
	}
	doc.Human = h.Human
	doc.Tags, doc.Citations = tags, refs
	if doc.Authorship == "ai" {
		doc.Authorship = "mixed"
	}
	doc.revise(time.Now().UTC())
	return doc, s.save(doc)
}

func (d *Document) revise(now time.Time) {
	d.Revision = fmt.Sprintf("rev-%d", d.version()+1)
	d.UpdatedAt = now
}

func (s *Store) save(doc Document) error {
	data, err := json.Marshal(doc)
	if err != nil {
		return err
	}
	return replace(s.path(doc.DocID), data)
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
	if err := os.Rename(f.Name(), path); err != nil {
		return err
	}
	return durable.SyncDir(filepath.Dir(path))
}
