package main

import (
	"cmp"
	"slices"

	"moling/internal/client"
)

type overview struct {
	client.Identity
	Health            client.Health `json:"health"`
	CatalogVersion    string        `json:"catalogVersion"`
	DocCount          int           `json:"docCount"`
	MemoCount         int           `json:"memoCount"`
	PendingProposals  int           `json:"pendingProposals"`
	PendingChangeSets int           `json:"pendingChangeSets"`
}

type inbox struct {
	Proposals  []client.Summary   `json:"proposals"`
	ChangeSets []client.ChangeSet `json:"changeSets"`
}

func (a arguments) discover(c *client.Client) (any, error) {
	switch a.name {
	case "get":
		if a.get("format") == "merged" {
			return c.ReadMerged(a.arg)
		}
		if a.get("format") == "paragraphs" {
			return c.ReadParagraphs(a.arg)
		}
		return c.ReadDoc(a.arg)
	case "search":
		kind := a.get("kind")
		hits, err := c.Search(a.arg)
		if err != nil {
			return nil, err
		}
		hits = slices.DeleteFunc(hits, func(h client.SearchHit) bool { return kind != "" && kind != h.Kind || !a.tagged(h.Tags) })
		if a.limit > 0 && a.limit < len(hits) {
			hits = hits[:a.limit]
		}
		return hits, nil
	}
	docs, version, err := c.ListDocs()
	if err != nil {
		return nil, err
	}
	switch a.name {
	case "tree":
		return a.tree(docs)
	case "memo list":
		return a.memos(docs), nil
	case "inbox list":
		status := cmp.Or(a.get("status"), "pending")
		sets, err := c.ListChangeSets(status, true)
		if err != nil {
			return nil, err
		}
		proposals := []client.Summary{}
		for _, d := range docs {
			if d.Kind == "doc" && (d.ReviewStatus == "pending" && status != "history" || d.ReviewStatus == "approved" && status != "pending") {
				proposals = append(proposals, d)
			}
		}
		return inbox{proposals, sets}, nil
	default:
		health, err := c.Healthz()
		if err != nil {
			return nil, err
		}
		who, err := c.WhoAmI()
		if err != nil {
			return nil, err
		}
		sets, err := c.ListChangeSets("pending", true)
		if err != nil {
			return nil, err
		}
		v := overview{Identity: who, Health: health, CatalogVersion: version, PendingChangeSets: len(sets)}
		for _, d := range docs {
			switch {
			case d.Kind == "memo":
				v.MemoCount++
			case d.ReviewStatus == "pending":
				v.PendingProposals++
			default:
				v.DocCount++
			}
		}
		return v, nil
	}
}

func (a arguments) tagged(tags []string) bool {
	return !a.has("tag") || slices.Contains(tags, a.get("tag"))
}

func (a arguments) memos(docs []client.Summary) []client.Summary {
	author := a.get("authorship")
	items := slices.DeleteFunc(docs, func(d client.Summary) bool {
		return d.Kind != "memo" || !a.tagged(d.Tags) || author != "" && d.Authorship != author
	})
	slices.SortStableFunc(items, func(x, y client.Summary) int { return y.CreatedAt.Compare(x.CreatedAt) })
	if a.limit > 0 && a.limit < len(items) {
		items = items[:a.limit]
	}
	return items
}

type treeRow struct {
	client.Summary
	Depth      int `json:"depth"`
	ChildCount int `json:"childCount"`
}

func (a arguments) tree(docs []client.Summary) ([]treeRow, error) {
	parent := a.get("parent")
	found := parent == ""
	children := map[string][]client.Summary{}
	for _, d := range docs {
		if d.Kind != "doc" || d.ReviewStatus != "none" && d.ReviewStatus != "approved" {
			continue
		}
		if d.DocID == parent {
			found = true
		}
		id := ""
		if d.ParentID != nil {
			id = *d.ParentID
		}
		children[id] = append(children[id], d)
	}
	if !found {
		return nil, &client.APIError{Status: 404, DocID: parent, Hint: "Check the parent with moling tree."}
	}
	rows := []treeRow{}
	var walk func(string, int)
	walk = func(id string, depth int) {
		if a.depth > 0 && depth > a.depth {
			return
		}
		items := children[id]
		delete(children, id)
		slices.SortFunc(items, func(x, y client.Summary) int { return cmp.Compare(x.SortOrder, y.SortOrder) })
		for _, d := range items {
			if a.tagged(d.Tags) {
				rows = append(rows, treeRow{d, depth, len(children[d.DocID])})
			}
			walk(d.DocID, depth+1)
		}
	}
	walk(parent, 1)
	return rows, nil
}
