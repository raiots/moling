package store

import (
	"encoding/json"
	"errors"
	"os"
	"slices"
	"strings"
	"testing"
	"unicode/utf8"
)

func searchHits(t *testing.T, s *Store, q string, ids ...string) []SearchHit {
	t.Helper()
	hits, err := s.Search(q)
	if err != nil || hits == nil || len(hits) != len(ids) {
		t.Fatalf("query %q: want %v, got %+v, error: %v", q, ids, hits, err)
	}
	for i, id := range ids {
		if hits[i].DocID != id {
			t.Fatalf("query %q: want %v, got %+v", q, ids, hits)
		}
	}
	return hits
}

func TestSearchFields(t *testing.T) {
	s := library(t)
	for _, tc := range []struct {
		q, id  string
		fields []string
	}{
		{"反演笔记", "sample", []string{"title"}},
		{"边界条件", "memo-2", []string{"body"}},
		{"实验", "sensor-grid", []string{"tag"}},
		{" 实验　翼根\t布设 ", "sensor-grid", []string{"title", "body", "tag"}},
		{"#载荷 核验", "memo-1", []string{"body", "tag"}},
	} {
		h := searchHits(t, s, tc.q, tc.id)[0]
		if !slices.Equal(h.MatchFields, tc.fields) || strings.HasPrefix(h.Snippet, "# ") {
			t.Errorf("%q: unexpected match field or snippet: %+v", tc.q, h)
		}
	}
	searchHits(t, s, "实验 反演")
	searchHits(t, s, "#布设")
	searchHits(t, s, "仅凭广义力结果", "sample")
	searchHits(t, s, "")
	searchHits(t, s, " \n　\t")
	searchHits(t, s, strings.Repeat("a", 256))
	for _, q := range []string{strings.Repeat("中", 86), strings.Repeat("x", 257), "\xff"} {
		if _, err := s.Search(q); !errors.Is(err, ErrInvalid) {
			t.Errorf("expected invalid query %q to be rejected, got %v", q, err)
		}
	}
}

func TestSearchFullBodyAndOrder(t *testing.T) {
	s := library(t)
	text := strings.Repeat("前🌱", 100) + "FirstHit" + strings.Repeat("后", 200) + "EndHit"
	doc, err := s.Create(CreateRequest{
		Kind: "doc", Title: "试验 TestPlan", Tags: []string{"AeroDynamics"},
		HumanDoc: json.RawMessage(`{"type":"doc","content":[{"type":"paragraph","attrs":{"id":"a"},"content":[{"type":"text","text":"` + text + `"}]}]}`),
	})
	if err != nil {
		t.Fatal(err)
	}
	h := searchHits(t, s, "endHit TEST aero FIRST", doc.DocID)[0]
	if !strings.Contains(h.Snippet, "FirstHit") || !utf8.ValidString(h.Snippet) ||
		utf8.RuneCountInString(h.Snippet) > 122 || !strings.HasPrefix(h.Snippet, "…") || !strings.HasSuffix(h.Snippet, "…") {
		t.Fatal(h.Snippet)
	}
	last := searchHits(t, s, "ENDhit", doc.DocID)[0]
	if !strings.HasSuffix(last.Snippet, "EndHit") {
		t.Fatal(last.Snippet)
	}
	hits := searchHits(t, s, "载荷反演", "sample", "ai-inbox-1", "wing-modes", "memo-1")
	if hits[0].Kind != "doc" || hits[3].Kind != "memo" {
		t.Fatal(hits)
	}
	ranked, err := s.Create(CreateRequest{Kind: "doc", Tags: []string{"FirstHit"}})
	if err != nil {
		t.Fatal(err)
	}
	memo, err := s.Create(CreateRequest{Kind: "memo", HumanDoc: doc.HumanDoc})
	if err != nil {
		t.Fatal(err)
	}
	searchHits(t, s, "firsthit", ranked.DocID, memo.DocID, doc.DocID)
}

func TestSearchReviewStatus(t *testing.T) {
	for _, approve := range []bool{false, true} {
		s := library(t)
		for _, q := range []string{"常见约束", "幅值约束", "综述"} {
			searchHits(t, s, q, "ai-inbox-1")
		}
		if approve {
			if _, err := s.Approve("ai-inbox-1", `"rev-1"`); err != nil {
				t.Fatal(err)
			}
			searchHits(t, s, "常见约束 幅值约束 #综述", "ai-inbox-1")
			continue
		}
		if _, err := s.Archive("ai-inbox-1", `"rev-1"`); err != nil {
			t.Fatal(err)
		}
		for _, q := range []string{"常见约束", "幅值约束", "综述"} {
			searchHits(t, s, q)
		}
	}
}

func TestSearchCorruption(t *testing.T) {
	s := library(t)
	path := s.path("memo-2")
	if err := os.WriteFile(path, []byte("{"), 0600); err != nil {
		t.Fatal(err)
	}
	if hits, err := s.Search("机翼"); !errors.Is(err, ErrCorrupt) || len(hits) > 0 {
		t.Fatal(hits, err)
	}
	if string(mustRead(t, path)) != "{" {
		t.Fatal("search modified a corrupt file")
	}
}
