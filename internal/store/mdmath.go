package store

import (
	"bytes"

	"github.com/yuin/goldmark/ast"
	"github.com/yuin/goldmark/parser"
	"github.com/yuin/goldmark/text"
)

type mathInlineParser struct{}

func (mathInlineParser) Trigger() []byte { return []byte{'$'} }
func (mathInlineParser) Parse(_ ast.Node, r text.Reader, _ parser.Context) ast.Node {
	line, _ := r.PeekLine()
	for i := 1; i < len(line); i++ {
		if line[i] == '\\' {
			i++
			continue
		}
		if line[i] != '$' {
			continue
		}
		if i == 1 {
			return nil
		}
		r.Advance(i + 1)
		n := ast.NewString(line[1:i])
		n.SetAttributeString("math", true)
		return n
	}
	return nil
}

type mathBlockParser struct{}

func (mathBlockParser) Trigger() []byte                             { return []byte{'$'} }
func (mathBlockParser) CanInterruptParagraph() bool                 { return true }
func (mathBlockParser) CanAcceptIndentedLine() bool                 { return false }
func (mathBlockParser) Close(ast.Node, text.Reader, parser.Context) {}
func (mathBlockParser) Open(_ ast.Node, r text.Reader, pc parser.Context) (ast.Node, parser.State) {
	line, seg := r.PeekLine()
	i := pc.BlockOffset()
	if i < 0 || !bytes.HasPrefix(line[i:], []byte("$$")) {
		return nil, parser.NoChildren
	}
	n := ast.NewFencedCodeBlock(nil)
	n.SetAttributeString("math", true)
	trimmed := bytes.TrimRight(line, " \t\n")
	if len(trimmed) > i+2 {
		if len(trimmed) < i+4 || !bytes.HasSuffix(trimmed, []byte("$$")) {
			n.SetAttributeString("malformed", true)
			return n, parser.NoChildren
		}
		n.Lines().Append(text.NewSegment(seg.Start-seg.Padding+i+2, seg.Start-seg.Padding+len(trimmed)-2))
		n.SetAttributeString("closed", true)
	}
	return n, parser.NoChildren
}
func (mathBlockParser) Continue(n ast.Node, r text.Reader, _ parser.Context) parser.State {
	if _, bad := n.AttributeString("malformed"); bad {
		return parser.Close
	}
	if _, ok := n.AttributeString("closed"); ok {
		return parser.Close
	}
	line, seg := r.PeekLine()
	if string(bytes.TrimSpace(line)) == "$$" {
		n.SetAttributeString("closed", true)
		r.Advance(len(bytes.TrimSuffix(line, []byte{'\n'})))
		return parser.Close
	}
	n.Lines().Append(seg)
	r.Advance(len(line) - 1)
	return parser.Continue | parser.NoChildren
}
