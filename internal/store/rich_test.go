package store

import (
	"encoding/json"
	"reflect"
	"strings"
	"testing"
)

const rich = `{"schemaVersion":1,"title":"格式","humanMarkdown":"# 格式\n\n## 二级标题\n\n> ***<u>~~[富文本](https://example.org)~~</u>***  \n> \u0060x\u0060\n\n3. \n   \n   - \n\n---\n\n\u0060\u0060\u0060go\nx\n\u0060\u0060\u0060\n\n","humanDoc":{"type":"doc","content":[
{"type":"heading","attrs":{"level":2},"content":[{"type":"text","text":"二级标题"}]},
{"type":"blockquote","content":[{"type":"paragraph","attrs":{"id":"p1"},"content":[
{"type":"text","text":"富文本","marks":[{"type":"externalPaste"},{"type":"bold"},{"type":"italic"},{"type":"underline"},{"type":"strike"},
{"type":"link","attrs":{"href":"https://example.org","title":null,"target":"_blank","class":null,"rel":"noopener"}}]},
{"type":"hardBreak"},{"type":"text","text":"x","marks":[{"type":"code"}]}]}]},
{"type":"orderedList","attrs":{"start":3,"type":null},"content":[{"type":"listItem","content":[
{"type":"paragraph","attrs":{"id":"p2"}},
{"type":"bulletList","content":[{"type":"listItem","content":[{"type":"paragraph","attrs":{"id":"p3"}}]}]}]}]},
{"type":"horizontalRule"},{"type":"codeBlock","attrs":{"language":"go"},"content":[{"type":"text","text":"x"}]},
{"type":"paragraph","attrs":{"id":"p4"}}]}}`

func TestRichRestart(t *testing.T) {
	s := newStore(t)
	first, err := s.Read("sample")
	if err != nil {
		t.Fatal(err)
	}
	doc, err := s.Update("sample", first.ETag(), []byte(rich))
	if err != nil {
		t.Fatal(err)
	}
	next, err := New(s.data, s.fixtures)
	if err != nil {
		t.Fatal(err)
	}
	if _, err = next.Update("sample", first.ETag(), []byte(update)); err != ErrConflict {
		t.Fatal(err)
	}
	current, err := next.Read("sample")
	var before, after any
	if err != nil || json.Unmarshal(doc.HumanDoc, &before) != nil || json.Unmarshal(current.HumanDoc, &after) != nil ||
		!reflect.DeepEqual(before, after) || !reflect.DeepEqual(current.Runs, first.Runs) {
		t.Fatal("formatting, paragraph IDs, or fixtures changed", err)
	}
}

func TestNestedParagraphWithoutID(t *testing.T) {
	data := strings.Replace(rich, `,"attrs":{"id":"p3"}`, "", 1)
	if _, err := parseHuman([]byte(data)); err != nil {
		t.Fatal(err)
	}
	data = strings.Replace(data, `,"attrs":{"id":"p4"}`, "", 1)
	if _, err := parseHuman([]byte(data)); err != ErrInvalid {
		t.Fatal("missing top-level paragraph ID", err)
	}
}

func TestRejectInvalidRich(t *testing.T) {
	s := newStore(t)
	for _, pair := range [][2]string{
		{`"externalPaste"`, `"externalPaste","attrs":{"id":"fake"}`},
		{`{"type":"code"}`, `{"type":"code"},{"type":"externalPaste"}`},
		{"https://example.org", "javaScript:alert(1)"}, {"https://example.org", "data:text/html,x"},
		{"https://example.org", `java\tscript:alert(1)`}, {"https://example.org", "vbscript:x"},
		{`"p4"`, `"p2"`}, {`"level":2`, `"level":0`}, {`"start":3`, `"start":"bad"`},
		{`"listItem"`, `"blockquote"`}, {`"hardBreak"`, `"hardBreak","marks":[{"type":"unknown"}]`},
		{`"schemaVersion"`, `"runs":[],"schemaVersion"`}, {`"language"`, `"onclick"`},
	} {
		bad := strings.Replace(rich, pair[0], pair[1], 1)
		if _, err := s.Update("draft", `"rev-1"`, []byte(bad)); err != ErrInvalid {
			t.Fatal(pair, err)
		}
	}
}

func TestMarkdownMatchesHumanDoc(t *testing.T) {
	s := newStore(t)
	for _, id := range []string{"draft", "sample"} {
		doc, err := s.Read(id)
		if err != nil {
			t.Fatal(err)
		}
		data, err := json.Marshal(doc.Human)
		if err != nil {
			t.Fatal(err)
		}
		if _, err := parseHuman(data); err != nil {
			t.Fatalf("%s fixture Markdown mismatch: %v", id, err)
		}
	}
	for _, bad := range []string{"", "# 稿件", "篡改", "**正文**"} {
		body := strings.Replace(update, `# 稿件\n\n**正文**`, bad, 1)
		if _, err := s.Update("sample", `"rev-1"`, []byte(body)); err != ErrInvalid {
			t.Fatalf("expected ErrInvalid for Markdown %q, got %v", bad, err)
		}
	}
	if current, err := s.Read("sample"); err != nil || current.Revision != "rev-1" {
		t.Fatal("invalid write changed revision", err)
	}
}
