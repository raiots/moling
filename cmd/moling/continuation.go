package main

import (
	"encoding/json"
	"path/filepath"
	"regexp"
	"strings"

	"moling/internal/client"
)

var blankLine = regexp.MustCompile(`\n([ \t]*\n)+`)

func (a arguments) continuation() (client.RunRequest, error) {
	var req client.RunRequest
	if a.count("source", "delete", "reason") > 0 || a.count("end", "after", "before") > 1 {
		return req, invalid("use --insert with at most one of --end, --after or --before")
	}
	if a.has("digest") && a.count("before", "after") == 0 {
		return req, invalid("--digest requires --before or --after with --insert")
	}
	text, err := a.text()
	if err != nil {
		return req, err
	}
	text = strings.TrimSpace(text)
	if a.has("file") && isBatch(a.get("file"), text) {
		if a.count("end", "before", "after", "digest") != 0 {
			return req, invalid("specify positions inside the insert batch")
		}
		if err := decodeBatch([]byte(text), "groups", &req); err != nil {
			return req, err
		}
		return req, nil
	}
	g := client.Suggestion{Action: "insert", Position: "end", ExpectedDigest: a.get("digest")}
	for _, position := range []string{"before", "after"} {
		if a.has(position) {
			g.Position, g.AnchorID = position, a.get(position)
		}
	}
	g.Texts = blankLine.Split(strings.ReplaceAll(text, "\r\n", "\n"), -1)
	req.Groups = []client.Suggestion{g}
	return req, nil
}

func isBatch(path, text string) bool {
	return strings.EqualFold(filepath.Ext(path), ".json") || strings.HasPrefix(text, "{") ||
		strings.HasPrefix(text, "[") && (strings.HasPrefix(strings.TrimSpace(text[1:]), "{") || json.Valid([]byte(text)))
}

func validateGroupFields(data json.RawMessage, groups []client.Suggestion) error {
	var fields []map[string]json.RawMessage
	if json.Unmarshal(data, &fields) != nil || len(fields) != len(groups) {
		return invalid("invalid suggestion groups")
	}
	for i, g := range groups {
		keys := fields[i]
		if keys["id"] != nil && !idPattern.MatchString(g.ID) {
			return invalid("invalid suggestion group id")
		}
		if g.Action != "insert" {
			continue
		}
		if (g.Position == "" || g.Position == "end") && (keys["anchorId"] != nil || keys["expectedDigest"] != nil) {
			return invalid("end insertions cannot specify anchorId or expectedDigest")
		}
		if keys["position"] != nil && g.Position == "" || keys["sourceId"] != nil || keys["expectedDigest"] != nil && g.ExpectedDigest == "" {
			return invalid("invalid insert position, source or digest")
		}
	}
	return nil
}

func validateInsert(g client.Suggestion) error {
	anchored := g.Position == "before" || g.Position == "after"
	if g.SourceID != "" || !anchored && g.Position != "" && g.Position != "end" ||
		anchored != (g.AnchorID != "") || g.ExpectedDigest != "" && (!anchored || !digestPattern.MatchString(g.ExpectedDigest)) {
		return invalid("invalid insert position, anchor or digest")
	}
	if (g.Text == nil) == (g.Texts == nil) || g.Text != nil && strings.TrimSpace(*g.Text) == "" || g.Texts != nil && len(g.Texts) == 0 {
		return invalid("provide either text or texts for an insertion")
	}
	for _, text := range g.Texts {
		if strings.TrimSpace(text) == "" {
			return invalid("expected nonempty insert paragraphs")
		}
	}
	return nil
}
