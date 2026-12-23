package store

import (
	"crypto/rand"
	"encoding/json"
	"fmt"
	"strings"
	"unicode/utf8"

	"github.com/yuin/goldmark"
	"github.com/yuin/goldmark/ast"
	"github.com/yuin/goldmark/parser"
	"github.com/yuin/goldmark/text"
	"github.com/yuin/goldmark/util"
)

func newID(prefix string) string {
	var b [16]byte
	rand.Read(b[:])
	return fmt.Sprintf("%s-%x", prefix, b)
}

func manuscript(title string, raw json.RawMessage, markdown *string) (Human, error) {
	h := Human{SchemaVersion: 1, Title: title, HumanDoc: raw}
	if markdown != nil {
		if raw != nil {
			return Human{}, ErrInvalid
		}
		nodes, err := parseMarkdown(*markdown)
		if err != nil {
			return Human{}, err
		}
		h.HumanDoc, err = json.Marshal(map[string]any{"type": "doc", "content": nodes})
		if err != nil {
			return Human{}, err
		}
	} else if raw == nil {
		h.HumanDoc = json.RawMessage(`{"type":"doc","content":[]}`)
	}
	doc := h.validatedDoc()
	if doc == nil {
		return Human{}, ErrInvalid
	}
	h.HumanMarkdown = humanMarkdown(title, *doc)
	return h, nil
}

var markdownParser = goldmark.New(goldmark.WithParserOptions(
	parser.WithBlockParsers(util.Prioritized(mathBlockParser{}, 100)),
	parser.WithInlineParsers(util.Prioritized(mathInlineParser{}, 100)),
)).Parser()

type markdownSource []byte

func parseMarkdown(md string) ([]node, error) {
	if !utf8.ValidString(md) || strings.ContainsRune(md, 0) {
		return nil, ErrInvalid
	}
	src := markdownSource(strings.ReplaceAll(strings.ReplaceAll(md, "\r\n", "\n"), "\r", "\n"))
	root := markdownParser.Parse(text.NewReader(src))
	return src.blocks(root, 0)
}

func (src markdownSource) blocks(parent ast.Node, depth int) ([]node, error) {
	if depth > 32 {
		return nil, ErrInvalid
	}
	result := []node{}
	for child := parent.FirstChild(); child != nil; child = child.NextSibling() {
		var block node
		var err error
		switch n := child.(type) {
		case *ast.Paragraph, *ast.TextBlock:
			block.Type = "paragraph"
			if depth == 0 {
				block.Attrs = map[string]any{"id": newID("p")}
			}
			block.Content, err = src.inlines(n, nil, 0)
		case *ast.Heading:
			if n.Level > 3 {
				return nil, ErrInvalid
			}
			block = node{Type: "heading", Attrs: map[string]any{"level": float64(n.Level)}}
			block.Content, err = src.inlines(n, nil, 0)
		case *ast.List, *ast.ListItem, *ast.Blockquote:
			block.Type = "blockquote"
			if list, ok := n.(*ast.List); ok {
				block.Type = "bulletList"
				if list.IsOrdered() {
					block.Type = "orderedList"
					block.Attrs = map[string]any{"start": float64(list.Start)}
				}
			} else if _, ok := n.(*ast.ListItem); ok {
				block.Type = "listItem"
			}
			block.Content, err = src.blocks(n, depth+1)
		case *ast.FencedCodeBlock:
			value := strings.TrimSuffix(string(n.Lines().Value(src)), "\n")
			if _, ok := n.AttributeString("math"); ok {
				if _, ok := n.AttributeString("closed"); !ok {
					return nil, ErrInvalid
				}
				block = node{Type: "blockMath", Attrs: map[string]any{"latex": value}}
			} else {
				block = node{Type: "codeBlock", Attrs: map[string]any{"language": string(n.Language(src))}}
				if value != "" {
					block.Content = []node{{Type: "text", Text: &value}}
				}
			}
		case *ast.ThematicBreak:
			block.Type = "horizontalRule"
		default:
			return nil, ErrInvalid
		}
		if err != nil {
			return nil, err
		}
		result = append(result, block)
	}
	return result, nil
}

func unescapeMD(value []byte) string {
	return string(util.ResolveEntityNames(util.ResolveNumericReferences(util.UnescapePunctuations(value))))
}

func (src markdownSource) inlines(parent ast.Node, marks []mark, depth int) ([]node, error) {
	if depth > 12 {
		return nil, ErrInvalid
	}
	var result []node
	underline := false
	for child := parent.FirstChild(); child != nil; child = child.NextSibling() {
		active := marks
		if underline {
			active = append(marks[:len(marks):len(marks)], mark{Type: "underline"})
		}
		switch n := child.(type) {
		case *ast.Text:
			value := unescapeMD(n.Segment.Value(src))
			if value != "" {
				result = append(result, node{Type: "text", Text: &value, Marks: active})
			}
			if n.HardLineBreak() || n.SoftLineBreak() {
				result = append(result, node{Type: "hardBreak"})
			}
		case *ast.String:
			if _, ok := n.AttributeString("math"); !ok || len(active) > 0 {
				return nil, ErrInvalid
			}
			result = append(result, node{Type: "inlineMath", Attrs: map[string]any{"latex": string(n.Value)}})
		case *ast.RawHTML:
			tag := string(n.Segments.Value(src))
			if (!underline && tag != "<u>") || (underline && tag != "</u>") {
				return nil, ErrInvalid
			}
			underline = !underline
		case *ast.CodeSpan:
			if len(active) > 0 {
				return nil, ErrInvalid
			}
			value := strings.ReplaceAll(string(n.Text(src)), "\n", " ")
			result = append(result, node{Type: "text", Text: &value, Marks: []mark{{Type: "code"}}})
		case *ast.Emphasis, *ast.Link:
			m := mark{Type: "italic"}
			if link, ok := n.(*ast.Link); ok {
				href := unescapeMD(link.Destination)
				if !safeHref(href) {
					return nil, ErrInvalid
				}
				m = mark{Type: "link", Attrs: map[string]any{"href": href}}
				if len(link.Title) > 0 {
					m.Attrs["title"] = unescapeMD(link.Title)
				}
			} else if n.(*ast.Emphasis).Level == 2 {
				m.Type = "bold"
			}
			nested, err := src.inlines(n, append(active[:len(active):len(active)], m), depth+1)
			if err != nil {
				return nil, err
			}
			result = append(result, nested...)
		default:
			return nil, ErrInvalid
		}
	}
	if underline {
		return nil, ErrInvalid
	}
	return withoutOrigins(result), nil
}
