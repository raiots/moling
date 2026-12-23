package auth

import (
	"crypto/sha256"
	"fmt"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"
)

func TestTokenLifecycle(t *testing.T) {
	dir := t.TempDir()
	s, err := Open(dir)
	if err != nil {
		t.Fatal(err)
	}
	for _, invalid := range [][3]string{{" ", "agent", "write"}, {"name", "owner", "read"}, {"name", "client", "admin"}} {
		if _, _, err := s.Create(invalid[0], invalid[1], invalid[2]); err == nil {
			t.Fatal("accepted invalid token")
		}
	}
	token, record, err := s.Create("test", "agent", "propose")
	if err != nil || !strings.HasPrefix(token, "mlk_") || len(token) != 68 || record.Prefix != token[:8] || record.LastUsedAt != nil {
		t.Fatal("invalid creation result", err)
	}
	path := filepath.Join(dir, "tokens.json")
	data, err := os.ReadFile(path)
	if err != nil || strings.Contains(string(data), token) || !strings.Contains(string(data), fmt.Sprintf("%x", sha256.Sum256([]byte(token)))) {
		t.Fatal("unsafe token storage", err)
	}
	info, err := os.Stat(path)
	if err != nil || info.Mode().Perm() != 0600 {
		t.Fatal("unsafe permissions", err)
	}
	s, err = Open(dir)
	if err != nil {
		t.Fatal(err)
	}
	if _, ok := s.Authenticate(token + "a"); ok {
		t.Fatal("accepted incorrect token")
	}
	if got, ok := s.Authenticate(token); !ok || got.ID != record.ID || got.LastUsedAt == nil {
		t.Fatal("authentication failed")
	}
	if err := s.Revoke(record.ID); err != nil {
		t.Fatal(err)
	}
	s, err = Open(dir)
	if err != nil {
		t.Fatal(err)
	}
	if _, ok := s.Authenticate(token); ok || s.List()[0].RevokedAt == nil || s.List()[0].LastUsedAt == nil {
		t.Fatal("revocation not persisted")
	}
}

func TestPasswordAndSession(t *testing.T) {
	for _, config := range [][2]string{{"admin", ""}, {"", fmt.Sprintf("sha256:%x", sha256.Sum256([]byte("admin")))}} {
		password, err := ParsePassword(config[0], config[1])
		if err != nil || !password.Required() || !password.Check("admin") || password.Check("wrong") {
			t.Fatal("invalid password check", err)
		}
	}
	for _, config := range [][2]string{{"", "sha256:ab"}, {"admin", "invalid"}, {"", "sha256:" + strings.Repeat("z", 64)}, {"  ", ""}} {
		if _, err := ParsePassword(config[0], config[1]); err == nil {
			t.Fatal("accepted invalid credentials")
		}
	}
	sessions := NewSessions()
	key := sessions.Issue(time.Now())
	if !sessions.Valid(key, time.Now()) || sessions.Valid(key, time.Now().Add(SessionTTL)) {
		t.Fatal("invalid session expiration")
	}
}

func TestBlankPasswords(t *testing.T) {
	emptyHash := fmt.Sprintf("sha256:%x", sha256.Sum256(nil))
	if _, err := ParsePassword("", emptyHash); err == nil {
		t.Fatal("accepted empty password digest")
	}
	for _, blank := range []string{" ", "  ", "\t\r\n", "\u3000\u00a0\t "} {
		if _, err := ParsePassword(blank, ""); err == nil {
			t.Fatal("accepted blank plaintext configuration")
		}
		encoded := fmt.Sprintf("sha256:%x", sha256.Sum256([]byte(blank)))
		if pw, err := ParsePassword("", encoded); err == nil && (!pw.Required() || pw.Check(blank)) {
			t.Fatal("blank password digest allowed access")
		}
	}
	for _, config := range [][2]string{{" admin ", ""}, {"", fmt.Sprintf("sha256:%x", sha256.Sum256([]byte(" admin ")))}} {
		pw, err := ParsePassword(config[0], config[1])
		if err != nil || !pw.Check(" admin ") || pw.Check("admin") || pw.Check("") {
			t.Fatal("password whitespace was not preserved")
		}
	}
}
