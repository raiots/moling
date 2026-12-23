package main

import (
	"bufio"
	"context"
	"net"
	"net/http"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"testing"
	"time"
	"unicode"
)

func TestValidateListenAddr(t *testing.T) {
	t.Setenv("KB_ADMIN_PASSWORD", "")
	t.Setenv("KB_ADMIN_PASSWORD_HASH", "")
	for _, addr := range []string{"localhost:8080", "127.0.0.1:0", "127.3.2.1:65535", "[::1]:8080"} {
		if err := validateListenAddr(addr); err != nil {
			t.Errorf("rejected valid listen address %q: %v", addr, err)
		}
	}
	for _, addr := range []string{
		":8080", "0.0.0.0:8080", "[::]:8080", "192.168.1.1:8080", "8.8.8.8:8080", "[2001:db8::1]:8080",
		"example.org:8080", "localhost.example.org:8080", "", "127.0.0.1", "::1:8080", "[::1:8080",
		"localhost:", "127.0.0.1:-1", "localhost:65536", "127.0.0.1:abc",
	} {
		if err := validateListenAddr(addr); err == nil {
			t.Errorf("accepted invalid listen address %q", addr)
		}
	}
}

func TestServerStartup(t *testing.T) {
	binary := filepath.Join(t.TempDir(), "kb")
	build := exec.CommandContext(t.Context(), "go", "build", "-ldflags", "-X main.buildVersion=v0.0.0-test", "-o", binary, ".")
	if output, err := build.CombinedOutput(); err != nil {
		t.Fatal(err, string(output))
	}

	command := func(addr, dataDir string, args ...string) *exec.Cmd {
		ctx, cancel := context.WithTimeout(t.Context(), 10*time.Second)
		t.Cleanup(cancel)
		cmd := exec.CommandContext(ctx, binary, args...)
		cmd.Env = append(os.Environ(), "KB_ADMIN_PASSWORD=", "KB_ADMIN_PASSWORD_HASH=", "KB_ADDR="+addr,
			"KB_DATA_DIR="+dataDir, "KB_FIXTURES_DIR=../../fixtures")
		return cmd
	}
	if out, err := command("invalid", t.TempDir(), "-version").CombinedOutput(); err != nil || string(out) != "kb v0.0.0-test\n" {
		t.Fatalf("unexpected version: %v, %q", err, out)
	}

	t.Run("corrupt batch", func(t *testing.T) {
		dir := t.TempDir()
		path := filepath.Join(dir, ".pending-batch")
		const original = `{"Before":`
		if err := os.WriteFile(path, []byte(original), 0600); err != nil {
			t.Fatal(err)
		}
		cmd := command("127.0.0.1:0", dir)
		var stderr strings.Builder
		cmd.Stderr = &stderr
		if err := cmd.Run(); err == nil || cmd.ProcessState == nil || cmd.ProcessState.ExitCode() <= 0 {
			t.Fatalf("expected nonzero exit, got %v, %s", err, stderr.String())
		}
		log := stderr.String()
		if !strings.Contains(log, "store initialization failed: corrupt data file") ||
			strings.ContainsFunc(log, func(r rune) bool { return unicode.Is(unicode.Han, r) }) {
			t.Fatalf("expected English corruption diagnostic, got %q", log)
		}
		if data, err := os.ReadFile(path); err != nil || string(data) != original {
			t.Fatalf("corrupt batch was not preserved: %v, %q", err, data)
		}
	})

	occupied, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	defer occupied.Close()
	for addr, reason := range map[string]string{"0.0.0.0:0": "only localhost or a loopback IP is allowed", occupied.Addr().String(): "listen tcp"} {
		output, err := command(addr, t.TempDir()).CombinedOutput()
		if err == nil || !strings.Contains(string(output), reason) || strings.Contains(string(output), "listening on") {
			t.Fatalf("expected only the startup failure reason for %s, got %v, %s", addr, err, output)
		}
	}

	cmd := command("127.0.0.1:0", t.TempDir())
	stderr, err := cmd.StderrPipe()
	if err != nil {
		t.Fatal(err)
	}
	if err := cmd.Start(); err != nil {
		t.Fatal(err)
	}
	defer func() {
		if cmd.ProcessState == nil {
			cmd.Process.Kill()
			cmd.Wait()
		}
	}()
	line, err := bufio.NewReader(stderr).ReadString('\n')
	if err != nil {
		t.Fatalf("read readiness log: %v, %s", err, line)
	}
	_, url, ok := strings.Cut(strings.TrimSpace(line), "listening on ")
	if !ok || !strings.HasPrefix(url, "http://127.0.0.1:") || strings.HasSuffix(url, ":0") {
		t.Fatalf("readiness log missing actual listen address: %s", line)
	}
	client := http.Client{Timeout: 3 * time.Second}
	resp, err := client.Get(url + "/healthz")
	if err != nil {
		t.Fatal(err)
	}
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		t.Fatalf("first request after startup returned %s", resp.Status)
	}
	addr := strings.Replace(url, "http://127.0.0.1", "0.0.0.0", 1)
	if out, err := command(addr, t.TempDir(), "-healthcheck").CombinedOutput(); err != nil {
		t.Fatalf("health check failed: %v, %s", err, out)
	}
	if err := cmd.Process.Signal(os.Interrupt); err != nil {
		t.Fatal(err)
	}
	if err := cmd.Wait(); err != nil {
		t.Fatal(err)
	}
	for _, bad := range []string{addr, "invalid", "localhost:invalid"} {
		check := command(bad, t.TempDir(), "-healthcheck")
		if out, err := check.CombinedOutput(); err == nil || check.ProcessState.ExitCode() != 1 {
			t.Errorf("expected failed health check for %q: %v, %s", bad, err, out)
		}
	}
}

func TestRemoteListenGate(t *testing.T) {
	t.Setenv("KB_ADMIN_PASSWORD", "")
	t.Setenv("KB_ADMIN_PASSWORD_HASH", "")
	for _, addr := range []string{"0.0.0.0:8080", "[::]:8080", "192.168.1.1:8080", "example.org:80"} {
		if err := validateListenAddr(addr); err == nil {
			t.Fatalf("accepted remote address %s without a password", addr)
		}
		t.Setenv("KB_ADMIN_PASSWORD", "test-password")
		if err := validateListenAddr(addr); err != nil {
			t.Error(err)
		}
		t.Setenv("KB_ADMIN_PASSWORD", "")
	}
	t.Setenv("KB_ADMIN_PASSWORD_HASH", "sha256:"+strings.Repeat("a", 64))
	if err := validateListenAddr("0.0.0.0:8080"); err != nil {
		t.Error(err)
	}
	t.Setenv("KB_ADMIN_PASSWORD_HASH", "sha256:bad")
	if err := validateListenAddr("0.0.0.0:8080"); err == nil {
		t.Fatal("accepted malformed hash")
	}
}
