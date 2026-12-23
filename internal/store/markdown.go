package store

import (
	"encoding/json"
	"strings"
)

func humanMarkdown(title string, doc node) string {
	body := doc.markdown()
	if title == "" {
		return body
	}
	heading := "# " + escapeText(title)
	if body == "" {
		return heading
	}
	return heading + "\n\n" + body
}

func (n node) markdown() string {
	switch n.Type {
	case "paragraph":
		return inline(withoutOrigins(n.Content), 0)
	case "heading":
		return strings.Repeat("#", int(n.Attrs["level"].(float64))) + " " + inline(withoutOrigins(n.Content), 0)
	case "blockMath":
		return "$$\n" + n.Attrs["latex"].(string) + "\n$$"
	case "horizontalRule":
		return "---"
	case "codeBlock":
		var code strings.Builder
		for _, child := range n.Content {
			code.WriteString(*child.Text)
		}
		fence := ticks(code.String(), 3)
		lang, _ := n.Attrs["language"].(string)
		lang = strings.NewReplacer("`", "", "\r", "", "\n", "").Replace(lang)
		return fence + lang + "\n" + code.String() + "\n" + fence
	}
	parts := make([]string, len(n.Content))
	for i, child := range n.Content {
		parts[i] = child.markdown()
	}
	switch n.Type {
	case "blockquote":
		return "> " + lineBreak.ReplaceAllString(strings.Join(parts, "\n\n"), "$0> ")
	case "orderedList", "bulletList":
		start, ok := n.Attrs["start"].(float64)
		if !ok {
			start = 1
		}
		for i, item := range parts {
			prefix := "- "
			if n.Type == "orderedList" {
				number, _ := json.Marshal(start + float64(i))
				prefix = string(number) + ". "
			}
			parts[i] = prefix + strings.ReplaceAll(item, "\n", "\n"+strings.Repeat(" ", len(prefix)))
		}
		return strings.Join(parts, "\n")
	default:
		return strings.Join(parts, "\n\n")
	}
}

func inline(nodes []node, depth int) string {
	var result strings.Builder
	for i := 0; i < len(nodes); {
		first := nodes[i]
		start := i
		i++
		switch {
		case first.Type == "inlineMath":
			result.WriteString("$" + first.Attrs["latex"].(string) + "$")
		case first.Type == "hardBreak":
			result.WriteString("  \n")
		case depth >= len(first.Marks):
			result.WriteString(escapeText(*first.Text))
		case first.Marks[depth].Type == "code":
			result.WriteString(inlineCode(*first.Text))
		default:
			m := first.Marks[depth]
			for i < len(nodes) && len(nodes[i].Marks) > depth && m.equal(nodes[i].Marks[depth]) {
				i++
			}
			result.WriteString(m.wrap(inline(nodes[start:i], depth+1)))
		}
	}
	return result.String()
}
