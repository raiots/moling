package store

import (
	"bytes"
	"encoding/json"
	"strings"
)

type node struct {
	Type    string         `json:"type"`
	Text    *string        `json:"text"`
	Content []node         `json:"content"`
	Attrs   map[string]any `json:"attrs"`
	Marks   []struct {
		Type  string         `json:"type"`
		Attrs map[string]any `json:"attrs"`
	} `json:"marks"`
}

func (h Human) valid() bool {
	var doc node
	decoder := json.NewDecoder(bytes.NewReader(h.HumanDoc))
	decoder.DisallowUnknownFields()
	if h.SchemaVersion != 1 || decoder.Decode(&doc) != nil || doc.Type != "doc" || doc.Content == nil || doc.Text != nil || len(doc.Marks) > 0 {
		return false
	}
	ids := map[string]bool{}
	for _, n := range doc.Content {
		if !n.block() {
			return false
		}
		if n.Type == "paragraph" {
			id, _ := n.Attrs["id"].(string)
			if strings.TrimSpace(id) == "" || ids[id] {
				return false
			}
			ids[id] = true
		}
	}
	return true
}

func (n node) block() bool {
	if n.Text != nil || len(n.Marks) > 0 {
		return false
	}
	switch n.Type {
	case "horizontalRule":
		return len(n.Content) == 0
	case "heading":
		level, ok := n.Attrs["level"].(float64)
		if !ok || level < 1 || level > 6 || level != float64(int(level)) {
			return false
		}
	case "paragraph", "codeBlock":
	case "bulletList", "orderedList", "blockquote":
		for _, child := range n.Content {
			if n.Type == "blockquote" {
				if !child.block() {
					return false
				}
				continue
			}
			if child.Type != "listItem" || child.Text != nil || len(child.Content) == 0 || child.Content[0].Type != "paragraph" {
				return false
			}
			for _, item := range child.Content {
				if !item.block() {
					return false
				}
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

func (n node) inline(code bool) bool {
	if n.Content != nil {
		return false
	}
	if n.Type == "hardBreak" {
		return !code && n.Text == nil
	}
	if n.Type != "text" || n.Text == nil || *n.Text == "" || code && len(n.Marks) > 0 {
		return false
	}
	for _, mark := range n.Marks {
		switch mark.Type {
		case "bold", "italic", "strike", "underline", "code":
		case "link":
			if href, _ := mark.Attrs["href"].(string); href == "" {
				return false
			}
		default:
			return false
		}
	}
	return true
}
