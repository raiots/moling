package httpapi

import (
	"encoding/json"
	"io"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"reflect"
	"strings"
	"testing"

	"moling/internal/auth"
	"moling/internal/store"
)

type server struct {
	url, data string
}

func start(t *testing.T) server {
	t.Helper()
	dir, dist := t.TempDir(), t.TempDir()
	if err := os.Mkdir(filepath.Join(dist, "assets"), 0700); err != nil {
		t.Fatal(err)
	}
	for name, body := range map[string]string{"index.html": "<main>随笔</main>", "assets/app-hash.js": "app()"} {
		if err := os.WriteFile(filepath.Join(dist, name), []byte(body), 0600); err != nil {
			t.Fatal(err)
		}
	}
	s, err := store.New(dir, "../../fixtures")
	if err != nil {
		t.Fatal(err)
	}
	tokens, err := auth.Open(dir)
	if err != nil {
		t.Fatal(err)
	}
	ts := httptest.NewServer(New(s, dist, tokens, auth.Password{}))
	t.Cleanup(ts.Close)
	return server{ts.URL, dir}
}

func (s server) request(t *testing.T, method, path, tag, body string, status int) (string, http.Header) {
	t.Helper()
	req, err := http.NewRequest(method, s.url+path, strings.NewReader(body))
	if err != nil {
		t.Fatal(err)
	}
	if tag != "" {
		req.Header.Set("If-Match", tag)
	}
	resp, err := http.DefaultClient.Do(req)
	if err != nil {
		t.Fatal(err)
	}
	defer resp.Body.Close()
	data, err := io.ReadAll(resp.Body)
	if err != nil || resp.StatusCode != status {
		t.Fatalf("%s %s: %d %s %v", method, path, resp.StatusCode, data, err)
	}
	return string(data), resp.Header
}

const (
	sample  = "/api/docs/sample"
	human   = sample + "/human"
	payload = `{"schemaVersion":1,"title":"新题目","humanDoc":{"type":"doc","content":[]},"humanMarkdown":"# 新题目"}`
	v1      = `"rev-1"`
	v2      = `"rev-2"`
)

func TestSnapshot(t *testing.T) {
	s := start(t)
	data, _ := s.request(t, "GET", "/healthz", "", "", 200)
	if strings.TrimSpace(data) != `{"authRequired":false,"buildVersion":"dev","mode":"demo-local","seedDemo":true,"status":"ok"}` {
		t.Fatal(data)
	}
	data, _ = s.request(t, "GET", "/api/docs", "", "", 200)
	var list []store.Summary
	if err := json.Unmarshal([]byte(data), &list); err != nil || len(list) != 7 || list[0].DocID != "draft" || list[0].HasPolish ||
		list[1].DocID != "sample" || !list[1].HasPolish || list[1].UpdatedAt.IsZero() {
		t.Fatal(data, err)
	}
	data, h := s.request(t, "GET", sample, "", "", 200)
	var before, after store.Document
	if err := json.Unmarshal([]byte(data), &before); err != nil || h.Get("ETag") != v1 || h.Get("Cache-Control") != "no-store" {
		t.Fatal(h, err)
	}
	data, h = s.request(t, "PUT", human, v1, payload, 200)
	if err := json.Unmarshal([]byte(data), &after); err != nil || h.Get("ETag") != v2 || after.DocID != "sample" ||
		after.Title != "新题目" || !reflect.DeepEqual(before.Runs, after.Runs) {
		t.Fatal(data, h, err)
	}
	conflict, h := s.request(t, "PUT", human, v1, payload, 412)
	if !strings.Contains(conflict, `"revision":"rev-2"`) || h.Get("ETag") != v2 {
		t.Fatal(conflict, h)
	}
	current, _ := s.request(t, "GET", sample, "", "", 200)
	if current != data {
		t.Fatal("conflicting write changed snapshot")
	}
	_, h = s.request(t, "PUT", human, v2, payload, 200)
	if h.Get("ETag") != `"rev-3"` {
		t.Fatal(h)
	}
}

func TestInvalidRequests(t *testing.T) {
	s := start(t)
	s.request(t, "PUT", human, "", payload, 428)
	s.request(t, "PUT", human, v1, payload+strings.Repeat(" ", 2<<20), 413)
	for _, bad := range []string{"", payload + "{}", payload[1:], "null",
		strings.Replace(payload, "# 新题目", "", 1), strings.Replace(payload, "# 新题目", "篡改", 1),
		strings.Replace(payload, "1", "2", 1), strings.Replace(payload, `"doc"`, `"p"`, 1),
		strings.Replace(payload, "[]", "null", 1), strings.Replace(payload, "[]", `[{"type":"text"}]`, 1),
		strings.Replace(payload, `"新题目"`, "null", 1), strings.Replace(payload, `"humanMarkdown":"# 新题目"`, `"docId":"draft"`, 1),
		`{"runs":[],` + payload[1:], `{"docId":"draft",` + payload[1:], `{"revision":"rev-3",` + payload[1:]} {
		s.request(t, "PUT", human, v1, bad, 400)
	}
	for _, id := range []string{"..", "%2e%2e", "..%2fdraft", "..%5cdraft", "%2fetc"} {
		status := 400
		if strings.HasPrefix(id, "%2f") {
			status = 404
		}
		s.request(t, "GET", "/api/docs/"+id, "", "", status)
		s.request(t, "PUT", "/api/docs/"+id+"/human", v1, payload, status)
	}
	s.request(t, "GET", "/api/docs/unknown", "", "", 404)
	_, h := s.request(t, "GET", sample, "", "", 200)
	if h.Get("ETag") != v1 {
		t.Fatal(h)
	}
}

func TestCorruptData(t *testing.T) {
	s := start(t)
	path := filepath.Join(s.data, "sample.json")
	if err := os.WriteFile(path, []byte("{}"), 0600); err != nil {
		t.Fatal(err)
	}
	s.request(t, "GET", "/api/docs", "", "", 500)
	s.request(t, "GET", sample, "", "", 500)
	msg, _ := s.request(t, "PUT", human, v1, payload, 500)
	data, err := os.ReadFile(path)
	if err != nil || string(data) != "{}" || !strings.Contains(msg, "损坏") {
		t.Fatal(msg, err)
	}
}

func TestStatic(t *testing.T) {
	s := start(t)
	for _, path := range []string{"/", "/index.html", "/draft/notes"} {
		text, h := s.request(t, "GET", path, "", "", 200)
		if text != "<main>随笔</main>" || h.Get("Cache-Control") != "no-cache" {
			t.Fatal(text, h)
		}
	}
	text, h := s.request(t, "GET", "/assets/app-hash.js", "", "", 200)
	if text != "app()" || !strings.Contains(h.Get("Cache-Control"), "immutable") {
		t.Fatal(text, h)
	}
	for _, path := range []string{"/assets/missing.js", "/api/missing", "/api"} {
		s.request(t, "GET", path, "", "", 404)
	}
}
