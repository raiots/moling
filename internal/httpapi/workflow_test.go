package httpapi

import (
	"bufio"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"reflect"
	"strings"
	"testing"
	"time"

	"moling/internal/store"
)

type workflow struct {
	*testing.T
	server
}

func (w workflow) send(method, path, token, etag string, body any, status int) []byte {
	w.Helper()
	b, err := json.Marshal(body)
	if err != nil {
		w.Fatal(err)
	}
	if body == nil {
		b = nil
	}
	req, err := http.NewRequestWithContext(w.Context(), method, w.url+path, strings.NewReader(string(b)))
	if err != nil {
		w.Fatal(err)
	}
	if token != "" {
		req.Header.Set("Authorization", "Bearer "+token)
	}
	if etag != "" {
		req.Header.Set("If-Match", etag)
	}
	res, err := http.DefaultClient.Do(req)
	if err != nil {
		w.Fatal(err)
	}
	defer res.Body.Close()
	data, err := io.ReadAll(res.Body)
	if err != nil || res.StatusCode != status {
		w.Fatalf("%s %s expected %d, got %d: %s (%v)", method, path, status, res.StatusCode, data, err)
	}
	return data
}
func decodeResponse[T any](t *testing.T, data []byte) T {
	t.Helper()
	var value T
	if err := json.Unmarshal(data, &value); err != nil {
		t.Fatal(err)
	}
	return value
}

type fields = map[string]any

func (w workflow) token(kind, scope string) string {
	return decodeResponse[struct{ Token string }](w.T, w.send("POST", "/api/tokens", "", "", fields{"name": "integration", "principalType": kind, "scope": scope}, 201)).Token
}
func (w workflow) doc(id string) store.Document {
	return decodeResponse[store.Document](w.T, w.send("GET", docs+"/"+id, "", "", nil, 200))
}

type listing struct {
	Revision string
	Blocks   []struct{ ID, Type, Digest, Text, Markdown string }
}

func (w workflow) list(id string) listing {
	return decodeResponse[listing](w.T, w.send("GET", docs+"/"+id+"/paragraphs", "", "", nil, 200))
}
func (w workflow) events() func(string) Event {
	ctx, cancel := context.WithTimeout(w.Context(), 10*time.Second)
	req, _ := http.NewRequestWithContext(ctx, "GET", w.url+"/api/events", nil)
	res, err := http.DefaultClient.Do(req)
	if err != nil {
		cancel()
		w.Fatal(err)
	}
	w.Cleanup(func() { cancel(); res.Body.Close() })
	in := bufio.NewScanner(res.Body)
	return func(kind string) Event {
		w.Helper()
		for in.Scan() {
			if data, ok := strings.CutPrefix(in.Text(), "data: "); ok {
				ev := decodeResponse[Event](w.T, []byte(data))
				if ev.Type == kind {
					return ev
				}
			}
		}
		w.Fatal("missing event", kind, in.Err())
		return Event{}
	}
}

func TestSubmitRunsWithoutChangingHumanVersion(t *testing.T) {
	w := workflow{t, start(t)}
	token := w.token("agent", "propose")
	before := w.doc("sample")
	blocks := w.list("sample").Blocks
	if blocks[0].Digest != before.Runs[0].Groups[0].Sources[0].Digest {
		t.Fatal(blocks)
	}
	groups := []fields{{"sourceId": "p1", "expectedDigest": blocks[0].Digest, "text": "replacement", "action": "replace"}, {"sourceId": "p2", "expectedDigest": blocks[1].Digest, "action": "delete", "reason": "redundant"}}
	req := fields{"groups": groups, "runId": "another"}
	path := sample + "/runs"
	w.send("POST", path, w.token("client", "read"), "", req, 403)
	event := w.events()
	event("connected")
	run := decodeResponse[store.Run](t, w.send("POST", path, token, "", req, 201))
	e := event("run.created")
	if e.Actor != run.Actor || !strings.HasPrefix(e.Actor, "agent:") || e.Revision != before.Revision || e.DocID != "sample" || e.CatalogVersion == "" || e.At.IsZero() {
		t.Fatal(e)
	}
	after := w.doc("sample")
	if !reflect.DeepEqual(after.Human, before.Human) || after.Revision != before.Revision || len(after.Runs) != 2 || len(run.Groups[1].Outputs) != 0 || run.Groups[1].Sources[0].SnapshotText != blocks[1].Text {
		t.Fatal(after)
	}
	w.send("POST", path, token, "", req, 400)
	delete(req, "runId")
	groups[1]["text"] = "unexpected"
	w.send("POST", path, token, "", req, 400)
	delete(groups[1], "text")
	groups[1]["expectedDigest"] = blocks[0].Digest
	res := decodeResponse[fields](t, w.send("POST", path, token, "", req, 412))
	if res["digest"] != blocks[1].Digest || res["revision"] != before.Revision {
		t.Fatal(res)
	}
	w.request(t, "PUT", human, v1, payload, 200)
	if len(w.doc("sample").Runs) != 2 {
		t.Fatal("save lost runs")
	}
}

func TestAgentMemoAndBlockPermissions(t *testing.T) {
	w := workflow{t, start(t)}
	agent := w.token("agent", "propose")
	w.send("POST", docs, agent, "", fields{"kind": "doc"}, 403)
	memo := decodeResponse[store.Document](t, w.send("POST", docs, agent, "", fields{"kind": "memo", "markdown": "AI memo"}, 201))
	if memo.Authorship != "ai" || memo.ReviewStatus != "none" || !strings.HasPrefix(memo.CreatedBy, "agent:") || w.doc(memo.DocID).HumanMarkdown != "AI memo" {
		t.Fatal(memo)
	}
	for _, md := range []string{"[unsafe](javascript:alert(1))", "<script>attack</script>", "#### unsupported"} {
		w.send("POST", "/api/proposals", agent, "", fields{"title": "Draft", "markdown": md}, 400)
	}
	proposal := decodeResponse[store.Document](t, w.send("POST", "/api/proposals", agent, "", fields{"title": "Draft", "markdown": "**a**\n\nb", "proposedParentId": "sample"}, 201))
	if proposal.Authorship != "ai" || proposal.ReviewStatus != "pending" || proposal.ParentID != nil {
		t.Fatal(proposal)
	}
	patch := fields{"operations": []fields{{"op": "insert_before", "markdown": "start"}}}
	path := docs + "/" + proposal.DocID
	w.send("PATCH", path+"/blocks", agent, v1, patch, 403)
	w.send("POST", path+"/runs", agent, "", fields{"groups": []fields{{"action": "insert", "text": "next"}}}, 201)
	if got := w.doc(proposal.DocID); len(got.Runs) != 2 || len(got.Blocks()) != 0 || !reflect.DeepEqual(proposal.Runs[0], got.Runs[0]) {
		t.Fatal(got)
	}
	w.send("POST", path+"/approve", "", v1, nil, 200)
	for _, id := range []string{"sample", proposal.DocID, memo.DocID} {
		r := w.send("PATCH", docs+"/"+id+"/blocks", agent, v1, patch, 403)
		if !strings.Contains(string(r), "/runs") {
			t.Fatal(string(r))
		}
	}
	w.send("PATCH", docs+"/"+memo.DocID+"/blocks", w.token("client", "write"), v1, patch, 200)
	if w.doc(memo.DocID).Authorship != "mixed" {
		t.Fatal("missing mixed attribution")
	}
	w.send("PATCH", docs+"/"+memo.DocID+"/blocks", w.token("agent", "write"), v2, patch, 403)
}

func TestOrderedBlockPatchAndDigestConflicts(t *testing.T) {
	w := workflow{t, start(t)}
	before := w.list("sample")
	blocks := before.Blocks
	path := sample + "/blocks"
	ops := []fields{{"op": "replace_block", "blockId": "p3", "expectedDigest": blocks[2].Digest, "markdown": "New **text**"}, {"op": "insert_after", "blockId": "p1", "markdown": "new\n\n## heading"}, {"op": "delete_block", "blockId": "p2", "expectedDigest": blocks[1].Digest}}
	req := fields{"operations": ops}
	w.send("PATCH", path+"?dryRun=1", "", v1, req, 200)
	ops[2]["expectedDigest"] = blocks[0].Digest
	w.send("PATCH", path, "", v1, req, 412)
	if !reflect.DeepEqual(w.list("sample"), before) {
		t.Fatal("partial patch")
	}
	ops[2]["expectedDigest"] = blocks[1].Digest
	w.send("PATCH", path, "", v1, req, 200)
	w.send("PATCH", path, "", v1, req, 412)
	got := w.list("sample").Blocks
	if len(got) != 4 || got[0] != blocks[0] || got[1].ID == "" || got[1].ID == "p2" || got[2].Type != "heading" || got[3].ID != "p3" || got[3].Digest == blocks[2].Digest || got[3].Markdown != "New **text**" {
		t.Fatal(got)
	}
}

const changes = "/api/changesets"

func TestChangeSetLifecycleAndDrift(t *testing.T) {
	for _, drift := range []bool{false, true} {
		t.Run(fmt.Sprintf("drift=%t", drift), func(t *testing.T) {
			w := workflow{t, start(t)}
			agent := w.token("agent", "propose")
			event := w.events()
			before := w.doc("draft")
			req := fields{"title": "Consolidate", "reason": "group pages", "operations": []fields{{"op": "create_doc", "tempId": "root", "title": "New parent", "markdown": "Content"}, {"op": "move", "docId": "draft", "parentTempId": "root"}, {"op": "archive", "docId": "wing-modes"}}}
			w.send("POST", changes+"?dryRun=1", agent, "", req, 200)
			if string(w.send("GET", changes, "", "", nil, 200)) != "[]\n" {
				t.Fatal("persisted preview")
			}
			cr := decodeResponse[fields](t, w.send("POST", changes, agent, "", req, 201))
			event("changeset.created")
			path := changes + "/" + cr["id"].(string)
			if !reflect.DeepEqual(before, w.doc("draft")) || w.doc("wing-modes").ReviewStatus != "none" {
				t.Fatal("pending changed tree")
			}
			w.send("POST", path+"/approve", agent, "", nil, 403)
			w.send("POST", path+"/approve", "", v1, nil, 412)
			_, h := w.request(t, "GET", docs, "", "", 200)
			w.send("POST", path+"/approve", "", h.Get("ETag"), nil, 200)
			event("changeset.approved")
			moved := w.doc("draft")
			if moved.ParentID == nil || moved.Authorship != "human" || moved.CreatedBy != before.CreatedBy || w.doc(*moved.ParentID).Authorship != "ai" {
				t.Fatal(moved)
			}
			for _, id := range []string{"wing-modes", "sensor-grid"} {
				if d := w.doc(id); d.Authorship != "human" || d.ReviewStatus != "archived" {
					t.Fatal(d)
				}
			}
			w.send("POST", path+"/revert", agent, "", nil, 403)
			if drift {
				w.request(t, "PUT", docs+"/draft/human", moved.ETag(), payload, 200)
				response := w.send("POST", path+"/revert", "", "", nil, 412)
				if !strings.Contains(string(response), "draft") || w.doc("wing-modes").ReviewStatus != "archived" {
					t.Fatal("destructive rollback")
				}
				return
			}
			w.send("POST", path+"/revert", "", "", nil, 200)
			event("changeset.reverted")
			if d := w.doc("draft"); !reflect.DeepEqual(before.Metadata, d.Metadata) || d.Revision == moved.Revision || w.doc(*moved.ParentID).ReviewStatus != "archived" || *w.doc("sensor-grid").ParentID != "wing-modes" {
				t.Fatal(d)
			}
			w.send("POST", path+"/revert", "", "", nil, 400)
		})
	}
}

func TestChangeSetValidationAndDismissal(t *testing.T) {
	w := workflow{t, start(t)}
	actor := w.token("client", "propose")
	for _, ops := range [][]fields{
		{{"op": "move", "docId": "memo-1"}},
		{{"op": "move", "docId": "sample", "parentId": "sensor-grid"}},
		{{"op": "move", "docId": "sample", "parentId": "draft"}},
		{{"op": "move", "docId": "draft"}, {"op": "archive", "docId": "draft"}},
		{{"op": "archive", "docId": "wing-modes"}, {"op": "move", "docId": "sensor-grid"}},
		{{"op": "create_doc", "title": "x", "parentTempId": "none"}},
	} {
		w.send("POST", changes, actor, "", fields{"title": "test", "operations": ops}, 400)
	}
	cr := decodeResponse[fields](t, w.send("POST", changes, actor, "", fields{"title": "test", "operations": []fields{{"op": "archive", "docId": "draft"}}}, 201))
	path := changes + "/" + cr["id"].(string)
	w.send("POST", path+"/dismiss", w.token("client", "write"), "", nil, 403)
	w.send("POST", path+"/dismiss", actor, "", nil, 200)
	w.send("POST", path+"/approve", "", "", nil, 400)
	if !strings.Contains(string(w.send("GET", changes+"?status=history", "", "", nil, 200)), "dismissed") {
		t.Fatal("missing dismissal")
	}
}

func TestSubmissionScopeAndStrictFields(t *testing.T) {
	w := workflow{t, start(t)}
	block := w.list("sample").Blocks[0]
	group := fields{"sourceId": block.ID, "expectedDigest": block.Digest, "action": "delete"}
	path := sample + "/runs"
	req := fields{"groups": []fields{group}}
	for _, principal := range []string{"agent", "client"} {
		reader := w.token(principal, "read")
		w.send("GET", sample+"/paragraphs", reader, "", nil, 200)
		w.send("GET", changes, reader, "", nil, 200)
		for _, endpoint := range []string{changes, path, "/api/proposals"} {
			w.send("POST", endpoint, reader, "", req, 403)
		}
		for _, scope := range []string{"propose", "write"} {
			token := w.token(principal, scope)
			w.send("POST", path, token, "", req, 201)
			w.send("POST", changes, token, "", fields{"title": "Test", "operations": []fields{{"op": "archive", "docId": "draft"}}}, 201)
			w.send("POST", "/api/proposals", token, "", fields{"title": "Test"}, 201)
			if principal == "agent" {
				w.send("PATCH", sample+"/blocks", token, "", nil, 403)
				w.send("PATCH", sample+"/blocks", token, v1, fields{"markdown": "overwrite"}, 403)
			}
		}
	}
	for _, bad := range []fields{
		{"actor": "fake", "groups": []fields{group}}, {"groups": []fields{group, group}},
		{"groups": []fields{{"sourceId": block.ID, "expectedDigest": block.Digest, "action": "delete", "reason": strings.Repeat("a", 4097)}}},
		{"groups": []fields{{"sourceId": block.ID, "expectedDigest": block.Digest, "action": "replace"}}},
	} {
		w.send("POST", path, "", "", bad, 400)
	}
	w.send("PATCH", sample+"/blocks", "", v1, fields{"markdown": "overwrite"}, 400)
	if d := w.doc("sample"); len(d.Runs) != 5 || d.Revision != "rev-1" {
		t.Fatal(d)
	}
}

func TestRequestRequiresExactFieldNames(t *testing.T) {
	w := workflow{t, start(t)}
	before := w.doc("sample")
	w.send("POST", docs, "", "", fields{"kind": "doc", "Title": "Draft"}, 400)
	w.send("POST", "/api/proposals", "", "", fields{"title": "Draft", "HumanDoc": before.HumanDoc}, 400)
	w.send("PUT", human, "", before.ETag(), json.RawMessage(strings.Replace(payload, `"humanDoc"`, `"HumanDoc"`, 1)), 400)
	if w.doc("sample").Revision != before.Revision {
		t.Fatal("invalid request changed the document")
	}
}

func TestNonParagraphLocatorsRemainBoundDuringPatch(t *testing.T) {
	w := workflow{t, start(t)}
	d := decodeResponse[store.Document](t, w.send("POST", docs, "", "", fields{"kind": "doc", "markdown": "# Heading\n\nFirst\n\n$$a+b$$"}, 201))
	blocks := w.list(d.DocID).Blocks
	if blocks[0].ID == "" || blocks[2].ID == blocks[0].ID {
		t.Fatal(blocks)
	}
	req := fields{"operations": []fields{
		{"op": "insert_before", "markdown": "Prefix"},
		{"op": "replace_block", "blockId": blocks[0].ID, "expectedDigest": blocks[0].Digest, "markdown": "## Updated"},
		{"op": "delete_block", "blockId": blocks[2].ID, "expectedDigest": blocks[2].Digest},
	}}
	w.send("PATCH", docs+"/"+d.DocID+"/blocks", "", v1, req, 200)
	updated := w.list(d.DocID).Blocks
	if len(updated) != 3 || updated[1].Markdown != "## Updated" || updated[2] != blocks[1] {
		t.Fatal(updated)
	}
}

func TestRejectOversizedDerivedHumanUpdates(t *testing.T) {
	w := workflow{t, start(t)}
	before := string(w.send("GET", docs, "", "", nil, 200))
	md := strings.Repeat("x", 1100000)
	w.send("POST", docs, "", "", fields{"kind": "doc", "markdown": md}, 413)
	w.send("POST", "/api/proposals", "", "", fields{"title": "Large", "markdown": md}, 413)
	w.send("POST", "/api/changesets", "", "", fields{"title": "Add", "operations": []fields{
		{"op": "create_doc", "title": "Large", "markdown": md},
	}}, 413)
	w.send("PATCH", sample+"/blocks", "", v1, fields{"operations": []fields{{"op": "insert_after", "markdown": md}}}, 413)
	if string(w.send("GET", docs, "", "", nil, 200)) != before || len(decodeResponse[[]store.ChangeSet](t, w.send("GET", "/api/changesets", "", "", nil, 200))) != 0 {
		t.Fatal("oversized manuscript persisted")
	}
}

func TestRevertMovedSubtreeRejectsDescendantEdit(t *testing.T) {
	w := workflow{t, start(t)}
	path := "/api/changesets"
	req := fields{"title": "Move", "operations": []fields{{"op": "move", "docId": "wing-modes"}}}
	c := decodeResponse[store.ChangeSet](t, w.send("POST", path, "", "", req, 201))
	path += "/" + c.ID
	child := w.doc("sensor-grid")
	approved := decodeResponse[store.ChangeSet](t, w.send("POST", path+"/approve", "", "", nil, 200))
	if w.doc("sensor-grid").Revision != child.Revision {
		t.Fatal("subtree move revised an unchanged descendant")
	}
	w.send("PUT", docs+"/sensor-grid/human", "", child.ETag(), json.RawMessage(payload), 200)
	conflict := decodeResponse[fields](t, w.send("POST", path+"/revert", "", "", nil, 412))
	if conflict["docId"] != child.DocID || w.doc("wing-modes").ParentID != nil || approved.AfterSnapshots[child.DocID].Revision != child.Revision {
		t.Fatal("missing descendant snapshot or conflict", conflict)
	}
}

func TestRevertMovedSubtreeRejectsNewChild(t *testing.T) {
	w := workflow{t, start(t)}
	req := fields{"title": "Move", "operations": []fields{{"op": "move", "docId": "wing-modes"}}}
	c := decodeResponse[store.ChangeSet](t, w.send("POST", changes, "", "", req, 201))
	path := changes + "/" + c.ID
	w.send("POST", path+"/approve", "", "", nil, 200)
	child := decodeResponse[store.Document](t, w.send("POST", docs, "", "", fields{"kind": "doc", "parentId": "wing-modes"}, 201))
	conflict := decodeResponse[fields](t, w.send("POST", path+"/revert", "", "", nil, 412))
	if conflict["docId"] != child.DocID || w.doc("wing-modes").ParentID != nil {
		t.Fatal("expected a conflict identifying the new child", conflict)
	}
}
