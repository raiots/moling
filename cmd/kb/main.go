package main

import (
	"errors"
	"fmt"
	"log"
	"net"
	"net/http"
	"os"
	"strconv"
	"time"

	"moling/internal/httpapi"
	"moling/internal/store"
)

func env(key, fallback string) string {
	if v := os.Getenv(key); v != "" {
		return v
	}
	return fallback
}

func validateListenAddr(addr string) error {
	host, port, err := net.SplitHostPort(addr)
	if err != nil {
		return fmt.Errorf("invalid KB_ADDR listen address: %w", err)
	}
	if host != "localhost" && !net.ParseIP(host).IsLoopback() {
		return fmt.Errorf("KB_ADDR %q rejected: only localhost or a loopback IP is allowed", addr)
	}
	if _, err := strconv.ParseUint(port, 10, 16); err != nil {
		return fmt.Errorf("invalid port in KB_ADDR %q", addr)
	}
	return nil
}

func formatStartupError(err error) string {
	const prefix = "store initialization failed: "
	switch {
	case errors.Is(err, store.ErrCorrupt):
		return prefix + "corrupt data file detected; original file preserved"
	case errors.Is(err, store.ErrInvalid):
		return prefix + "invalid document structure"
	case errors.Is(err, store.ErrUnknown):
		return prefix + "unknown document"
	case errors.Is(err, store.ErrConflict):
		return prefix + "version conflict"
	default:
		return err.Error()
	}
}

func main() {
	addr := env("KB_ADDR", "127.0.0.1:8080")
	if err := validateListenAddr(addr); err != nil {
		log.Fatal(err)
	}
	s, err := store.New(env("KB_DATA_DIR", ".kb-data"), env("KB_FIXTURES_DIR", "fixtures"))
	if err != nil {
		log.Fatal(formatStartupError(err))
	}
	server := http.Server{
		Addr:              addr,
		Handler:           httpapi.New(s, env("KB_WEB_DIST_DIR", "web/dist")),
		ReadHeaderTimeout: 5 * time.Second,
		ReadTimeout:       15 * time.Second,
		WriteTimeout:      30 * time.Second,
		IdleTimeout:       60 * time.Second,
	}
	listener, err := net.Listen("tcp", addr)
	if err != nil {
		log.Fatal(err)
	}
	log.Printf("listening on http://%s", listener.Addr().String())
	log.Fatal(server.Serve(listener))
}
