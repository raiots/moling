package store

import (
	"bytes"
	"encoding/json"
	jsonv2 "encoding/json/v2"
	"regexp"
	"slices"
	"strings"
	"time"
)

var idPattern = regexp.MustCompile(`^[a-zA-Z0-9][a-zA-Z0-9_-]{0,63}$`)

type Metadata struct {
	Kind             string    `json:"kind"`
	ParentID         *string   `json:"parentId"`
	SortOrder        int       `json:"sortOrder"`
	Tags             []string  `json:"tags"`
	CreatedAt        time.Time `json:"createdAt"`
	Authorship       string    `json:"authorship"`
	CreatedBy        string    `json:"createdBy"`
	ReviewStatus     string    `json:"reviewStatus"`
	ProposedParentID *string   `json:"proposedParentId"`
	ProposedReason   string    `json:"proposedReason"`
	Citations        []string  `json:"citations"`
}

func humanMeta(kind string, now time.Time) Metadata {
	return Metadata{Kind: kind, Tags: []string{}, Citations: []string{}, CreatedAt: now, Authorship: "human", CreatedBy: "human:owner", ReviewStatus: "none"}
}

func (m Metadata) inTree() bool {
	return m.Kind == "doc" && (m.ReviewStatus == "none" || m.ReviewStatus == "approved")
}

func (d *Document) validateMeta(fields map[string]json.RawMessage) bool {
	keys := []string{"kind", "parentId", "sortOrder", "tags", "createdAt", "authorship", "createdBy", "reviewStatus", "proposedParentId", "proposedReason", "citations"}
	legacy := d.DocID == "draft" || d.DocID == "sample"
	if legacy && !slices.ContainsFunc(keys, func(k string) bool { return fields[k] != nil }) {
		d.Metadata = humanMeta("doc", d.UpdatedAt)
		if d.DocID == "sample" {
			d.SortOrder = 1
		}
		return true
	}
	for _, k := range keys {
		if fields[k] == nil || (k != "parentId" && k != "proposedParentId" && bytes.Equal(fields[k], []byte("null"))) {
			return false
		}
	}
	if d.Kind != "doc" && d.Kind != "memo" || legacy && d.Kind != "doc" || d.SortOrder < 0 ||
		d.CreatedAt.IsZero() || strings.TrimSpace(d.CreatedBy) == "" ||
		!slices.Contains([]string{"human", "ai", "mixed"}, d.Authorship) ||
		!slices.Contains([]string{"none", "pending", "approved", "archived"}, d.ReviewStatus) {
		return false
	}
	if d.ParentID != nil && (!idPattern.MatchString(*d.ParentID) || *d.ParentID == d.DocID) ||
		!d.inTree() && (d.ParentID != nil || d.SortOrder != 0) ||
		d.Kind == "memo" && d.ReviewStatus != "none" && d.ReviewStatus != "archived" ||
		d.ProposedParentID != nil && !idPattern.MatchString(*d.ProposedParentID) {
		return false
	}
	if d.ReviewStatus == "pending" && d.Authorship == "human" || d.Kind == "doc" && d.Authorship == "ai" && d.ReviewStatus == "none" {
		return false
	}
	tags, refs, ok := normalize(d.DocID, d.Tags, d.Citations)
	return ok && slices.Equal(tags, d.Tags) && slices.Equal(refs, d.Citations)
}

func normalize(id string, tags, refs []string) ([]string, []string, bool) {
	clean, unique := []string{}, []string{}
	seen := map[string]bool{}
	for _, tag := range tags {
		tag = strings.TrimSpace(tag)
		if tag == "" {
			return nil, nil, false
		}
		if !seen[tag] {
			clean = append(clean, tag)
			seen[tag] = true
		}
	}
	clear(seen)
	for _, ref := range refs {
		if !idPattern.MatchString(ref) || ref == id {
			return nil, nil, false
		}
		if !seen[ref] {
			unique = append(unique, ref)
			seen[ref] = true
		}
	}
	return clean, unique, true
}

const MaxHumanUpdateBytes = 2 << 20

type humanUpdate struct {
	PreviousTitle *string `json:"previousTitle,omitempty"`
	Human
	Tags      []string `json:"tags"`
	Citations []string `json:"citations"`
}

func (d Document) checkUpdateSize() error {
	data, err := jsonv2.Marshal(humanUpdate{Human: d.Human, Tags: d.Tags, Citations: d.Citations})
	if err != nil {
		return err
	}
	if len(data) > MaxHumanUpdateBytes {
		return ErrTooLarge
	}
	return nil
}

func parseUpdate(data []byte) (humanUpdate, error) {
	var h humanUpdate
	fields := decode(data, &h)
	if fields == nil || bytes.Equal(fields["tags"], []byte("null")) || bytes.Equal(fields["citations"], []byte("null")) {
		return humanUpdate{}, ErrInvalid
	}
	if doc := h.validatedDoc(); doc == nil || h.HumanMarkdown != humanMarkdown(h.Title, *doc) {
		return humanUpdate{}, ErrInvalid
	}
	return h, nil
}
