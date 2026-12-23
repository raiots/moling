package store

import (
	"maps"
	"slices"
	"strings"
)

func (m mark) equal(other mark) bool {
	return m.Type == other.Type && maps.Equal(m.Attrs, other.Attrs)
}

// 排除来源导致的文本分界，保持同一正文的摘要和 Markdown 稳定。
func withoutOrigins(content []node) []node {
	out := make([]node, 0, len(content))
	var text strings.Builder
	for _, child := range content {
		if len(child.Marks) > 0 {
			child.Marks = slices.DeleteFunc(slices.Clone(child.Marks), func(m mark) bool { return m.Type == "externalPaste" })
		}
		if child.Type != "text" || len(out) == 0 || out[len(out)-1].Type != "text" ||
			!slices.EqualFunc(out[len(out)-1].Marks, child.Marks, mark.equal) {
			text.Reset()
			out = append(out, child)
			continue
		}
		prev := &out[len(out)-1]
		if text.Len() == 0 {
			text.WriteString(*prev.Text)
		}
		text.WriteString(*child.Text)
		joined := text.String()
		prev.Text = &joined
	}
	return out
}
