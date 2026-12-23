package main

import (
	"bufio"
	"context"
	"net"
	"net/http"
	"os"
	"os/exec"
	"strings"
	"testing"
	"time"
)

func TestValidateListenAddr(t *testing.T) {
	for _, addr := range []string{"localhost:8080", "127.0.0.1:0", "127.3.2.1:65535", "[::1]:8080"} {
		if err := validateListenAddr(addr); err != nil {
			t.Errorf("%q: %v", addr, err)
		}
	}
	for _, addr := range []string{
		":8080", "0.0.0.0:8080", "[::]:8080", "192.168.1.1:8080", "8.8.8.8:8080", "[2001:db8::1]:8080",
		"example.org:8080", "localhost.example.org:8080", "", "127.0.0.1", "::1:8080", "[::1:8080",
		"localhost:", "127.0.0.1:-1", "localhost:65536", "127.0.0.1:abc",
	} {
		if err := validateListenAddr(addr); err == nil {
			t.Errorf("接受了无效监听地址 %q", addr)
		}
	}
}

func TestServerStartup(t *testing.T) {
	if os.Getenv("KB_TEST_SERVER") == "1" {
		main()
		return
	}

	command := func(addr string) *exec.Cmd {
		ctx, cancel := context.WithTimeout(t.Context(), 10*time.Second)
		t.Cleanup(cancel)
		cmd := exec.CommandContext(ctx, os.Args[0], "-test.run=^TestServerStartup$")
		cmd.Env = append(os.Environ(), "KB_TEST_SERVER=1", "KB_ADDR="+addr,
			"KB_DATA_DIR="+t.TempDir(), "KB_FIXTURES_DIR=../../fixtures")
		return cmd
	}

	occupied, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	defer occupied.Close()
	for addr, reason := range map[string]string{"0.0.0.0:0": "仅允许", occupied.Addr().String(): "listen tcp"} {
		output, err := command(addr).CombinedOutput()
		if err == nil || !strings.Contains(string(output), reason) || strings.Contains(string(output), "本地演示") {
			t.Fatalf("%s 启动失败时应仅报告原因，得到 %v, %s", addr, err, output)
		}
	}

	cmd := command("127.0.0.1:0")
	stderr, err := cmd.StderrPipe()
	if err != nil {
		t.Fatal(err)
	}
	if err := cmd.Start(); err != nil {
		t.Fatal(err)
	}
	defer func() {
		cmd.Process.Kill()
		cmd.Wait()
	}()
	line, err := bufio.NewReader(stderr).ReadString('\n')
	if err != nil {
		t.Fatalf("读取就绪日志: %v, %s", err, line)
	}
	_, url, ok := strings.Cut(strings.TrimSpace(line), "本地演示 ")
	if !ok || !strings.HasPrefix(url, "http://127.0.0.1:") || strings.HasSuffix(url, ":0") {
		t.Fatalf("就绪日志缺少实际监听地址: %s", line)
	}
	client := http.Client{Timeout: 3 * time.Second}
	resp, err := client.Get(url + "/healthz")
	if err != nil {
		t.Fatal(err)
	}
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		t.Fatalf("就绪后首次请求返回 %s", resp.Status)
	}
}
