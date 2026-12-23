package httpapi

import (
	"encoding/json"
	"net/http"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"sync"
	"testing"

	"moling/internal/store"
)

const docs = "/api/docs"
const inbox = docs + "/ai-inbox-1"

func TestCreateAndMetadata(t *testing.T) {
	s := start(t)
	body, h := s.request(t, "POST", docs, "", `{"kind":"memo","tags":[" 试验 ","试验"],`+payload[1:], 201)
	var m store.Document
	if json.Unmarshal([]byte(body), &m) != nil || !strings.HasPrefix(m.DocID, "memo-") || m.ETag() != h.Get("ETag") ||
		m.ParentID != nil || m.SortOrder != 0 || !slices.Equal(m.Tags, []string{"试验"}) {
		t.Fatal(body)
	}
	for _, field := range []string{`"kind":"doc"`, `"parentId":null`, `"reviewStatus":"approved"`, `"sortOrder":1`, `"createdBy":"owner"`, `"runs":[]`, `"citations":["missing"]`, `"tags":null`} {
		s.request(t, "PUT", docs+"/"+m.DocID+"/human", v1, "{"+field+","+payload[1:], 400)
	}
	s.request(t, "PUT", human, v1, `{"citations":["sample"],`+payload[1:], 400)
	for _, field := range []string{`"kind":"doc","parentId":"memo-1"`, `"kind":"doc","parentId":"ai-inbox-1"`,
		`"kind":"doc","parentId":"sensor-grid"`, `"kind":"memo","parentId":"draft"`, `"kind":"doc","authorship":"ai"`,
		`"kind":"doc","citations":["absent"]`, `"kind":"doc","humanMarkdown":"伪造"`, `"kind":"other"`} {
		s.request(t, "POST", docs, "", "{"+field+"}", 400)
	}
	body, _ = s.request(t, "POST", docs, "", `{"kind":"doc","title":"笔记","parentId":"sample","citations":["`+m.DocID+`"]}`, 201)
	var doc store.Document
	if json.Unmarshal([]byte(body), &doc) != nil || doc.HumanMarkdown != "# 笔记" || !slices.Equal(doc.Citations, []string{m.DocID}) {
		t.Fatal(body)
	}
	body, _ = s.request(t, "PUT", docs+"/"+doc.DocID+"/human", v1, `{"tags":["a"],"citations":[],`+payload[1:], 200)
	if json.Unmarshal([]byte(body), &doc) != nil || len(doc.Citations) != 0 || !slices.Equal(doc.Tags, []string{"a"}) {
		t.Fatal(body)
	}
}

func TestMoveConditionsAndConcurrentTree(t *testing.T) {
	s := start(t)
	_, h := s.request(t, "GET", docs, "", "", 200)
	tag := h.Get("ETag")
	if tag == "" || h.Get("Cache-Control") != "no-store" {
		t.Fatal(h)
	}
	move := docs + "/sensor-grid/move"
	const data = `{"parentId":null,"index":0}`
	s.request(t, "POST", move, "", data, 428)
	s.request(t, "POST", move, v1, data, 412)
	s.request(t, "POST", move, v2, data, 412)
	s.request(t, "POST", docs+"/absent/move", tag, data, 404)
	for _, id := range []string{"memo-1", "ai-inbox-1"} {
		s.request(t, "POST", docs+"/"+id+"/move", tag, data, 400)
		s.request(t, "POST", move, tag, `{"parentId":"`+id+`","index":0}`, 400)
	}
	for _, bad := range []string{`{}`, `{"parentId":null,"index":-1}`, `{"parentId":"missing","index":0}`, `{"parentId":"sensor-grid","index":0}`} {
		s.request(t, "POST", move, tag, bad, 400)
	}
	var wg sync.WaitGroup
	results := make(chan int, 2)
	for _, id := range []string{"wing-modes", "sensor-grid"} {
		wg.Go(func() {
			req, err := http.NewRequest("POST", s.url+docs+"/"+id+"/move", strings.NewReader(`{"parentId":"draft","index":0}`))
			if err != nil {
				t.Error(err)
				return
			}
			req.Header.Set("If-Match", tag)
			client := http.Client{}
			resp, err := client.Do(req)
			if err != nil {
				t.Error(err)
				return
			}
			defer resp.Body.Close()
			results <- resp.StatusCode
		})
	}
	wg.Wait()
	close(results)
	var codes []int
	for code := range results {
		codes = append(codes, code)
	}
	slices.Sort(codes)
	if !slices.Equal(codes, []int{200, 412}) {
		t.Fatal(codes)
	}
	body, h := s.request(t, "GET", docs, "", "", 200)
	var list []store.Summary
	if h.Get("ETag") == tag || json.Unmarshal([]byte(body), &list) != nil {
		t.Fatal(body)
	}
	parents := map[string]string{}
	for _, d := range list {
		if d.Kind != "doc" || d.ReviewStatus != "none" {
			continue
		}
		if d.ParentID != nil {
			parents[d.DocID] = *d.ParentID
		}
		want := 0
		if d.DocID == "sample" {
			want = 1
		}
		if d.SortOrder != want {
			t.Fatal(d)
		}
	}
	wing, grid := parents["wing-modes"], parents["sensor-grid"]
	if len(parents) != 2 || !(wing == "draft" && grid == "wing-modes" || wing == "sample" && grid == "draft") {
		t.Fatal(parents)
	}
}

func rejectProposalEdit(t *testing.T, s server, version string) {
	t.Helper()
	path := filepath.Join(s.data, "ai-inbox-1.json")
	before, err := os.ReadFile(path)
	if err != nil {
		t.Fatal(err)
	}
	s.request(t, "PUT", inbox+"/human", version, payload, 400)
	after, err := os.ReadFile(path)
	var d store.Document
	if err != nil || !slices.Equal(before, after) || json.Unmarshal(after, &d) != nil || d.Authorship != "ai" {
		t.Fatal(string(after), err)
	}
}

func TestInbox(t *testing.T) {
	for _, action := range []string{"approve", "archive"} {
		s := start(t)
		_, h := s.request(t, "GET", docs, "", "", 200)
		before := h.Get("ETag")
		rejectProposalEdit(t, s, v1)
		path := inbox + "/" + action
		s.request(t, "POST", path, "", "{}", 428)
		s.request(t, "POST", path, v2, "{}", 412)
		if action == "approve" {
			s.request(t, "POST", sample+"/"+action, v1, "{}", 400)
		}
		s.request(t, "POST", inbox+"/approve", v1, `{"parentId":"sensor-grid"}`, 400)
		body, h := s.request(t, "POST", path, v1, "{}", 200)
		var d store.Document
		if json.Unmarshal([]byte(body), &d) != nil || h.Get("ETag") != v2 || d.Authorship != "ai" || d.CreatedBy != "agent:research" {
			t.Fatal(body)
		}
		s.request(t, "POST", path, v2, "{}", 400)
		log, err := os.ReadFile(filepath.Join(s.data, "approvals.jsonl"))
		var event map[string]any
		if err != nil || json.Unmarshal(log, &event) != nil || event["action"] != action || event["revision"] != "rev-2" || event["actor"] != "human:owner" || event["docId"] != d.DocID || event["at"] == nil {
			t.Fatal(string(log), err)
		}
		list, h := s.request(t, "GET", docs, "", "", 200)
		if action == "archive" {
			if d.ReviewStatus != "archived" || d.ParentID != nil || strings.Contains(list, d.DocID) || before != h.Get("ETag") {
				t.Fatal(list)
			}
			rejectProposalEdit(t, s, v2)
			s.request(t, "POST", inbox+"/move", h.Get("ETag"), `{"parentId":null,"index":0}`, 400)
			continue
		}
		if d.ReviewStatus != "approved" || *d.ParentID != "sample" || d.SortOrder != 1 || event["parentId"] != "sample" || before == h.Get("ETag") {
			t.Fatal(body)
		}
		body, _ = s.request(t, "PUT", inbox+"/human", v2, payload, 200)
		if json.Unmarshal([]byte(body), &d) != nil || d.Authorship != "mixed" || d.CreatedBy != "agent:research" {
			t.Fatal(body)
		}
	}
}

func TestInboxExplicitRootAndLogFailure(t *testing.T) {
	s := start(t)
	path := filepath.Join(s.data, "approvals.jsonl")
	if err := os.Symlink(filepath.Join(s.data, "sample.json"), path); err != nil {
		t.Fatal(err)
	}
	s.request(t, "POST", inbox+"/approve", v1, "{}", 500)
	if err := os.Remove(path); err != nil {
		t.Fatal(err)
	}
	body, _ := s.request(t, "POST", inbox+"/approve", v1, `{"parentId":null}`, 200)
	if !strings.Contains(body, `"parentId":null`) {
		t.Fatal(body)
	}
}
