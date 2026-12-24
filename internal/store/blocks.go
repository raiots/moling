package store

import (
	"crypto/sha256"
	"encoding/json"
	"errors"
	"fmt"
	"slices"
	"strings"
	"time"
)

var ErrForbidden = errors.New("operation forbidden")

type Block struct {
	ID       string `json:"id"`
	Type     string `json:"type"`
	Digest   string `json:"digest"`
	Text     string `json:"text"`
	Markdown string `json:"markdown"`
}

type BlockConflict struct {
	BlockID string `json:"blockId"`
	Digest  string `json:"digest"`
}

func (c BlockConflict) Error() string { return "block digest mismatch" }
func (c BlockConflict) Unwrap() error { return ErrConflict }

func (n node) plainText() string {
	switch n.Type {
	case "text":
		return *n.Text
	case "inlineMath", "blockMath":
		return n.Attrs["latex"].(string)
	case "hardBreak":
		return "\n"
	}
	var b strings.Builder
	for i, child := range n.Content {
		if i > 0 && n.Type != "paragraph" && n.Type != "heading" && n.Type != "codeBlock" {
			b.WriteByte('\n')
		}
		b.WriteString(child.plainText())
	}
	return b.String()
}

func (n node) blockDigest() string {
	if n.Type == "paragraph" {
		return paragraphDigest(n.Content)
	}
	return fmt.Sprintf("sha256:%x", sha256.Sum256([]byte(n.Type+"\n"+n.markdown())))
}

func (d Document) Blocks() []Block {
	nodes := d.validatedDoc().Content
	used := map[string]bool{}
	for _, n := range nodes {
		if id, ok := n.Attrs["id"].(string); ok {
			used[id] = true
		}
	}
	out := make([]Block, len(nodes))
	for i, n := range nodes {
		b := Block{Type: n.Type, Text: n.plainText(), Markdown: n.markdown(), Digest: n.blockDigest()}
		if n.Type == "paragraph" {
			b.ID = n.Attrs["id"].(string)
		} else {
			b.ID = fmt.Sprintf("@%d", i)
			for used[b.ID] {
				b.ID = "@" + b.ID
			}
		}
		out[i] = b
	}
	return out
}

type BlockOperation struct {
	Op             string  `json:"op"`
	BlockID        string  `json:"blockId"`
	ExpectedDigest string  `json:"expectedDigest"`
	Markdown       *string `json:"markdown"`
}

type patchBlock struct {
	id, digest, kind string
	raw              json.RawMessage
}

func (d Document) patch(ops []BlockOperation) (Human, error) {
	if len(ops) == 0 || len(ops) > 1000 {
		return Human{}, ErrInvalid
	}
	var original struct{ Content []json.RawMessage }
	if err := json.Unmarshal(d.HumanDoc, &original); err != nil {
		return Human{}, ErrCorrupt
	}
	items := make([]patchBlock, len(original.Content))
	for i, b := range d.Blocks() {
		items[i] = patchBlock{b.ID, b.Digest, b.Type, original.Content[i]}
	}
	for _, op := range ops {
		index := slices.IndexFunc(items, func(b patchBlock) bool { return op.BlockID != "" && b.id == op.BlockID })
		edit := op.Op == "replace_block" || op.Op == "delete_block"
		if !edit && op.Op != "insert_before" && op.Op != "insert_after" {
			return Human{}, ErrInvalid
		}
		if edit && (op.BlockID == "" || op.ExpectedDigest == "") || !edit && op.ExpectedDigest != "" {
			return Human{}, ErrInvalid
		}
		if op.BlockID != "" && index < 0 {
			return Human{}, BlockConflict{BlockID: op.BlockID}
		}
		if edit && op.ExpectedDigest != items[index].digest {
			return Human{}, BlockConflict{op.BlockID, items[index].digest}
		}
		if op.Op == "delete_block" {
			if op.Markdown != nil {
				return Human{}, ErrInvalid
			}
			items = slices.Delete(items, index, index+1)
			continue
		}
		if op.Markdown == nil {
			return Human{}, ErrInvalid
		}
		nodes, err := parseMarkdown(*op.Markdown)
		if err != nil || len(nodes) == 0 || edit && len(nodes) != 1 {
			return Human{}, ErrInvalid
		}
		if edit {
			if (items[index].kind == "paragraph") != (nodes[0].Type == "paragraph") {
				return Human{}, ErrInvalid
			}
			if nodes[0].Type == "paragraph" {
				nodes[0].Attrs["id"] = op.BlockID
			}
		}
		insert := make([]patchBlock, len(nodes))
		for i, n := range nodes {
			raw, err := json.Marshal(n)
			if err != nil {
				return Human{}, err
			}
			id, _ := n.Attrs["id"].(string)
			insert[i] = patchBlock{id: id, kind: n.Type, raw: raw}
		}
		if edit {
			insert[0].id = op.BlockID
			if !nodes[0].block(map[string]bool{}, true) {
				return Human{}, ErrInvalid
			}
			insert[0].digest = nodes[0].blockDigest()
			items[index] = insert[0]
			continue
		}
		if op.BlockID == "" {
			index = 0
			if op.Op == "insert_after" {
				index = len(items)
			}
		} else if op.Op == "insert_after" {
			index++
		}
		items = slices.Insert(items, index, insert...)
	}
	content := make([]json.RawMessage, len(items))
	for i, item := range items {
		content[i] = item.raw
	}
	raw, err := json.Marshal(map[string]any{"type": "doc", "content": content})
	if err != nil {
		return Human{}, err
	}
	return manuscript(d.Title, raw, nil)
}

func (d Document) AllowsAgentPatch() bool {
	return d.Authorship == "ai" && d.ReviewStatus == "pending" && len(d.Runs) == 0 && len(d.validatedDoc().Content) > 0
}

func (s *Store) PatchBlocks(id, etag string, agent bool, ops []BlockOperation, dry bool) (Document, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	d, err := s.checked(id)
	if err != nil {
		return Document{}, err
	}
	if agent && !d.AllowsAgentPatch() {
		return d, ErrForbidden
	}
	if d.ReviewStatus == "archived" {
		return d, ErrInvalid
	}
	if d.ETag() != etag {
		return d, ErrConflict
	}
	if !agent {
		d = d.ClientSnapshot()
	}
	h, err := d.patch(ops)
	if err != nil {
		return d, err
	}
	if !agent && d.repeatsDraft(h) {
		return d, invalid("人工稿中包含原始 AI 初稿，请重新读取文稿")
	}
	d.Human = h
	if err := d.checkUpdateSize(); err != nil {
		return Document{}, err
	}
	if !agent && d.Authorship == "ai" {
		d.Authorship = "mixed"
	}
	d.revise(time.Now().UTC())
	if dry {
		return d, nil
	}
	return d, s.save(d)
}
