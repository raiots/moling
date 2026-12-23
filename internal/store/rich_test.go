package store

import (
	"encoding/json"
	"reflect"
	"strings"
	"testing"
)

const rich = `{"schemaVersion":1,"title":"格式","humanMarkdown":"# 格式","humanDoc":{"type":"doc","content":[
{"type":"heading","attrs":{"level":2},"content":[{"type":"text","text":"二级标题"}]},
{"type":"blockquote","content":[{"type":"paragraph","attrs":{"id":"p1"},"content":[
{"type":"text","text":"富文本","marks":[{"type":"bold"},{"type":"italic"},{"type":"underline"},{"type":"strike"},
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
		t.Fatal("格式、段落 ID 或固定示例变化", err)
	}
}

func TestNestedParagraphWithoutID(t *testing.T) {
	data := strings.Replace(rich, `,"attrs":{"id":"p3"}`, "", 1)
	if _, err := parseHuman([]byte(data)); err != nil {
		t.Fatal(err)
	}
	data = strings.Replace(data, `,"attrs":{"id":"p4"}`, "", 1)
	if _, err := parseHuman([]byte(data)); err != ErrInvalid {
		t.Fatal("缺少顶层段落 ID", err)
	}
}

func TestRejectInvalidRich(t *testing.T) {
	s := newStore(t)
	for _, pair := range [][2]string{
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
