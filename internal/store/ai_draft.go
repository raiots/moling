package store

import (
	"cmp"
	"encoding/json"
	"strconv"
	"strings"
)

func (n node) outputText() string {
	if n.Type == "horizontalRule" {
		return "---"
	}
	return n.plainText()
}

func (d Document) ClientSnapshot() Document {
	if d.Kind != "doc" || d.Authorship != "ai" {
		return d
	}
	d.AITitle = cmp.Or(d.AITitle, d.Title)
	d.Title, d.HumanMarkdown = "", ""
	content := d.validatedDoc().Content
	if len(content) == 0 {
		return d
	}
	g := Group{ID: "draft", Action: "insert", Position: "end", Sources: []Source{}}
	for i, n := range content {
		text := n.outputText()
		if strings.TrimSpace(text) == "" {
			continue
		}
		o := Output{ID: "draft-" + strconv.Itoa(i+1), Text: text}
		if n.Type != "paragraph" || len(n.Content) != 1 || n.Content[0].Type != "text" || len(n.Content[0].Marks) > 0 {
			o.Block = &n
		}
		g.Outputs = append(g.Outputs, o)
	}
	d.HumanDoc = json.RawMessage(`{"type":"doc","content":[]}`)
	if len(g.Outputs) > 0 {
		initial := Run{
			SchemaVersion: 1, DocID: d.DocID, BaseRevision: d.Revision, Actor: d.CreatedBy,
			Origin: "ai", Label: "AI 初稿", RunID: "ai-draft-1", Groups: []Group{g},
		}
		used := make(map[string]bool, len(d.Runs))
		for _, r := range d.Runs {
			used[r.RunID] = true
		}
		for i := 2; used[initial.RunID]; i++ {
			initial.RunID = "ai-draft-" + strconv.Itoa(i)
		}
		d.Runs = append([]Run{initial}, d.Runs...)
	}
	return d
}

func (d Document) repeatsDraft(h Human) bool {
	if d.Kind != "doc" || d.Authorship != "ai" || len(d.Runs) == 0 {
		return false
	}
	initial := d.Runs[0]
	if !strings.HasPrefix(initial.RunID, "ai-draft-") || initial.Groups[0].ID != "draft" {
		return false
	}
	outputs := initial.Groups[0].Outputs
	if len(outputs) == 0 {
		return false
	}
	for _, block := range h.validatedDoc().Content {
		if block.outputText() != outputs[0].Text {
			continue
		}
		outputs = outputs[1:]
		if len(outputs) == 0 {
			return true
		}
	}
	return false
}
