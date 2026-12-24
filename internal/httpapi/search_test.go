package httpapi

import (
	"encoding/json"
	"net/url"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func TestSearchEndpoint(t *testing.T) {
	s := start(t)
	query := func(q string, status int) string {
		t.Helper()
		body, header := s.request(t, "GET", "/api/search?q="+url.QueryEscape(q), "", "", status)
		if header.Get("Cache-Control") != "no-store" || !strings.HasPrefix(header.Get("Content-Type"), "application/json") {
			t.Fatal(header)
		}
		return strings.TrimSpace(body)
	}
	for _, q := range []string{"", " ", "不存在的搜索结果"} {
		if response := query(q, 200); response != "[]" {
			t.Fatal(response)
		}
	}
	if !strings.Contains(query("综述", 200), "ai-inbox-1") {
		t.Fatal("missing pending proposal")
	}
	if msg := query(strings.Repeat("文", 86), 400); !strings.Contains(msg, "256 字节") {
		t.Fatal(msg)
	}
	data := query("布设 #实验", 200)
	var hits []map[string]any
	if err := json.Unmarshal([]byte(data), &hits); err != nil || len(hits) != 1 || hits[0]["docId"] != "sensor-grid" ||
		hits[0]["parentId"] != "wing-modes" || hits[0]["kind"] != "doc" {
		t.Fatal(data, err)
	}
	fields := []string{"docId", "title", "kind", "parentId", "tags", "authorship", "createdAt", "updatedAt", "snippet", "matchFields"}
	if len(hits[0]) != len(fields) {
		t.Fatal(data)
	}
	for _, name := range fields {
		if hits[0][name] == nil {
			t.Fatal(name, data)
		}
	}
	path := filepath.Join(s.data, "sample.json")
	if err := os.WriteFile(path, []byte("{}"), 0600); err != nil {
		t.Fatal(err)
	}
	if msg := query("核验", 500); !strings.Contains(msg, "损坏") || strings.Contains(msg, "memo-1") {
		t.Fatal(msg)
	}
	if got, err := os.ReadFile(path); err != nil || string(got) != "{}" {
		t.Fatal(string(got), err)
	}
}
