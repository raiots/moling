package store

import (
	"cmp"
	"crypto/sha256"
	"fmt"
	"maps"
	"os"
	"slices"
	"strings"
	"time"
)

type Summary struct {
	Metadata
	DocID     string    `json:"docId"`
	Title     string    `json:"title"`
	Revision  string    `json:"revision"`
	UpdatedAt time.Time `json:"updatedAt"`
	HasPolish bool      `json:"hasPolish"`
	Excerpt   string    `json:"excerpt"`
}

type catalog map[string]Document

func (s *Store) storedCatalog() (catalog, error) {
	if s.failure != nil {
		return nil, s.failure
	}
	type position struct {
		parent string
		order  int
	}
	seen := map[position]bool{}
	docs := catalog{}
	entries, err := os.ReadDir(s.data)
	if err != nil {
		return nil, err
	}
	for _, e := range entries {
		id, ok := strings.CutSuffix(e.Name(), ".json")
		if !ok || !idPattern.MatchString(id) {
			continue
		}
		data, err := regular(s.path(id))
		if err != nil {
			return nil, err
		}
		d, err := parseDocument(id, data)
		if err != nil {
			return nil, err
		}
		if d.inTree() {
			pos := position{key(d.ParentID), d.SortOrder}
			if seen[pos] {
				return nil, ErrCorrupt
			}
			seen[pos] = true
		}
		docs[id] = d
	}
	return docs, nil
}

func (s *Store) catalog() (catalog, error) {
	docs, err := s.storedCatalog()
	if err != nil {
		return nil, err
	}
	for _, id := range []string{"draft", "sample"} {
		if _, ok := docs[id]; ok {
			continue
		}
		d, err := s.copySeed(id)
		if err == ErrUnknown {
			continue
		}
		if err != nil {
			return nil, err
		}
		docs[id] = d
	}
	for _, d := range docs {
		if !docs.hasRefs(d.Citations) {
			return nil, ErrCorrupt
		}
		if _, err := docs.depth(d.ParentID, d.DocID); err != nil {
			return nil, ErrCorrupt
		}
	}
	return docs, nil
}

func (docs catalog) hasRefs(refs []string) bool {
	for _, ref := range refs {
		if _, ok := docs[ref]; !ok {
			return false
		}
	}
	return true
}

func (docs catalog) version() string {
	h := sha256.New()
	for _, id := range slices.Sorted(maps.Keys(docs)) {
		d := docs[id]
		if d.inTree() {
			fmt.Fprintf(h, "%s:%s:%d:%s\n", id, key(d.ParentID), d.SortOrder, d.Revision)
		}
	}
	return fmt.Sprintf("tree-%x", h.Sum(nil))
}

func key(p *string) string {
	if p == nil {
		return ""
	}
	return *p
}

func (docs catalog) siblings(parent *string, except string) []Document {
	siblings := []Document{}
	for _, d := range docs {
		if d.DocID != except && d.inTree() && key(d.ParentID) == key(parent) {
			siblings = append(siblings, d)
		}
	}
	slices.SortFunc(siblings, func(a, b Document) int {
		return cmp.Or(cmp.Compare(a.SortOrder, b.SortOrder), cmp.Compare(a.DocID, b.DocID))
	})
	return siblings
}

func (docs catalog) appendOrder(parent *string) (int, error) {
	next := 0
	for _, d := range docs {
		if d.inTree() && key(d.ParentID) == key(parent) && d.SortOrder >= next {
			next = d.SortOrder + 1
			if next < 0 {
				return 0, ErrCorrupt
			}
		}
	}
	return next, nil
}

func (d Document) summary() Summary {
	body := d.HumanMarkdown
	if d.Title != "" {
		body = strings.TrimPrefix(body, "# "+escapeText(d.Title))
	}
	text := []rune(strings.Join(strings.Fields(body), " "))
	return Summary{Metadata: d.Metadata, DocID: d.DocID, Title: d.Title, Revision: d.Revision, UpdatedAt: d.UpdatedAt,
		HasPolish: len(d.Runs) > 0, Excerpt: string(text[:min(120, len(text))])}
}

func (s *Store) List() ([]Summary, string, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	docs, err := s.catalog()
	if err != nil {
		return nil, "", err
	}
	result := make([]Summary, 0, len(docs))
	for _, d := range docs.siblings(nil, "") {
		result = append(result, d.summary())
	}
	for _, id := range slices.Sorted(maps.Keys(docs)) {
		d := docs[id]
		if d.ReviewStatus != "archived" && (!d.inTree() || d.ParentID != nil) {
			result = append(result, d.summary())
		}
	}
	return result, docs.version(), nil
}
