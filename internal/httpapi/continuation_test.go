package httpapi

import (
	"bytes"
	"os"
	"path/filepath"
	"reflect"
	"strings"
	"testing"

	"moling/internal/store"
)

func TestContinuationContracts(t *testing.T) {
	w := workflow{t, start(t)}
	agent := w.token("agent", "propose")
	event := w.events()
	blank := w.doc("draft")
	post := func(id string, status int, groups ...fields) []byte {
		return w.send("POST", docs+"/"+id+"/runs", agent, "", fields{"groups": groups}, status)
	}
	run := decodeResponse[store.Run](t, post("draft", 201, fields{"action": "insert", "texts": []string{"first", "second"}}))
	if e := event("run.created"); e.DocID != "draft" || e.Revision != blank.Revision {
		t.Fatal(e)
	}
	g := run.Groups[0]
	if len(g.Sources) != 0 || len(g.Outputs) != 2 || g.Outputs[1].Text != "second" || g.Outputs[0].ID == g.Outputs[1].ID {
		t.Fatal(run)
	}
	got := w.doc("draft")
	if !reflect.DeepEqual(blank.Human, got.Human) || blank.Revision != got.Revision || blank.UpdatedAt != got.UpdatedAt {
		t.Fatal(got)
	}
	block := w.list("sample").Blocks[0]
	anchored := decodeResponse[store.Run](t, post("sample", 201,
		fields{"action": "insert", "position": "before", "anchorId": block.ID, "text": "before"},
		fields{"action": "insert", "position": "after", "anchorId": block.ID, "expectedDigest": block.Digest, "text": "after"},
		fields{"sourceId": block.ID, "expectedDigest": block.Digest, "text": "updated"}))
	for _, group := range anchored.Groups {
		if len(group.Sources) != 1 || group.Sources[0].Digest != block.Digest || group.Sources[0].SnapshotText != block.Text {
			t.Fatal(group)
		}
	}
	for _, bad := range []fields{
		{"action": "insert"}, {"action": "insert", "texts": []string{"ok", " "}}, {"action": "insert", "text": "ok", "texts": []string{"other"}},
		{"action": "insert", "anchorId": "p1", "text": "bad"}, {"action": "insert", "position": "before", "text": "bad"},
		{"action": "insert", "position": "inside", "text": "bad"}, {"action": "insert", "expectedDigest": block.Digest, "text": "bad"},
		{"action": "delete", "sourceId": block.ID, "expectedDigest": block.Digest, "position": "after"},
	} {
		post("sample", 400, bad)
	}
	for _, id := range []string{"missing", block.ID} {
		post("sample", 412, fields{"action": "insert", "position": "after", "anchorId": id, "expectedDigest": "wrong", "text": "bad"})
	}
	if len(w.doc("sample").Runs) != 2 {
		t.Fatal("failed requests wrote a partial batch")
	}
}

func TestIsolatedProposalAndChangeSet(t *testing.T) {
	w := workflow{t, start(t)}
	token := w.token("agent", "write")
	check := func(d store.Document, first string) {
		t.Helper()
		if d.Authorship != "ai" || d.Title != "" || d.HumanMarkdown != "" || d.AITitle != "Notes" || len(w.list(d.DocID).Blocks) != 0 || len(d.Runs) != 1 {
			t.Fatal(d)
		}
		stored := decodeResponse[fields](t, snapshotBytes(t, w, d.DocID))
		if stored["title"] != "" || stored["humanMarkdown"] != "" || stored["aiTitle"] != "Notes" {
			t.Fatal(stored)
		}
		r := d.Runs[0]
		if r.Actor != d.CreatedBy || r.RunID != "ai-draft-1" || r.Label != "AI 初稿" || r.Groups[0].Action != "insert" || r.Groups[0].Outputs[0].Text != first {
			t.Fatal(r)
		}
		hits := decodeResponse[[]store.SearchHit](t, w.send("GET", "/api/search?q=Notes+"+first, "", "", nil, 200))
		if len(hits) != 1 || hits[0].DocID != d.DocID || hits[0].Title != "Notes" || !strings.Contains(hits[0].Snippet, first) {
			t.Fatal(hits)
		}
		for _, item := range decodeResponse[[]store.Summary](t, w.send("GET", docs, "", "", nil, 200)) {
			if item.DocID == d.DocID && item.Title == "Notes" && strings.Contains(item.Excerpt, first) {
				return
			}
		}
		t.Fatal("missing AI excerpt")
	}
	d := decodeResponse[store.Document](t, w.send("POST", "/api/proposals", token, "", fields{"title": "Notes", "markdown": "proposalBody\n\nnext"}, 201))
	check(d, "proposalBody")
	check(w.doc(d.DocID), "proposalBody")
	check(decodeResponse[store.Document](t, w.send("POST", docs+"/"+d.DocID+"/approve", "", v1, nil, 200)), "proposalBody")
	cr := decodeResponse[store.ChangeSet](t, w.send("POST", changes, token, "", fields{"title": "Create", "operations": []fields{{"op": "create_doc", "title": "Notes", "humanDoc": fields{"type": "doc", "content": []fields{{"type": "paragraph", "attrs": fields{"id": "first"}, "content": []fields{{"type": "text", "text": "changeBody"}}}}}}}}, 201))
	w.send("POST", changes+"/"+cr.ID+"/approve", "", "", nil, 200)
	check(w.doc(cr.CreatedIDs[0]), "changeBody")
}

func TestTitleOnlyProposalAndEchoedTitle(t *testing.T) {
	w := workflow{t, start(t)}
	d := decodeResponse[store.Document](t, w.send("POST", "/api/proposals", "", "", fields{"title": "Machine title"}, 201))
	path := docs + "/" + d.DocID
	got := decodeResponse[fields](t, w.send("GET", path, "", "", nil, 200))
	if got["title"] != "" || got["humanMarkdown"] != "" || got["aiTitle"] != "Machine title" || len(d.Runs) != 0 {
		t.Fatal(got)
	}
	w.send("POST", path+"/approve", "", d.ETag(), nil, 200)
	edit := fields{"schemaVersion": 1, "title": "Machine title", "humanMarkdown": "# Machine title\n\nOwner",
		"humanDoc": fields{"type": "doc", "content": []fields{{"type": "paragraph", "attrs": fields{"id": "p1"}, "content": []fields{{"type": "text", "text": "Owner"}}}}}}
	w.send("PUT", path+"/human", "", v2, edit, 200)
	saved := w.doc(d.DocID)
	if saved.Title != "" || saved.HumanMarkdown != "Owner" || saved.AITitle != "Machine title" || saved.Authorship != "mixed" {
		t.Fatal(saved)
	}
	merged := decodeResponse[fields](t, w.send("GET", path+"/merged", "", "", nil, 200))
	if merged["mergedMarkdown"] != "# Machine title\n\nOwner" {
		t.Fatal(merged)
	}
}

func TestChangeHistoryIsolatesLegacyTitleAndBody(t *testing.T) {
	w := workflow{t, start(t)}
	const id = "ai-inbox-1"
	proposal := decodeResponse[store.Document](t, w.send("POST", inbox+"/approve", "", v1, nil, 200))
	cr := decodeResponse[store.ChangeSet](t, w.send("POST", changes, "", "", fields{
		"title": "Move proposal", "operations": []fields{{"op": "move", "docId": id, "parentId": "draft"}},
	}, 201))
	path := changes + "/" + cr.ID
	approved := decodeResponse[store.ChangeSet](t, w.send("POST", path+"/approve", "", "", nil, 200))
	w.send("POST", path+"/revert", "", "", nil, 200)
	history := decodeResponse[[]store.ChangeSet](t, w.send("GET", changes+"?status=history", "", "", nil, 200))[0]
	for _, d := range []store.Document{approved.BeforeSnapshots[id], approved.AfterSnapshots[id], history.BeforeSnapshots[id], history.AfterSnapshots[id], history.RevertedSnapshots[id]} {
		if d.Title != "" || d.HumanMarkdown != "" || d.AITitle != proposal.AITitle || len(d.Runs) != 1 || len(d.Blocks()) != 0 {
			t.Fatal(d)
		}
	}
}

func snapshotBytes(t *testing.T, w workflow, id string) []byte {
	t.Helper()
	data, err := os.ReadFile(filepath.Join(w.data, id+".json"))
	if err != nil {
		t.Fatal(err)
	}
	return data
}

func TestLegacyReadAndContinuationIsolateDraft(t *testing.T) {
	w := workflow{t, start(t)}
	const id = "ai-inbox-1"
	original := snapshotBytes(t, w, id)
	legacy := decodeResponse[store.Document](t, original)
	before := w.doc(id)
	if string(before.HumanDoc) != `{"type":"doc","content":[]}` || before.HumanMarkdown != "" || before.Title != "" || before.AITitle != legacy.Title || len(before.Runs) != 1 || len(w.list(id).Blocks) != 0 {
		t.Fatal(before)
	}
	g := before.Runs[0].Groups[0]
	if g.Action != "insert" || g.Position != "end" || g.Outputs[0].Text != legacy.Blocks()[0].Text {
		t.Fatal(g)
	}
	w.send("PUT", inbox+"/human", "", v1, legacy.Human, 400)
	if !bytes.Equal(original, snapshotBytes(t, w, id)) {
		t.Fatal("read or rejected update changed legacy bytes")
	}
	w.send("POST", inbox+"/runs", w.token("agent", "propose"), "", fields{"groups": []fields{{"action": "insert", "text": "next"}}}, 201)
	after := w.doc(id)
	if !reflect.DeepEqual(before.Human, after.Human) || before.Revision != after.Revision || len(after.Runs) != 2 || !reflect.DeepEqual(before.Runs[0], after.Runs[0]) {
		t.Fatal(after)
	}
	w.send("PUT", inbox+"/human", "", v1, legacy.Human, 400)
	edit := fields{"title": legacy.Title, "schemaVersion": 1, "humanDoc": fields{"type": "doc", "content": []fields{{"type": "paragraph", "attrs": fields{"id": "p2"}, "content": []fields{{"type": "text", "text": "owner"}}}}}, "humanMarkdown": "# " + legacy.Title + "\n\nowner"}
	mixed := decodeResponse[store.Document](t, w.send("PUT", inbox+"/human", "", v1, edit, 200))
	if mixed.Title != "" || mixed.HumanMarkdown != "owner" || mixed.AITitle != legacy.Title {
		t.Fatal(mixed)
	}
	if mixed.Authorship != "mixed" || mixed.ReviewStatus != "pending" || !reflect.DeepEqual(mixed.Runs, after.Runs) || len(mixed.Blocks()) != 1 || mixed.Blocks()[0].Text != "owner" {
		t.Fatal(mixed)
	}
}

func TestRunLimitsIncludeExpandedAnchorsAndExistingRuns(t *testing.T) {
	w := workflow{t, start(t)}
	created := decodeResponse[store.Document](t, w.send("POST", docs, "", "", fields{"kind": "doc", "markdown": strings.Repeat("x", 512<<10)}, 201))
	anchor := created.Blocks()[0].ID
	group := fields{"action": "insert", "position": "after", "anchorId": anchor, "text": "annotation"}
	submit := func(count, status int) {
		t.Helper()
		before := snapshotBytes(t, w, created.DocID)
		groups := make([]fields, count)
		for i := range groups {
			groups[i] = group
		}
		w.send("POST", docs+"/"+created.DocID+"/runs", "", "", fields{"groups": groups}, status)
		if status == 413 && !bytes.Equal(before, snapshotBytes(t, w, created.DocID)) {
			t.Fatal("rejected run changed the snapshot")
		}
	}
	submit(4, 413)
	for range 4 {
		submit(3, 201)
	}
	submit(2, 413)
	if len(w.doc(created.DocID).Runs) != 4 {
		t.Fatal("unexpected persisted runs")
	}
}

func TestSearchIndexesActiveSuggestions(t *testing.T) {
	w := workflow{t, start(t)}
	block := w.list("sample").Blocks[0]
	for _, text := range []string{"supersededSuggestion", "activeSuggestion"} {
		w.send("POST", sample+"/runs", "", "", fields{"groups": []fields{{"sourceId": block.ID, "expectedDigest": block.Digest, "text": text}}}, 201)
	}
	search := func(term string) int {
		return len(decodeResponse[[]store.SearchHit](t, w.send("GET", "/api/search?q="+term, "", "", nil, 200)))
	}
	if search("supersededSuggestion") != 0 || search("activeSuggestion") != 1 {
		t.Fatal("incorrect latest suggestion")
	}
	w.send("PATCH", sample+"/blocks", "", v1, fields{"operations": []fields{{"op": "replace_block", "blockId": block.ID, "expectedDigest": block.Digest, "markdown": "edited"}}}, 200)
	if search("activeSuggestion") != 0 {
		t.Fatal("stale suggestion remained searchable")
	}
}

func TestHumanBlockPatchIsolatesAIDraft(t *testing.T) {
	w := workflow{t, start(t)}
	proposal := decodeResponse[store.Document](t, w.send("POST", "/api/proposals", w.token("agent", "write"), "", fields{"title": "AI title", "markdown": "AI paragraph"}, 201))
	for _, id := range []string{"ai-inbox-1", proposal.DocID} {
		before := w.doc(id)
		original := snapshotBytes(t, w, id)
		path := docs + "/" + id + "/blocks"
		patch := func(markdown string) fields {
			return fields{"operations": []fields{{"op": "insert_after", "markdown": markdown}}}
		}
		w.send("PATCH", path, "", before.ETag(), patch(before.Runs[0].Groups[0].Outputs[0].Text), 400)
		w.send("PATCH", path, "", before.ETag(), fields{"operations": []fields{{"op": "delete_block", "blockId": "p1", "expectedDigest": "old"}}}, 412)
		preview := decodeResponse[store.Document](t, w.send("PATCH", path+"?dryRun=1", "", before.ETag(), patch("Original"), 200))
		if !bytes.Equal(original, snapshotBytes(t, w, id)) || preview.HumanMarkdown != "Original" {
			t.Fatal("preview or failed patch modified the original or exposed the title")
		}
		w.send("PATCH", path, "", before.ETag(), patch("Original"), 200)
		got := w.doc(id)
		if got.Authorship != "mixed" || got.AITitle == "" || got.AITitle != before.AITitle || got.Title != "" || got.HumanMarkdown != "Original" || len(got.Blocks()) != 1 || !reflect.DeepEqual(got.Runs, before.Runs) {
			t.Fatal(got)
		}
	}
}

func TestMergedMarkdownPreservesStructureAndRejectsStaleEdits(t *testing.T) {
	w := workflow{t, start(t)}
	d := decodeResponse[store.Document](t, w.send("POST", docs, "", "", fields{"kind": "doc", "title": "Title", "markdown": "## Header\n\nOriginal\n\nKeep **this**\n\nRemove"}, 201))
	path := docs + "/" + d.DocID
	blocks := d.Blocks()
	first, last := blocks[1], blocks[3]
	w.send("POST", path+"/runs", "", "", fields{"groups": []fields{
		{"action": "insert", "anchorId": first.ID, "position": "after", "text": "After"},
		{"sourceId": first.ID, "expectedDigest": first.Digest, "text": "New"},
		{"sourceId": last.ID, "expectedDigest": last.Digest, "action": "delete"},
		{"action": "insert", "texts": []string{"End one", "End two"}},
	}}, 201)
	check := func(want string) {
		t.Helper()
		got := decodeResponse[fields](t, w.send("GET", path+"/merged", "", "", nil, 200))
		if got["mergedMarkdown"] != want {
			t.Fatal(got)
		}
	}
	check("# Title\n\n## Header\n\nNew\n\nAfter\n\nKeep **this**\n\nEnd one\n\nEnd two")
	w.send("PATCH", path+"/blocks", "", d.ETag(), fields{"operations": []fields{
		{"op": "replace_block", "blockId": first.ID, "expectedDigest": first.Digest, "markdown": "Changed"},
		{"op": "replace_block", "blockId": last.ID, "expectedDigest": last.Digest, "markdown": "Restored"},
	}}, 200)
	check("# Title\n\n## Header\n\nChanged\n\nKeep **this**\n\nRestored\n\nEnd one\n\nEnd two")
}
