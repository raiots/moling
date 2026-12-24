package store

import (
	"cmp"
	"encoding/json"
	"strings"
)

type RunRequest struct {
	RunID  string            `json:"runId"`
	Label  string            `json:"label"`
	Groups []RunGroupRequest `json:"groups"`
}

type RunGroupRequest struct {
	Position       string   `json:"position"`
	AnchorID       string   `json:"anchorId"`
	Texts          []string `json:"texts"`
	ID             string   `json:"id"`
	Action         string   `json:"action"`
	Reason         string   `json:"reason"`
	SourceID       string   `json:"sourceId"`
	ExpectedDigest string   `json:"expectedDigest"`
	Text           *string  `json:"text"`
}

func (s *Store) AppendRun(id, actor string, req RunRequest) (Document, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	d, err := s.checked(id)
	if err != nil {
		return Document{}, err
	}
	if d.ReviewStatus == "archived" || d.Kind != "doc" {
		return d, ErrInvalid
	}
	d = d.ClientSnapshot()
	run := Run{SchemaVersion: 1, DocID: id, RunID: req.RunID, BaseRevision: d.Revision, Actor: actor, Origin: "ai", Label: req.Label}
	if run.RunID == "" {
		run.RunID = newID("run")
	}
	if !idPattern.MatchString(run.RunID) {
		return d, ErrInvalid
	}
	if strings.TrimSpace(run.Label) == "" {
		run.Label = "AI 润色"
	}
	for _, existing := range d.Runs {
		if existing.RunID == run.RunID {
			return d, ErrInvalid
		}
	}
	paragraphs := map[string]Block{}
	for _, b := range d.Blocks() {
		if b.Type == "paragraph" {
			paragraphs[b.ID] = b
		}
	}
	remaining := MaxHumanUpdateBytes
	for _, input := range req.Groups {
		group, err := input.group(paragraphs)
		if err != nil {
			return d, err
		}
		for _, source := range group.Sources {
			remaining -= len(source.SnapshotText)
			if remaining < 0 {
				return d, ErrTooLarge
			}
		}
		run.Groups = append(run.Groups, group)
	}
	if !run.valid(id) {
		return d, ErrInvalid
	}
	payload, err := json.Marshal(run)
	if err != nil {
		return d, err
	}
	if len(payload) > MaxHumanUpdateBytes {
		return d, ErrTooLarge
	}
	next := d
	next.Runs = append(next.Runs, run)
	data, err := json.Marshal(next)
	if err != nil {
		return d, err
	}
	if len(data) > maxDocumentBytes {
		return d, ErrTooLarge
	}
	return next, replace(s.path(id), data)
}

func (input RunGroupRequest) group(paragraphs map[string]Block) (Group, error) {
	g := Group{ID: input.ID, Action: input.Action, Reason: input.Reason, Position: input.Position, AnchorID: input.AnchorID, Sources: []Source{}, Outputs: []Output{}}
	if g.ID == "" {
		g.ID = newID("group")
	}
	if !idPattern.MatchString(g.ID) || (input.Text != nil && input.Texts != nil) {
		return g, ErrInvalid
	}
	id := input.SourceID
	if input.Action == "insert" {
		if id != "" {
			return g, ErrInvalid
		}
		g.Position = cmp.Or(input.Position, "end")
		switch g.Position {
		case "end":
			if input.AnchorID != "" || input.ExpectedDigest != "" {
				return g, ErrInvalid
			}
		case "before", "after":
			id = input.AnchorID
			if id == "" {
				return g, ErrInvalid
			}
		default:
			return g, ErrInvalid
		}
	} else if id == "" || input.ExpectedDigest == "" || input.Texts != nil || input.Position != "" || input.AnchorID != "" {
		return g, ErrInvalid
	}
	if id != "" {
		b, ok := paragraphs[id]
		if !ok || input.ExpectedDigest != "" && input.ExpectedDigest != b.Digest {
			return g, BlockConflict{id, b.Digest}
		}
		g.Sources = append(g.Sources, Source{b.ID, b.Digest, b.Text})
	}
	texts := input.Texts
	if input.Text != nil {
		texts = []string{*input.Text}
	}
	for _, text := range texts {
		g.Outputs = append(g.Outputs, Output{ID: newID("output"), Text: text})
	}
	return g, nil
}
