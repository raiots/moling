package store

import "strings"

type RunRequest struct {
	RunID  string `json:"runId"`
	Label  string `json:"label"`
	Groups []struct {
		ID             string  `json:"id"`
		Action         string  `json:"action"`
		Reason         string  `json:"reason"`
		SourceID       string  `json:"sourceId"`
		ExpectedDigest string  `json:"expectedDigest"`
		Text           *string `json:"text"`
	} `json:"groups"`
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
	for _, input := range req.Groups {
		b, ok := paragraphs[input.SourceID]
		if input.SourceID == "" || input.ExpectedDigest == "" {
			return d, ErrInvalid
		}
		if !ok || input.ExpectedDigest != b.Digest {
			return d, BlockConflict{input.SourceID, b.Digest}
		}
		group := Group{ID: input.ID, Action: input.Action, Reason: input.Reason, Sources: []Source{{b.ID, b.Digest, b.Text}}, Outputs: []Output{}}
		if group.ID == "" {
			group.ID = newID("group")
		}
		if !idPattern.MatchString(group.ID) {
			return d, ErrInvalid
		}
		if input.Text != nil {
			group.Outputs = append(group.Outputs, Output{newID("output"), *input.Text})
		}
		run.Groups = append(run.Groups, group)
	}
	if !run.valid(id) {
		return d, ErrInvalid
	}
	d.Runs = append(d.Runs, run)
	return d, s.save(d)
}
