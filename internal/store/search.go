package store

import (
	"cmp"
	"slices"
	"strings"
	"time"
	"unicode/utf8"
)

const MaxSearchBytes = 256

type SearchHit struct {
	DocID       string    `json:"docId"`
	Title       string    `json:"title"`
	Kind        string    `json:"kind"`
	ParentID    *string   `json:"parentId"`
	Tags        []string  `json:"tags"`
	Authorship  string    `json:"authorship"`
	CreatedAt   time.Time `json:"createdAt"`
	UpdatedAt   time.Time `json:"updatedAt"`
	Snippet     string    `json:"snippet"`
	MatchFields []string  `json:"matchFields"`
}

func (s *Store) Search(query string) ([]SearchHit, error) {
	if len(query) > MaxSearchBytes || !utf8.ValidString(query) {
		return nil, ErrInvalid
	}
	terms := strings.Fields(strings.ToLower(query))
	hits := []SearchHit{}
	if len(terms) == 0 {
		return hits, nil
	}

	s.mu.Lock()
	docs, err := s.catalog()
	s.mu.Unlock()
	if err != nil {
		return nil, err
	}
	for _, d := range docs {
		if d.ReviewStatus != "none" && d.ReviewStatus != "approved" {
			continue
		}
		if hit, ok := d.search(terms); ok {
			hits = append(hits, hit)
		}
	}
	slices.SortFunc(hits, func(a, b SearchHit) int {
		return cmp.Or(cmp.Compare(b.priority(), a.priority()), b.UpdatedAt.Compare(a.UpdatedAt), cmp.Compare(a.DocID, b.DocID))
	})
	return hits, nil
}

func (h SearchHit) priority() int {
	if slices.Contains(h.MatchFields, "title") || slices.Contains(h.MatchFields, "tag") {
		return 1
	}
	return 0
}

func (d Document) search(terms []string) (SearchHit, bool) {
	body := d.HumanMarkdown
	if d.Title != "" {
		body = strings.TrimPrefix(body, "# "+escapeText(d.Title))
	}
	body = strings.Join(strings.Fields(body), " ")
	title := strings.ToLower(d.Title)
	text := strings.ToLower(body)
	tags := strings.ToLower(strings.Join(d.Tags, "\n"))
	var inTitle, inTags bool
	first := len(text)
	for _, term := range terms {
		if tag, ok := strings.CutPrefix(term, "#"); ok && tag != "" {
			if !strings.Contains(tags, tag) {
				return SearchHit{}, false
			}
			inTags = true
			continue
		}
		tag := strings.Contains(tags, term)
		name := strings.Contains(title, term)
		index := strings.Index(text, term)
		if !tag && !name && index < 0 {
			return SearchHit{}, false
		}
		inTitle = inTitle || name
		inTags = inTags || tag
		if index >= 0 {
			first = min(first, index)
		}
	}

	fields := make([]string, 0, 3)
	if inTitle {
		fields = append(fields, "title")
	}
	offset := 0
	if first < len(text) {
		fields = append(fields, "body")
		offset = utf8.RuneCountInString(text[:first])
	}
	if inTags {
		fields = append(fields, "tag")
	}
	return SearchHit{
		DocID: d.DocID, Title: d.Title, Kind: d.Kind, ParentID: d.ParentID,
		Tags: d.Tags, Authorship: d.Authorship, CreatedAt: d.CreatedAt, UpdatedAt: d.UpdatedAt,
		Snippet: searchSnippet(body, offset), MatchFields: fields,
	}, true
}

func searchSnippet(body string, offset int) string {
	const width = 120
	runes := []rune(body)
	start := max(0, min(offset-width/3, len(runes)-width))
	end := min(start+width, len(runes))
	snippet := string(runes[start:end])
	if start > 0 {
		snippet = "…" + snippet
	}
	if end < len(runes) {
		snippet += "…"
	}
	return snippet
}
