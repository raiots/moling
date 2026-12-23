package store

import (
	"bytes"
	"crypto/sha256"
	"encoding/json"
	"fmt"
	"sort"
)

// 与 web/src/domain/digest.ts 一致。按节点顺序编码紧凑 JSON，排除 ID 与界面属性，保留格式、链接和原始空白。
func paragraphDigest(content []node) string {
	tokens := make([]any, 0, len(content))
	for _, child := range withoutOrigins(content) {
		if child.Type == "inlineMath" {
			tokens = append(tokens, []any{"inlineMath", child.Attrs["latex"]})
			continue
		}
		if child.Type == "hardBreak" {
			tokens = append(tokens, []string{"hardBreak"})
			continue
		}
		marks := make([][]any, 0, len(child.Marks))
		for _, mark := range child.Marks {
			token := []any{mark.Type}
			if mark.Type == "link" {
				token = append(token, mark.Attrs["href"], mark.Attrs["title"])
			}
			marks = append(marks, token)
		}
		sort.SliceStable(marks, func(i, j int) bool { return marks[i][0].(string) < marks[j][0].(string) })
		tokens = append(tokens, []any{"text", child.Text, marks})
	}
	var b bytes.Buffer
	enc := json.NewEncoder(&b)
	enc.SetEscapeHTML(false)
	_ = enc.Encode(tokens)
	return fmt.Sprintf("sha256:%x", sha256.Sum256(bytes.TrimSuffix(b.Bytes(), []byte("\n"))))
}
