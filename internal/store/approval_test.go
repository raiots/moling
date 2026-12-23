package store

import (
	"bytes"
	"os"
	"strings"
	"testing"
)

func TestApprovalLogIntegrity(t *testing.T) {
	const valid = `{"at":"2026-12-01T00:00:00Z","action":"approve","docId":"prior","revision":"rev-2","parentId":"sample","actor":"owner"}`
	for name, line := range map[string]string{
		"empty":          "{}",
		"missing":        `{"action":"approve"}`,
		"missing time":   strings.Replace(valid, `"at":"2026-12-01T00:00:00Z",`, "", 1),
		"zero":           strings.Replace(valid, "2026-12-01", "0001-01-01", 1),
		"invalid time":   strings.Replace(valid, "2026-12-01", "2026-02-30", 1),
		"action":         strings.Replace(valid, "approve", "edit", 1),
		"id":             strings.Replace(valid, "prior", "../prior", 1),
		"revision":       strings.Replace(valid, "rev-2", "rev-0", 1),
		"parent":         strings.Replace(valid, "sample", "?", 1),
		"actor":          strings.Replace(valid, "owner", "  ", 1),
		"missing actor":  strings.Replace(valid, `,"actor":"owner"`, "", 1),
		"extra":          strings.Replace(valid, "{", `{"extra":true,`, 1),
		"repeated":       strings.Replace(valid, "{", `{"actor":"other",`, 1),
		"case duplicate": strings.Replace(valid, "{", `{"Actor":"other",`, 1),
		"missing parent":         strings.Replace(valid, `,"parentId":"sample"`, "", 1),
		"archive missing parent": strings.Replace(strings.Replace(valid, "approve", "archive", 1), `,"parentId":"sample"`, "", 1),
		"archive parent":         strings.Replace(valid, "approve", "archive", 1),
		"trailing":       valid + "{}",
		"legacy":         `{"time":"2026-12-01T00:00:00Z","action":"archive"}`,
	} {
		t.Run(name, func(t *testing.T) {
			s := library(t)
			const id = "ai-inbox-1"
			path := s.path(id)
			before := mustRead(t, path)
			log := []byte(valid + "\n" + line + "\n")
			if err := os.WriteFile(s.logPath(), log, 0600); err != nil {
				t.Fatal(err)
			}
			if _, err := s.Archive(id, `"rev-1"`); err != ErrCorrupt {
				t.Fatal(err)
			}
			if !bytes.Equal(mustRead(t, s.logPath()), log) || !bytes.Equal(mustRead(t, path), before) {
				t.Fatal("corrupt log or proposal was modified")
			}
		})
	}
}

func TestAppendAfterApproval(t *testing.T) {
	s := library(t)
	next := getDoc(t, s, "ai-inbox-1")
	next.DocID = "second"
	if err := s.save(next); err != nil {
		t.Fatal(err)
	}
	if _, err := s.Approve("ai-inbox-1", `"rev-1"`, nil); err != nil {
		t.Fatal(err)
	}
	first := mustRead(t, s.logPath())
	if _, err := s.Archive(next.DocID, next.ETag()); err != nil {
		t.Fatal(err)
	}
	log := mustRead(t, s.logPath())
	if !bytes.HasPrefix(log, first) || bytes.Count(log, []byte{'\n'}) != 2 {
		t.Fatal(string(log))
	}
}
