package main

import "testing"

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
