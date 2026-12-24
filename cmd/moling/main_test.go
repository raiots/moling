package main

import (
	"bytes"
	"encoding/json"
	"net/http/httptest"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"testing"

	"moling/internal/auth"
	"moling/internal/httpapi"
	"moling/internal/store"
)

func buildCLI(t *testing.T) string {
	t.Helper()
	dir := t.TempDir()
	binary := filepath.Join(dir, "moling")
	if log, err := exec.CommandContext(t.Context(), "go", "build", "-o", binary, ".").CombinedOutput(); err != nil {
		t.Fatal(err, string(log))
	}
	return binary
}

func TestVersion(t *testing.T) {
	binary := buildCLI(t)
	t.Setenv("MOLING_CONFIG", t.TempDir())
	for _, name := range []string{"version", "--version"} {
		for _, args := range [][]string{{name}, {name, "--json"}, {"--json", name}} {
			want := "moling dev\n"
			if len(args) == 2 {
				want = "{\"version\":\"dev\"}\n"
			}
			out, err := exec.CommandContext(t.Context(), binary, args...).CombinedOutput()
			if err != nil || string(out) != want {
				t.Fatalf("%v: %v, %q", args, err, out)
			}
		}
		for _, extra := range []string{"extra", "--unknown=value", "--unknown", "--version"} {
			cmd := exec.CommandContext(t.Context(), binary, name, extra)
			if out, err := cmd.Output(); err == nil || cmd.ProcessState.ExitCode() != 2 || len(out) != 0 {
				t.Fatalf("%s %s: expected usage error, got %v, %q", name, extra, err, out)
			}
		}
	}
	out, err := exec.CommandContext(t.Context(), binary, "--help").CombinedOutput()
	if err != nil || !bytes.Contains(out, []byte("moling --version")) || !bytes.Contains(out, []byte("moling version")) {
		t.Fatalf("missing version usage: %v, %s", err, out)
	}
	out, err = exec.CommandContext(t.Context(), binary, "schema").CombinedOutput()
	var spec struct {
		CommandAliases map[string]string
		Commands       []commandSpec
	}
	if err != nil || json.Unmarshal(out, &spec) != nil || spec.CommandAliases["--version"] != "version" {
		t.Fatalf("missing version alias: %v, %s", err, out)
	}
	for _, c := range spec.Commands {
		if c.Name == "version" && c.Scope == local && len(c.Arguments) == 0 && len(c.Flags) == 0 {
			return
		}
	}
	t.Fatal("missing local version command")
}

func TestCLI(t *testing.T) {
	binary := buildCLI(t)
	dir := t.TempDir()
	db, err := store.New(dir, "../../fixtures")
	if err != nil {
		t.Fatal(err)
	}
	tokens, err := auth.Open(dir)
	if err != nil {
		t.Fatal(err)
	}
	secret, record, err := tokens.Create("CLI", "agent", "write")
	if err != nil {
		t.Fatal(err)
	}
	ts := httptest.NewServer(httpapi.New(db, t.TempDir(), tokens, auth.Password{}))
	defer ts.Close()
	config := filepath.Join(t.TempDir(), "profile", "config.json")
	for _, key := range []string{"MOLING_SERVER", "MOLING_TOKEN", "MOLING_PROFILE"} {
		t.Setenv(key, "")
	}
	t.Setenv("MOLING_CONFIG", config)
	invoke := func(code int, input string, args ...string) string {
		t.Helper()
		cmd := exec.CommandContext(t.Context(), binary, args...)
		cmd.Stdin = strings.NewReader(input)
		var out, diag bytes.Buffer
		cmd.Stdout, cmd.Stderr = &out, &diag
		err := cmd.Run()
		if strings.Contains(out.String()+diag.String(), secret) {
			t.Fatal("credential in output")
		}
		if cmd.ProcessState.ExitCode() != code || code == 0 && diag.Len() > 0 || code != 0 && out.Len() > 0 {
			t.Fatalf("expected exit %d, got %v: %s / %s", code, err, out.String(), diag.String())
		}
		if code != 0 {
			return diag.String()
		}
		return out.String()
	}
	call := func(code int, input string, args ...string) object {
		t.Helper()
		result := invoke(code, input, append(args, "--json")...)
		var v object
		if err := json.Unmarshal([]byte(result), &v); err != nil || v == nil {
			t.Fatalf("invalid object: %s", result)
		}
		if code != 0 && (v["exitCode"] != float64(code) || v["error"] == nil) {
			t.Fatal(result)
		}
		return v
	}
	for _, args := range [][]string{{"--help"}, {"cr", "--help"}, {"polish", "submit", "--help"}, {"guide"}} {
		if !strings.Contains(invoke(0, "", args...), "6") {
			t.Fatal("missing conflict exit code")
		}
	}
	if !json.Valid([]byte(invoke(0, "", "schema"))) || call(0, "", "guide")["exitCodes"] == nil {
		t.Fatal("missing discovery data")
	}
	if e := call(2, "", "auth", "login", "--token", secret); !strings.Contains(e["error"].(string), "shell history") {
		t.Fatal(e)
	}
	if !json.Valid([]byte(invoke(2, "", "--json", "auth", "login", "--token", secret))) {
		t.Fatal("missing JSON failure")
	}
	call(2, secret, "auth", "login", "--server", "file:///tmp", "--token-stdin")
	call(2, "", "auth", "login", "--token="+secret)
	login := []string{"auth", "--profile", "lab", "login", "--server", ts.URL + "/", "--token-stdin"}
	call(3, "bad", login...)
	if _, err := os.Stat(config); !os.IsNotExist(err) {
		t.Fatal("invalid token was saved")
	}
	call(0, secret+"\n", login...)
	for path, mode := range map[string]os.FileMode{config: 0600, filepath.Dir(config): 0700} {
		if info, err := os.Stat(path); err != nil || info.Mode().Perm() != mode {
			t.Fatal("wrong permissions", info, err)
		}
	}
	if got := call(0, "", "auth", "status"); got["principalType"] != "agent" || got["profile"] != "lab" || got["scope"] != "write" || got["version"] != "1" || got["serverVersion"] != "dev" {
		t.Fatal(got)
	}
	for _, args := range [][]string{{"auth", "status"}, {"status"}} {
		if got := invoke(0, "", args...); !strings.Contains(got, "server dev, api v1") {
			t.Fatal(got)
		}
	}
	if got := call(0, "", "status"); got["serverVersion"] != "dev" || got["version"] != "1" {
		t.Fatal(got)
	}
	call(3, "", "--profile", "missing", "status")
	call(3, "invalid", login...)
	stopped := httptest.NewServer(httpapi.New(db, t.TempDir(), tokens, auth.Password{}))
	stopped.Close()
	call(3, "", "status", "--server", stopped.URL)
	t.Setenv("MOLING_TOKEN", secret)
	call(1, "", "status", "--server", stopped.URL)
	t.Setenv("MOLING_TOKEN", "")
	if call(0, "", "status")["pendingProposals"] != float64(1) {
		t.Fatal("missing proposal")
	}
	tree := invoke(0, "", "--json", "--profile", "lab", "tree")
	if !json.Valid([]byte(tree)) || !strings.Contains(tree, "sensor-grid") || strings.Contains(tree, "ai-inbox-1") {
		t.Fatal(tree)
	}
	if got := invoke(0, "", "tree", "--parent", "sample", "--depth", "1", "--json"); !strings.Contains(got, "wing-modes") || strings.Contains(got, "sensor-grid") {
		t.Fatal(got)
	}
	call(2, "", "tree", "--depth", "-1")
	call(5, "", "get", "unknown")
	if !strings.Contains(invoke(0, "", "get", "sample"), "机翼") {
		t.Fatal("missing markdown")
	}
	call(0, "First\r\n \r\nSecond\r\n", "polish", "submit", "draft", "--insert", "--file", "-")
	call(0, "", "polish", "submit", "draft", "--insert", "--end", "--text", "Third")
	call(0, `{"groups":[{"action":"insert","text":"Fourth"}]}`, "polish", "submit", "draft", "--insert", "--file", "-")
	if got := invoke(0, "", "get", "draft", "--format", "merged"); got != "First\n\nSecond\n\nThird\n\nFourth\n" {
		t.Fatal(got)
	}
	if got := call(0, "", "get", "draft", "--format", "paragraphs"); len(got["blocks"].([]any)) != 0 {
		t.Fatal(got)
	}
	memo := call(0, "CLI memo", "memo", "create", "--tag", "lab", "--tag", "notes", "--file", "-")
	if memo["authorship"] != "ai" {
		t.Fatal(memo)
	}
	for _, args := range [][]string{{"memo", "list", "--authorship", "ai"}, {"search", "CLI", "--kind", "memo"}} {
		if got := invoke(0, "", append(args, "--tag", "lab", "--limit", "1", "--json")...); !json.Valid([]byte(got)) || !strings.Contains(got, memo["docId"].(string)) {
			t.Fatal(got)
		}
	}
	proposal := call(0, "", "propose", "--title", "CLI", "--parent", "draft", "--text", "Initial")
	id := proposal["docId"].(string)
	if proposal["reviewStatus"] != "pending" {
		t.Fatal(proposal)
	}
	paragraph := func(doc string) (string, string, string) {
		d := call(0, "", "get", doc, "--format", "paragraphs")
		b := d["blocks"].([]any)[0].(object)
		return d["revision"].(string), b["id"].(string), b["digest"].(string)
	}
	if proposal["title"] != "" || proposal["aiTitle"] != "CLI" || proposal["humanMarkdown"] != "" || len(proposal["runs"].([]any)) != 1 {
		t.Fatal(proposal)
	}
	if got := invoke(0, "", "get", id, "--format", "md"); !strings.Contains(got, "--format merged") || strings.Contains(got, "CLI") || strings.Contains(got, "Initial") {
		t.Fatal(got)
	}
	if got := invoke(0, "", "get", id, "--format", "merged"); got != "# CLI\n\nInitial\n" {
		t.Fatal(got)
	}
	call(0, `[{"action":"insert","texts":["Part one","Part two"]}]`, "polish", "submit", id, "--file", "-")
	if got := call(0, "", "get", id, "--format", "paragraphs"); len(got["blocks"].([]any)) != 0 {
		t.Fatal(got)
	}
	call(4, "", "block", "insert", id, "--end", "--text", "Rejected", "--if-match", "rev-1")
	call(0, "", "polish", "submit", id, "--insert", "--text", "Last")
	if got := call(0, "", "get", id, "--format", "merged"); got["mergedMarkdown"] != "# CLI\n\nInitial\n\nPart one\n\nPart two\n\nLast" {
		t.Fatal(got)
	}
	id = "ai-inbox-1"
	rev, b, d := paragraph(id)
	replace := []string{"block", "replace", id, "--block", b, "--digest", d, "--text", "Revision", "--if-match", rev}
	call(0, "", append(replace, "--dry-run")...)
	call(0, "", replace...)
	rev2, b2, d2 := paragraph(id)
	if rev2 == rev || b2 != b || d2 == d {
		t.Fatal("expected stable block ID and new digest")
	}
	if e := call(6, "", replace...); e["status"] != float64(412) || e["revision"] != rev2 {
		t.Fatal(e)
	}
	replace[len(replace)-1] = rev2
	if e := call(6, "", replace...); e["digest"] != d2 || e["blockId"] != b || e["docId"] != id || !strings.Contains(e["hint"].(string), "--format paragraphs") {
		t.Fatal(e)
	}
	call(0, "", "block", "insert", id, "--after", b, "--text", "Another", "--if-match", rev2)
	rev3, _, _ := paragraph(id)
	call(0, "", "block", "delete", id, "--block", b, "--digest", d2, "--if-match", rev3)
	rev4, _, _ := paragraph(id)
	call(0, `[{"op":"insert_before","markdown":"First"}]`, "block", "patch", id, "--file", "-", "--if-match", rev4)
	call(2, "", "block", "insert", id, "--start", "--end", "--if-match", rev4, "--text", "No")
	r, block, digest := paragraph("sample")
	if e := call(4, "", "block", "replace", "sample", "--block", block, "--digest", digest, "--text", "Bad", "--if-match", r); !strings.Contains(e["hint"].(string), "polish submit") {
		t.Fatal(e)
	}
	submit := []string{"polish", "submit", "sample", "--source", block, "--digest", digest}
	call(0, "", append(submit, "--text", "Replacement")...)
	call(0, "", append(submit, "--delete", "--reason", "Duplicate")...)
	blocks := call(0, "", "get", "sample", "--format", "paragraphs")["blocks"].([]any)
	second := blocks[1].(object)
	groups := []object{
		{"sourceId": block, "expectedDigest": digest, "text": "Batch suggestion"},
		{"sourceId": second["id"], "expectedDigest": second["digest"], "action": "delete", "reason": "Repeated"},
	}
	batch, err := json.Marshal(object{"groups": groups})
	if err != nil {
		t.Fatal(err)
	}
	file := filepath.Join(t.TempDir(), "batch.json")
	if err := os.WriteFile(file, batch, 0600); err != nil {
		t.Fatal(err)
	}
	run := call(0, "", "polish", "submit", "sample", "--file", file, "--label", "Batch", "--run-id", "cli-batch")
	if run["runId"] != "cli-batch" || len(run["groups"].([]any)) != 2 {
		t.Fatal(run)
	}
	call(0, "", "polish", "submit", "sample", "--insert", "--before", block, "--text", "Before")
	call(0, "After", "polish", "submit", "sample", "--insert", "--after", block, "--digest", digest, "--file", "-")
	if got := invoke(0, "", "get", "sample", "--format", "merged"); !strings.Contains(got, "Before\n\nBatch suggestion\n\nAfter") || strings.Contains(got, second["markdown"].(string)) || strings.Contains(got, "Replacement") {
		t.Fatal(got)
	}
	call(2, `{"groups":[],"actor":"human:owner"}`, "polish", "submit", "sample", "--file", "-")
	call(2, "", "polish", "submit", "sample", "--file", file, "--delete")
	call(2, "", "search", strings.Repeat("a", 257))
	call(2, strings.Repeat("a", 2<<20+1), "memo", "create", "--file", "-")
	submit[len(submit)-1] = d2
	if e := call(6, "", append(submit, "--delete")...); e["digest"] != digest || e["revision"] != r {
		t.Fatal(e)
	}
	if r2, _, _ := paragraph("sample"); r2 != r {
		t.Fatal("run changed revision")
	}
	cr := []string{"cr", "create", "--title", "Plan", "--move", "draft:sample:0", "--archive", "wing-modes"}
	call(0, "", append(cr, "--dry-run")...)
	if got := invoke(0, "", "cr", "list", "--json"); strings.TrimSpace(got) != "[]" {
		t.Fatal(got)
	}
	created := call(0, "", cr...)
	cid := created["id"].(string)
	call(0, "", "cr", "show", cid)
	if inbox := call(0, "", "inbox", "list"); len(inbox["changeSets"].([]any)) != 1 || len(inbox["proposals"].([]any)) != 2 {
		t.Fatal("missing inbox entries")
	}
	call(4, "", "cr", "approve", cid)
	call(4, "", "cr", "revert", cid)
	call(0, "", "cr", "dismiss", cid)
	if err := tokens.Revoke(record.ID); err != nil {
		t.Fatal(err)
	}
	call(3, "", "auth", "status")
	call(0, "", "auth", "logout", "--profile", "lab")
	if data, err := os.ReadFile(config); err != nil || bytes.Contains(data, []byte(secret)) {
		t.Fatal("logout failed")
	}
	call(3, "", "auth", "status")
	owner := []string{"--server", ts.URL}
	ver := call(0, "", "status", "--server", ts.URL)["catalogVersion"].(string)
	batchID := call(0, `{"title":"Review","operations":[{"op":"create_doc","tempId":"notes","title":"Notes"},{"op":"move","docId":"draft","parentTempId":"notes"}]}`, "cr", "create", "--file", "-", "--server", ts.URL)["id"].(string)
	call(6, "", append(owner, "cr", "approve", batchID, "--if-match", "old")...)
	call(0, "", append(owner, "cr", "approve", batchID, "--if-match", ver)...)
	call(0, "", append(owner, "cr", "revert", batchID)...)
}
