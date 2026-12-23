package main

import (
	"context"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"golang.org/x/term"
)

func TestTokenStdinRejectsTerminalWithoutReading(t *testing.T) {
	binary := buildCLI(t)
	tty, err := os.OpenFile("/dev/ptmx", os.O_RDWR, 0)
	if err != nil {
		t.Fatal(err)
	}
	defer tty.Close()
	if !term.IsTerminal(int(tty.Fd())) {
		t.Fatal("expected a pseudo-terminal")
	}
	t.Setenv("MOLING_CONFIG", filepath.Join(t.TempDir(), "config.json"))
	ctx, cancel := context.WithTimeout(t.Context(), 3*time.Second)
	defer cancel()
	cmd := exec.CommandContext(ctx, binary, "auth", "login", "--token-stdin", "--server", "http://127.0.0.1:8080")
	cmd.Stdin = tty
	out, err := cmd.CombinedOutput()
	const hint = "--token-stdin requires piped or redirected input; omit --token-stdin for hidden interactive prompt"
	if err == nil || cmd.ProcessState.ExitCode() != 2 || strings.TrimSpace(string(out)) != hint {
		t.Fatalf("expected immediate rejection with exit 2, got %v: %s", err, out)
	}
}
