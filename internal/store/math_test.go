package store

import (
	"reflect"
	"strings"
	"testing"
)

const mathDoc = `{"schemaVersion":1,"title":"","humanMarkdown":"已知$Q_i = \\int f(y)\\,dy$  \n\n\n$$\na^2 + b^2\n$$",
"humanDoc":{"type":"doc","content":[{"type":"paragraph","attrs":{"id":"p1"},"content":[
{"type":"text","text":"已知"},{"type":"inlineMath","attrs":{"latex":"Q_i = \\int f(y)\\,dy"}},{"type":"hardBreak"}]},
{"type":"blockMath","attrs":{"latex":"a^2 + b^2"}}]}}`

func TestMathRestart(t *testing.T) {
	s := newStore(t)
	d, err := s.Update("draft", `"rev-1"`, []byte(mathDoc))
	if err != nil {
		t.Fatal(err)
	}
	doc := d.validatedDoc()
	if got := paragraphDigest(doc.Content[0].Content); got != "sha256:3a96455b08184a5f10760961919690b09521209d4417e471ec1745955daf1122" {
		t.Fatal(got)
	}
	next, err := New(s.data, s.fixtures)
	if err != nil {
		t.Fatal(err)
	}
	current, err := next.Read("draft")
	if err != nil || current.HumanMarkdown != d.HumanMarkdown ||
		!reflect.DeepEqual(doc, current.validatedDoc()) {
		t.Fatal("failed to restore math", err)
	}
}

func TestRejectInvalidMath(t *testing.T) {
	s := newStore(t)
	for _, pair := range [][2]string{
		{"已知$", "篡改$"}, {"a^2", "b^2"},
		{`"inlineMath"`, `"blockMath"`}, {`"blockMath"`, `"inlineMath"`},
		{`"inlineMath"`, `"inlineMath","marks":[{"type":"bold"}]`},
		{`"blockMath"`, `"blockMath","content":[]`},
		{`"latex"`, `"href":"x","latex"`}, {`"a^2 + b^2"`, "123"},
	} {
		if _, err := s.Update("draft", `"rev-1"`, []byte(strings.Replace(mathDoc, pair[0], pair[1], 1))); err != ErrInvalid {
			t.Fatal(pair, err)
		}
	}
	for _, value := range []string{"", " ", strings.Repeat("a", 16385)} {
		if _, err := parseHuman([]byte(strings.ReplaceAll(mathDoc, "a^2 + b^2", value))); err != ErrInvalid {
			t.Fatal("expected ErrInvalid for invalid formula length, got", err)
		}
	}
}
