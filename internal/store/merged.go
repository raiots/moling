package store

import "cmp"

func (d Document) MergedMarkdown() string {
	d = d.ClientSnapshot()
	before, after := map[string][]node{}, map[string][]node{}
	edits := map[string][]node{}
	var end []node
	for _, group := range d.activeGroups() {
		var nodes []node
		for _, output := range group.Outputs {
			if output.Block != nil {
				nodes = append(nodes, *output.Block)
				continue
			}
			nodes = append(nodes, node{Type: "paragraph", Content: []node{{Type: "text", Text: &output.Text}}})
		}
		id := group.AnchorID
		switch {
		case group.Action != "insert":
			edits[group.Sources[0].ID] = nodes
		case group.Position == "before":
			before[id] = append(before[id], nodes...)
		case group.Position == "after":
			after[id] = append(after[id], nodes...)
		default:
			end = append(end, nodes...)
		}
	}
	content := d.validatedDoc().Content
	doc := node{Type: "doc"}
	for _, block := range content {
		id, _ := block.Attrs["id"].(string)
		doc.Content = append(doc.Content, before[id]...)
		if edit, ok := edits[id]; ok {
			doc.Content = append(doc.Content, edit...)
		} else if len(content) > 1 || block.Type != "paragraph" || len(block.Content) > 0 {
			doc.Content = append(doc.Content, block)
		}
		doc.Content = append(doc.Content, after[id]...)
	}
	doc.Content = append(doc.Content, end...)
	return humanMarkdown(cmp.Or(d.Title, d.AITitle), doc)
}
