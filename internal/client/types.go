package client

import (
	"encoding/json"
	"time"
)

type Health struct {
	SeedDemo     bool   `json:"seedDemo"`
	BuildVersion string `json:"buildVersion"`
	Status       string `json:"status"`
	Mode         string `json:"mode"`
	AuthRequired bool   `json:"authRequired"`
}

type Identity struct {
	ServerVersion string `json:"serverVersion"`
	Actor         string `json:"actor"`
	PrincipalType string `json:"principalType"`
	Scope         string `json:"scope"`
	Version       string `json:"version"`
	AuthRequired  bool   `json:"authRequired"`
}

type Entry struct {
	DocID      string    `json:"docId"`
	Title      string    `json:"title"`
	Kind       string    `json:"kind"`
	ParentID   *string   `json:"parentId"`
	Tags       []string  `json:"tags"`
	Authorship string    `json:"authorship"`
	CreatedAt  time.Time `json:"createdAt"`
	UpdatedAt  time.Time `json:"updatedAt"`
}

type SearchHit struct {
	Entry
	Snippet     string   `json:"snippet"`
	MatchFields []string `json:"matchFields"`
}

type Metadata struct {
	Entry
	Revision         string   `json:"revision"`
	SortOrder        int      `json:"sortOrder"`
	CreatedBy        string   `json:"createdBy"`
	ReviewStatus     string   `json:"reviewStatus"`
	ProposedParentID *string  `json:"proposedParentId"`
	ProposedReason   string   `json:"proposedReason"`
	Citations        []string `json:"citations"`
}

type Summary struct {
	Metadata
	HasPolish bool   `json:"hasPolish"`
	Excerpt   string `json:"excerpt"`
}

type Document struct {
	Metadata
	AITitle       string          `json:"aiTitle,omitempty"`
	SchemaVersion int             `json:"schemaVersion"`
	HumanDoc      json.RawMessage `json:"humanDoc"`
	HumanMarkdown string          `json:"humanMarkdown"`
	Runs          []Run           `json:"runs"`
}

type Merged struct {
	DocID    string `json:"docId"`
	Revision string `json:"revision"`
	Markdown string `json:"mergedMarkdown"`
}

type Paragraphs struct {
	DocID        string  `json:"docId"`
	Title        string  `json:"title"`
	Kind         string  `json:"kind"`
	Revision     string  `json:"revision"`
	Authorship   string  `json:"authorship"`
	ReviewStatus string  `json:"reviewStatus"`
	Blocks       []Block `json:"blocks"`
}

type Block struct {
	ID       string `json:"id"`
	Type     string `json:"type"`
	Digest   string `json:"digest"`
	Text     string `json:"text"`
	Markdown string `json:"markdown"`
}

type Proposal struct {
	Title            string   `json:"title"`
	ProposedParentID string   `json:"proposedParentId,omitempty"`
	ProposedReason   string   `json:"proposedReason,omitempty"`
	Tags             []string `json:"tags,omitempty"`
	Markdown         string   `json:"markdown,omitempty"`
}

type Run struct {
	SchemaVersion int               `json:"schemaVersion"`
	DocID         string            `json:"docId"`
	RunID         string            `json:"runId"`
	BaseRevision  string            `json:"baseRevision"`
	Actor         string            `json:"actor"`
	Origin        string            `json:"origin"`
	Label         string            `json:"label"`
	Groups        []json.RawMessage `json:"groups"`
}

type RunRequest struct {
	RunID  string       `json:"runId,omitempty"`
	Label  string       `json:"label,omitempty"`
	Groups []Suggestion `json:"groups"`
}

type Suggestion struct {
	Position       string   `json:"position,omitempty"`
	AnchorID       string   `json:"anchorId,omitempty"`
	Texts          []string `json:"texts,omitempty"`
	ID             string   `json:"id,omitempty"`
	SourceID       string   `json:"sourceId,omitempty"`
	ExpectedDigest string   `json:"expectedDigest,omitempty"`
	Action         string   `json:"action,omitempty"`
	Text           *string  `json:"text,omitempty"`
	Reason         string   `json:"reason,omitempty"`
}

type Patch struct {
	Operations []BlockOperation `json:"operations"`
}

type BlockOperation struct {
	Op             string  `json:"op"`
	BlockID        string  `json:"blockId,omitempty"`
	ExpectedDigest string  `json:"expectedDigest,omitempty"`
	Markdown       *string `json:"markdown,omitempty"`
}

type ChangeRequest struct {
	Title      string      `json:"title"`
	Reason     string      `json:"reason,omitempty"`
	Operations []Operation `json:"operations"`
}

type Operation struct {
	Op           string          `json:"op"`
	DocID        string          `json:"docId,omitempty"`
	TempID       string          `json:"tempId,omitempty"`
	Title        string          `json:"title,omitempty"`
	ParentID     *string         `json:"parentId,omitempty"`
	ParentTempID string          `json:"parentTempId,omitempty"`
	Index        *int            `json:"index,omitempty"`
	Tags         []string        `json:"tags,omitempty"`
	Citations    []string        `json:"citations,omitempty"`
	Markdown     *string         `json:"markdown,omitempty"`
	HumanDoc     json.RawMessage `json:"humanDoc,omitempty"`
}

type ChangeSet struct {
	ChangeRequest
	ID                string          `json:"id"`
	Status            string          `json:"status"`
	Actor             string          `json:"actor"`
	CreatedAt         time.Time       `json:"createdAt"`
	ReviewedAt        *time.Time      `json:"reviewedAt,omitempty"`
	ReviewedBy        string          `json:"reviewedBy,omitempty"`
	RevertedAt        *time.Time      `json:"revertedAt,omitempty"`
	RevertedBy        string          `json:"revertedBy,omitempty"`
	CreatedIDs        map[int]string  `json:"createdIds,omitempty"`
	Preview           []Summary       `json:"preview"`
	AppliedDocIDs     []string        `json:"appliedDocIds,omitempty"`
	BeforeSnapshots   json.RawMessage `json:"beforeSnapshots,omitempty"`
	AfterSnapshots    json.RawMessage `json:"afterSnapshots,omitempty"`
	RevertedSnapshots json.RawMessage `json:"revertedSnapshots,omitempty"`
}
