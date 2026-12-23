package store

import (
	"strings"
	"testing"
)

func TestMarkdownSubset(t *testing.T) {
	const md = "# H\n\n## Second\n\n### Third\n\n**bold** *italic* <u>line</u> `code` [safe](https://example.org \"title\") $x_1+y^2$\n\n> Quote\n\n- one\n- two\n\n3. three\n4. four\n\n```go\nfmt.Println()\n```\n\n$$\nx^2+\\alpha\n$$\n\n$$a+b$$\n\nlast"
	h, err := manuscript("", nil, ptrMarkdown(md))
	if err != nil || h.HumanMarkdown != strings.ReplaceAll(md, "$$a+b$$", "$$\na+b\n$$") {
		t.Fatalf("canonical markdown: %v\n%s\n%s", err, h.HumanMarkdown, h.HumanDoc)
	}
	for _, input := range []string{"$$\nunclosed", "[link](java&#x73;cript:alert(1))", "<u>open", "![x](file:///bad)", "$$   $$"} {
		if _, err := manuscript("", nil, &input); err == nil {
			t.Fatal("accepted invalid markdown", input)
		}
	}
}
func ptrMarkdown(s string) *string { return &s }
