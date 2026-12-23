package store

import (
	"bytes"
	"encoding/json"
	"math"
	"net/url"
	"slices"
	"strings"
	"unicode"
)

type node struct {
	Type    string         `json:"type"`
	Text    *string        `json:"text"`
	Content []node         `json:"content"`
	Attrs   map[string]any `json:"attrs"`
	Marks   []mark         `json:"marks"`
}

type mark struct {
	Type  string         `json:"type"`
	Attrs map[string]any `json:"attrs"`
}

func (h Human) validatedDoc() *node {
	var doc node
	decoder := json.NewDecoder(bytes.NewReader(h.HumanDoc))
	decoder.DisallowUnknownFields()
	if h.SchemaVersion != 1 || decoder.Decode(&doc) != nil || doc.Type != "doc" || doc.Content == nil ||
		doc.Text != nil || len(doc.Marks) > 0 || len(doc.Attrs) > 0 || !blocks(doc.Content, map[string]bool{}, true) {
		return nil
	}
	return &doc
}

func blocks(content []node, ids map[string]bool, top bool) bool {
	for _, child := range content {
		if !child.block(ids, top) {
			return false
		}
	}
	return true
}

func (n node) block(ids map[string]bool, top bool) bool {
	if n.Text != nil || len(n.Marks) > 0 {
		return false
	}
	switch n.Type {
	case "blockMath":
		return n.formula()
	case "horizontalRule":
		return len(n.Content) == 0 && len(n.Attrs) == 0
	case "heading":
		level, ok := n.Attrs["level"].(float64)
		if !ok || level < 1 || level > 6 || level != math.Trunc(level) || len(n.Attrs) != 1 {
			return false
		}
	case "paragraph":
		if !top && n.Attrs["id"] == nil && stringAttrs(n.Attrs, "id") {
			break
		}
		id, _ := n.Attrs["id"].(string)
		if strings.TrimSpace(id) == "" || ids[id] || len(n.Attrs) != 1 {
			return false
		}
		ids[id] = true
	case "codeBlock":
		if !stringAttrs(n.Attrs, "language") {
			return false
		}
	case "blockquote":
		return len(n.Attrs) == 0 && len(n.Content) > 0 && blocks(n.Content, ids, false)
	case "bulletList", "orderedList":
		if !n.listAttrs() {
			return false
		}
		for _, child := range n.Content {
			if child.Type != "listItem" || child.Text != nil || len(child.Marks) > 0 || len(child.Attrs) > 0 ||
				len(child.Content) == 0 || child.Content[0].Type != "paragraph" || !blocks(child.Content, ids, false) {
				return false
			}
		}
		return len(n.Content) > 0
	default:
		return false
	}
	for _, child := range n.Content {
		if !child.inline(n.Type == "codeBlock") {
			return false
		}
	}
	return true
}

func (n node) listAttrs() bool {
	if n.Type == "bulletList" {
		return len(n.Attrs) == 0
	}
	for k, v := range n.Attrs {
		switch k {
		case "start":
			if start, ok := v.(float64); !ok || start != math.Trunc(start) {
				return false
			}
		case "type":
			if v != nil {
				if _, ok := v.(string); !ok {
					return false
				}
			}
		default:
			return false
		}
	}
	return true
}

func stringAttrs(attrs map[string]any, allowed ...string) bool {
	for k, v := range attrs {
		if !slices.Contains(allowed, k) {
			return false
		}
		if _, ok := v.(string); v != nil && !ok {
			return false
		}
	}
	return true
}

func safeHref(href string) bool {
	if href == "" || strings.HasPrefix(href, "//") || strings.ContainsAny(href, "\\<>\"") ||
		strings.IndexFunc(href, func(r rune) bool { return unicode.IsSpace(r) || unicode.IsControl(r) || r == '\uFEFF' }) >= 0 {
		return false
	}
	lower := strings.ToLower(href)
	if strings.HasPrefix(lower, "https://") || strings.HasPrefix(lower, "http://") {
		u, err := url.Parse(href)
		return err == nil && u.Hostname() != ""
	}
	if strings.HasPrefix(lower, "mailto:") || strings.HasPrefix(lower, "tel:") {
		_, tail, _ := strings.Cut(href, ":")
		return tail != ""
	}
	i := strings.IndexAny(href, ":/?#")
	return i == -1 || href[i] != ':'
}

func (n node) formula() bool {
	latex, ok := n.Attrs["latex"].(string)
	return ok && len(n.Attrs) == 1 && len(latex) <= 16384 && strings.Trim(latex, whitespace) != "" &&
		n.Text == nil && n.Content == nil && len(n.Marks) == 0
}

func (n node) inline(code bool) bool {
	if n.Type == "inlineMath" {
		return !code && n.formula()
	}
	if n.Content != nil || len(n.Attrs) != 0 || code && len(n.Marks) > 0 {
		return false
	}
	if n.Type == "hardBreak" {
		if code || n.Text != nil {
			return false
		}
	} else if n.Type != "text" || n.Text == nil || *n.Text == "" {
		return false
	}
	seen := map[string]bool{}
	for _, mark := range n.Marks {
		if seen[mark.Type] {
			return false
		}
		seen[mark.Type] = true
		switch mark.Type {
		case "bold", "italic", "strike", "underline", "code", "externalPaste":
			if len(mark.Attrs) != 0 || mark.Type == "code" && len(n.Marks) != 1 {
				return false
			}
		case "link":
			href, _ := mark.Attrs["href"].(string)
			if !safeHref(href) || !stringAttrs(mark.Attrs, "href", "title", "target", "rel", "class") {
				return false
			}
		default:
			return false
		}
	}
	return true
}
