package store

import (
	"bytes"
	"encoding/json"
	"errors"
	"regexp"
	"strconv"
	"time"
	"unicode/utf8"
)

var (
	ErrUnknown      = errors.New("未知文稿")
	ErrInvalid      = errors.New("人工稿结构无效")
	ErrCorrupt      = errors.New("文稿文件损坏，已保留原文件")
	ErrConflict     = errors.New("版本冲突")
	revisionPattern = regexp.MustCompile("^rev-([1-9][0-9]*)$")
)

type Human struct {
	SchemaVersion int             `json:"schemaVersion"`
	Title         string          `json:"title"`
	HumanDoc      json.RawMessage `json:"humanDoc"`
	HumanMarkdown string          `json:"humanMarkdown"`
}

type Document struct {
	Human
	DocID     string    `json:"docId"`
	Revision  string    `json:"revision"`
	UpdatedAt time.Time `json:"updatedAt"`
	Runs      []Run     `json:"runs"`
}

type Run struct {
	SchemaVersion int     `json:"schemaVersion"`
	DocID         string  `json:"docId"`
	RunID         string  `json:"runId"`
	BaseRevision  string  `json:"baseRevision"`
	Actor         string  `json:"actor"`
	Origin        string  `json:"origin"`
	Label         string  `json:"label"`
	Groups        []Group `json:"groups"`
}

type Group struct {
	ID      string   `json:"id"`
	Sources []Source `json:"sources"`
	Outputs []Output `json:"outputs"`
}

type Source struct {
	ID           string `json:"id"`
	Digest       string `json:"digest"`
	SnapshotText string `json:"snapshotText"`
}

type Output struct {
	ID   string `json:"id"`
	Text string `json:"text"`
}

func decode(data []byte, dst any) bool {
	var fields map[string]json.RawMessage
	if !utf8.Valid(data) || json.Unmarshal(data, &fields) != nil {
		return false
	}
	for _, key := range []string{"title", "humanMarkdown"} {
		if v := fields[key]; len(v) == 0 || bytes.Equal(v, []byte("null")) {
			return false
		}
	}
	decoder := json.NewDecoder(bytes.NewReader(data))
	decoder.DisallowUnknownFields()
	return decoder.Decode(dst) == nil
}

func parseHuman(data []byte) (Human, error) {
	var h Human
	if !decode(data, &h) {
		return Human{}, ErrInvalid
	}
	if doc := h.validatedDoc(); doc == nil || h.HumanMarkdown != humanMarkdown(h.Title, *doc) {
		return Human{}, ErrInvalid
	}
	return h, nil
}

func (d Document) version() int64 {
	m := revisionPattern.FindStringSubmatch(d.Revision)
	if m == nil {
		return 0
	}
	n, err := strconv.ParseInt(m[1], 10, 63)
	if err != nil {
		return 0
	}
	return n
}

func parseDocument(id string, data []byte) (Document, error) {
	var d Document
	if !decode(data, &d) || d.DocID != id || d.version() == 0 || d.UpdatedAt.IsZero() || d.Runs == nil {
		return Document{}, ErrCorrupt
	}
	if doc := d.Human.validatedDoc(); doc == nil || d.HumanMarkdown != humanMarkdown(d.Title, *doc) {
		return Document{}, ErrCorrupt
	}
	if id == "draft" && len(d.Runs) != 0 || id == "sample" && len(d.Runs) != 1 {
		return Document{}, ErrCorrupt
	}
	for _, r := range d.Runs {
		if !r.valid(id) {
			return Document{}, ErrCorrupt
		}
	}
	return d, nil
}

func (r Run) valid(id string) bool {
	if r.SchemaVersion != 1 || r.DocID != id || r.RunID == "" || !revisionPattern.MatchString(r.BaseRevision) ||
		r.Origin != "ai" || r.Actor == "" || r.Label == "" || len(r.Groups) != 2 {
		return false
	}
	groups, sources, outputs := map[string]bool{}, map[string]bool{}, map[string]bool{}
	for _, g := range r.Groups {
		if g.ID == "" || groups[g.ID] || len(g.Sources) != 1 || len(g.Outputs) != 1 {
			return false
		}
		s, o := g.Sources[0], g.Outputs[0]
		if s.ID == "" || sources[s.ID] || s.SnapshotText == "" || s.Digest != paragraphDigest([]node{{Type: "text", Text: &s.SnapshotText}}) ||
			o.ID == "" || outputs[o.ID] || o.Text == "" {
			return false
		}
		groups[g.ID], sources[s.ID], outputs[o.ID] = true, true, true
	}
	return true
}
