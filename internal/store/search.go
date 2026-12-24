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
		if d.ReviewStatus == "archived" {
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
	body := d.searchBody()
	title := strings.ToLower(cmp.Or(d.Title, d.AITitle))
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
		DocID: d.DocID, Title: cmp.Or(d.Title, d.AITitle), Kind: d.Kind, ParentID: d.ParentID,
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

func (d Document) searchBody() string {
	body := d.HumanMarkdown
	if d.Title != "" {
		body = strings.TrimPrefix(body, "# "+escapeText(d.Title))
	}
	if len(d.Runs) == 0 {
		return strings.Join(strings.Fields(body), " ")
	}
	var text strings.Builder
	text.WriteString(body)
	for _, g := range d.activeGroups() {
		for _, o := range g.Outputs {
			text.WriteByte(' ')
			text.WriteString(o.Text)
		}
	}
	return strings.Join(strings.Fields(text.String()), " ")
}

func (d Document) activeGroups() []Group {
	digests := map[string]string{}
	for _, n := range d.validatedDoc().Content {
		if n.Type == "paragraph" {
			digests[n.Attrs["id"].(string)] = n.blockDigest()
		}
	}
	var active []Group
	seen := map[string]bool{}
	for _, r := range slices.Backward(d.Runs) {
		for _, g := range slices.Backward(r.Groups) {
			if len(g.Sources) == 0 {
				active = append(active, g)
				continue
			}
			src := g.Sources[0]
			if digests[src.ID] != src.Digest {
				continue
			}
			if g.Action != "insert" {
				if seen[src.ID] {
					continue
				}
				seen[src.ID] = true
			}
			active = append(active, g)
		}
	}
	slices.Reverse(active)
	return active
}
