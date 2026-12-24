package store

import (
	"bytes"
	"encoding/json"
	"errors"
	"regexp"
	"strconv"
	"strings"
	"time"
	"unicode/utf8"

	"moling/internal/strictjson"
)

const maxDocumentBytes = 8 << 20

var (
	ErrUnknown      = errors.New("未知文稿")
	ErrInvalid      = errors.New("人工稿结构无效")
	ErrTooLarge     = errors.New("保存内容超过大小限制")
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
	AITitle string `json:"aiTitle,omitempty"`
	Human
	Metadata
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
	Position string   `json:"position,omitempty"`
	AnchorID string   `json:"anchorId,omitempty"`
	Action   string   `json:"action,omitempty"`
	Reason   string   `json:"reason,omitempty"`
	ID       string   `json:"id"`
	Sources  []Source `json:"sources"`
	Outputs  []Output `json:"outputs"`
}

type Source struct {
	ID           string `json:"id"`
	Digest       string `json:"digest"`
	SnapshotText string `json:"snapshotText"`
}

type Output struct {
	Block *node  `json:"block,omitempty"`
	ID    string `json:"id"`
	Text  string `json:"text"`
}

func decode(data []byte, dst any) map[string]json.RawMessage {
	fields := strictjson.DecodeObject(data, dst)
	for _, key := range []string{"title", "humanMarkdown"} {
		if v := fields[key]; len(v) == 0 || bytes.Equal(v, []byte("null")) {
			return nil
		}
	}
	return fields
}

func parseHuman(data []byte) (Human, error) {
	h, err := parseUpdate(data)
	return h.Human, err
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
	fields := decode(data, &d)
	if fields == nil || !idPattern.MatchString(id) || !d.validateMeta(fields) || d.DocID != id || d.version() == 0 || d.UpdatedAt.IsZero() || d.Runs == nil {
		return Document{}, ErrCorrupt
	}
	if doc := d.Human.validatedDoc(); doc == nil || d.HumanMarkdown != humanMarkdown(d.Title, *doc) {
		return Document{}, ErrCorrupt
	}
	seen := map[string]bool{}
	for _, r := range d.Runs {
		if seen[r.RunID] || !r.valid(id) {
			return Document{}, ErrCorrupt
		}
		seen[r.RunID] = true
	}
	return d, nil
}

var digestPattern = regexp.MustCompile("^sha256:[0-9a-f]{64}$")

func (r Run) valid(id string) bool {
	if r.SchemaVersion != 1 || r.DocID != id || strings.TrimSpace(r.RunID) == "" || !revisionPattern.MatchString(r.BaseRevision) ||
		r.Origin != "ai" || strings.TrimSpace(r.Actor) == "" || strings.TrimSpace(r.Label) == "" || len(r.Groups) == 0 {
		return false
	}
	groups, sources, outputs := map[string]bool{}, map[string]bool{}, map[string]bool{}
	for _, g := range r.Groups {
		if strings.TrimSpace(g.ID) == "" || groups[g.ID] || len(g.Reason) > 4096 || !utf8.ValidString(g.Reason) || !g.validShape() {
			return false
		}
		groups[g.ID] = true
		for _, s := range g.Sources {
			if strings.TrimSpace(s.ID) == "" || !digestPattern.MatchString(s.Digest) {
				return false
			}
			if g.Action != "insert" {
				if sources[s.ID] || s.SnapshotText == "" {
					return false
				}
				sources[s.ID] = true
			}
		}
		for _, o := range g.Outputs {
			if strings.TrimSpace(o.ID) == "" || outputs[o.ID] || strings.TrimSpace(o.Text) == "" {
				return false
			}
			if o.Block != nil && (g.Action != "insert" || !o.Block.block(map[string]bool{}, true) || o.Block.outputText() != o.Text) {
				return false
			}
			outputs[o.ID] = true
		}
	}
	return true
}

func (g Group) validShape() bool {
	if g.Action == "insert" {
		if len(g.Outputs) == 0 {
			return false
		}
		switch g.Position {
		case "", "end":
			return g.AnchorID == "" && len(g.Sources) == 0
		case "before", "after":
			return g.AnchorID != "" && len(g.Sources) == 1 && g.Sources[0].ID == g.AnchorID
		default:
			return false
		}
	}
	if g.Position != "" || g.AnchorID != "" || len(g.Sources) != 1 {
		return false
	}
	switch g.Action {
	case "delete":
		return len(g.Outputs) == 0
	case "", "replace":
		return len(g.Outputs) == 1
	default:
		return false
	}
}
