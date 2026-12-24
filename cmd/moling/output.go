package main

import (
	"cmp"
	"encoding/json"
	"fmt"
	"os"
	"strings"

	"moling/internal/client"
)

func (a arguments) output(v any) error {
	if a.has("json") || a.name == "schema" && !a.has("help") || a.get("format") == "json" && !a.has("help") {
		return json.NewEncoder(os.Stdout).Encode(v)
	}
	var b strings.Builder
	if a.has("dry-run") {
		b.WriteString("Preview only. No changes saved.\n")
	}
	switch x := v.(type) {
	case string:
		b.WriteString(x)
	case session:
		fmt.Fprintf(&b, "Profile: %s\nConfig: %s\nConnected: %s (server %s, api v%s)\n", x.Profile, x.ConfigPath, x.Server, cmp.Or(x.ServerVersion, "unknown"), x.Version)
		identity(&b, x.Identity)
	case overview:
		fmt.Fprintf(&b, "Health: %s (server %s, api v%s)\n", x.Health.Status, cmp.Or(x.ServerVersion, "unknown"), x.Version)
		identity(&b, x.Identity)
		fmt.Fprintf(&b, "Documents: %d  Memos: %d  Pending proposals: %d  Pending change sets: %d\nCatalog version: %s\n", x.DocCount, x.MemoCount, x.PendingProposals, x.PendingChangeSets, x.CatalogVersion)
	case []treeRow:
		for _, row := range x {
			badge := ""
			if row.Authorship != "human" {
				badge = " [" + row.Authorship + "]"
			}
			fmt.Fprintf(&b, "%s%s %s  %s%s%s  (%d children)\n", strings.Repeat("  ", row.Depth-1), row.DocID, row.Revision, cmp.Or(row.Title, "(untitled)"), badge, tags(row.Tags), row.ChildCount)
		}
	case []client.SearchHit:
		for _, hit := range x {
			fmt.Fprintf(&b, "%s [%s] %s%s\n  %s\n", hit.DocID, hit.Kind, hit.Title, tags(hit.Tags), hit.Snippet)
		}
	case []client.Summary:
		for _, d := range x {
			fmt.Fprintf(&b, "%s  %s [%s]%s  %s\n", d.CreatedAt.Format("2006-01-02 15:04"), d.DocID, d.Authorship, tags(d.Tags), d.Excerpt)
		}
	case inbox:
		for _, d := range x.Proposals {
			fmt.Fprintf(&b, "Proposal %s [%s] %s\n", d.DocID, d.ReviewStatus, d.Title)
		}
		changeList(&b, x.ChangeSets)
	case client.Merged:
		_, err := fmt.Fprintln(os.Stdout, strings.TrimSuffix(x.Markdown, "\n"))
		return err
	case client.Paragraphs:
		fmt.Fprintf(&b, "%s %s  %s\n", x.DocID, x.Revision, x.Title)
		for _, block := range x.Blocks {
			fmt.Fprintf(&b, "\n%s [%s] %s\n%s\n", block.ID, block.Type, block.Digest, block.Markdown)
		}
	case client.Document:
		fmt.Fprintf(&b, "docId: %s  revision: %s  authorship: %s  reviewStatus: %s  tags: %s\n", x.DocID, x.Revision, x.Authorship, x.ReviewStatus, strings.Join(x.Tags, ", "))
		if a.name == "get" && x.Kind == "doc" && x.Authorship == "ai" {
			fmt.Fprintln(&b, "No human content yet. Use --format merged to read the AI draft.")
		} else if a.name == "get" || a.has("dry-run") {
			fmt.Fprintf(&b, "\n%s", x.HumanMarkdown)
		}
	case client.Run:
		fmt.Fprintf(&b, "Submitted %s for %s (%s, %d suggestions)\n", x.RunID, x.DocID, x.BaseRevision, len(x.Groups))
	case []client.ChangeSet:
		changeList(&b, x)
	case client.ChangeSet:
		changeList(&b, []client.ChangeSet{x})
		if x.Reason != "" {
			fmt.Fprintln(&b, x.Reason)
		}
		for _, op := range x.Operations {
			data, err := json.Marshal(op)
			if err != nil {
				return err
			}
			fmt.Fprintf(&b, "  %s\n", data)
		}
		for _, d := range x.Preview {
			fmt.Fprintf(&b, "  Affected: %s %s\n", d.DocID, d.Title)
		}
	case object:
		fmt.Fprintln(&b, "Removed profile", x["profile"])
	}
	if b.Len() == 0 {
		b.WriteString("No results.")
	}
	_, err := fmt.Fprintln(os.Stdout, strings.TrimSuffix(b.String(), "\n"))
	return err
}

func tags(values []string) string {
	if len(values) == 0 {
		return ""
	}
	return " #" + strings.Join(values, " #")
}
func identity(b *strings.Builder, id client.Identity) {
	fmt.Fprintf(b, "Actor: %s  Principal: %s  Scope: %s\n", id.Actor, id.PrincipalType, id.Scope)
}
func changeList(b *strings.Builder, items []client.ChangeSet) {
	for _, c := range items {
		fmt.Fprintf(b, "CR %s [%s] %s (%d operations)\n", c.ID, c.Status, c.Title, len(c.Operations))
	}
}
