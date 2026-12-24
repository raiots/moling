package main

import (
	"bytes"
	"encoding/json"
	"net"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"testing"
)

func TestLocalValidation(t *testing.T) {
	binary := buildCLI(t)
	t.Setenv("MOLING_CONFIG", filepath.Join(t.TempDir(), "absent.json"))
	for _, key := range []string{"MOLING_TOKEN", "MOLING_SERVER", "MOLING_PROFILE"} {
		t.Setenv(key, "")
	}
	listener, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	server := "http://" + listener.Addr().String()
	if err := listener.Close(); err != nil {
		t.Fatal(err)
	}
	for _, batch := range []string{
		`[{"action":"insert","id":"bad.id","text":"x"}]`,
		`[{"action":"insert","position":"end","anchorId":"","text":"x"}]`,
		`{"groups":[{"action":"insert","anchorId":"","text":"x"}]}`,
		`[{"action":"insert","id":"","text":"x"}]`,
	} {
		for _, flags := range [][]string{nil, {"--insert"}} {
			args := append([]string{"polish", "submit", "draft", "--file", "-", "--server", server}, flags...)
			cmd := exec.CommandContext(t.Context(), binary, args...)
			cmd.Stdin = strings.NewReader(batch)
			if out, err := cmd.CombinedOutput(); err == nil || cmd.ProcessState.ExitCode() != 2 {
				t.Errorf("%v %s: expected local usage error, got %v, %s", args, batch, err, out)
			}
		}
	}
	for _, args := range [][]string{
		{"block", "delete", "sample"},
		{"block", "delete", "sample", "--if-match", "r1"},
		{"block", "replace", "sample", "--if-match", "r1", "--block", "p1", "--digest", "sha256:" + strings.Repeat("0", 64)},
		{"block", "delete", "sample", "--if-match", "r1", "--block", "p1", "--digest", "bad"},
		{"cr", "approve", "c1", "--if-match", "bad\nversion"},
		{"polish", "submit", "sample", "--source", "p1", "--digest", "sha256:" + strings.Repeat("0", 64), "--delete", "--run-id", "bad/id"},
		{"block", "insert", "sample", "--if-match", "r1", "--start", "--end", "--text", "body"},
		{"block", "patch", "sample", "--if-match", "r1"},
		{"tree", "--depth", "0", "--server", server},
		{"tree", "--depth", "two"},
		{"memo", "list", "--limit", "-1", "--server", server},
		{"memo", "list", "--authorship", "other"},
		{"memo", "create"},
		{"memo", "create", "--text", "body", "--file", "-"},
		{"propose", "--file", "missing.md"},
		{"polish", "submit", "sample", "--source", "p1", "--delete"},
		{"polish", "submit", "sample", "--file", "-", "--delete"},
		{"polish", "submit", "draft", "--insert", "--server", server},
		{"polish", "submit", "draft", "--insert", "--end", "--before", "p", "--text", "test", "--server", server},
		{"polish", "submit", "draft", "--insert", "--after", "p", "--before", "p", "--file", "-", "--server", server},
		{"polish", "submit", "draft", "--insert", "--text", "test", "--file", "-", "--server", server},
		{"polish", "submit", "draft", "--insert", "--text", "test", "--digest", "sha256:" + strings.Repeat("a", 64), "--server", server},
		{"polish", "submit", "draft", "--insert", "--text", "test", "--delete", "--server", server},
		{"polish", "submit", "draft", "--insert", "--file", "-", "--server", server},
		{"polish", "submit", "draft", "--after", "p", "--file", "-", "--server", server},
		{"inbox", "list", "--status", "none", "--server", server},
		{"cr", "list", "--status", "approved"},
		{"cr", "create", "--move", "draft:root"},
		{"cr", "create", "--title", "Sort", "--move", "draft:root:-1"},
		{"cr", "create", "--title", "Sort", "--archive", "sample", "--file", "-"},
		{"cr", "create", "--file", "-"},
		{"search", "a", "--limit", "0"},
		{"search", "a", "--kind", "other"},
		{"search", strings.Repeat("a", 257)},
		{"get", "sample", "--format", "html"},
		{"tree", "--bogus=x", "--help"},
		{"get", "--help", "sample", "extra"},
		{"tree", "extra", "-h"},
		{"--bogus=x", "-h"},
		{"cr", "--bogus=x", "--help"},
		{"cr", "list", "extra", "--help"},
		{"--help", "-h"},
	} {
		t.Run(strings.Join(args, " "), func(t *testing.T) {
			cmd := exec.CommandContext(t.Context(), binary, append(args, "--json")...)
			cmd.Stdin = strings.NewReader(`[{"op":"archive","docId":"sample"}]`)
			var diag bytes.Buffer
			cmd.Stderr = &diag
			out, err := cmd.Output()
			var failure struct{ ExitCode int }
			if err == nil || cmd.ProcessState.ExitCode() != 2 || len(out) != 0 || json.Unmarshal(diag.Bytes(), &failure) != nil || failure.ExitCode != 2 {
				t.Fatalf("expected usage error, got %v, stderr %s", err, diag.String())
			}
		})
	}
}

func TestInvalidInputPrecedesBrokenConfig(t *testing.T) {
	config := filepath.Join(t.TempDir(), "broken.json")
	if err := os.WriteFile(config, []byte("{"), 0600); err != nil {
		t.Fatal(err)
	}
	t.Setenv("MOLING_CONFIG", config)
	for _, tc := range []struct {
		args  []string
		count int
		op    string
	}{
		{[]string{"cr", "create", "--title", "Sort"}, 501, `{"op":"archive","docId":"x"}`},
		{[]string{"block", "patch", "sample", "--if-match", "r1"}, 1001, `{"op":"insert_after","markdown":"text"}`},
	} {
		path := filepath.Join(t.TempDir(), "batch.json")
		data := "[" + strings.Repeat(tc.op+",", tc.count-1) + tc.op + "]"
		if err := os.WriteFile(path, []byte(data), 0600); err != nil {
			t.Fatal(err)
		}
		a, err := parse(append(tc.args, "--file", path))
		if err != nil {
			t.Fatal(err)
		}
		if _, err := a.run(); err == nil || !strings.Contains(err.Error(), "operations") {
			t.Errorf("expected operation limit error, got %v", err)
		}
	}
}

func TestHelpAndBatchSchemas(t *testing.T) {
	for _, args := range [][]string{{"-h"}, {"cr", "-h"}, {"get", "--help"}, {"block", "delete", "-h"}, {"cr", "create", "--help"}} {
		a, err := parse(args)
		if err != nil {
			t.Fatal(args, err)
		}
		if _, err := a.run(); err != nil {
			t.Fatal(args, err)
		}
	}
	usage, err := help("cr create")
	if err != nil {
		t.Fatal(err)
	}
	spec := schema(nil)
	for _, c := range spec["commands"].([]commandSpec) {
		if c.Name == "cr create" {
			for _, s := range []string{usage, c.Usage + " " + c.Description} {
				if !strings.Contains(s, "[--title <title>]") || !strings.Contains(s, "required for --move or --archive") || !strings.Contains(s, "--file supplies title") {
					t.Errorf("missing conditional title guidance: %s", s)
				}
			}
		}
	}
	for name, cap := range map[string]int{"cr create": 500, "block patch": 1000} {
		forms := spec["payloads"].(object)[name].(object)["oneOf"].([]object)
		for _, array := range []object{forms[0]["properties"].(object)["operations"].(object), forms[1]} {
			if array["maxItems"] != cap || array["minItems"] != 1 {
				t.Errorf("%s: expected 1..%d operations, got %v..%v", name, cap, array["minItems"], array["maxItems"])
			}
		}
	}
}
