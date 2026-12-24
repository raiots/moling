package main

import (
	"context"
	"encoding/json"
	"errors"
	"flag"
	"fmt"
	"io"
	"log"
	"net"
	"net/http"
	"os"
	"os/signal"
	"strconv"
	"syscall"
	"time"

	"moling/internal/auth"
	"moling/internal/httpapi"
	"moling/internal/store"
)

var buildVersion = "dev"

func checkHealth(addr string) error {
	_, port, err := net.SplitHostPort(addr)
	if err != nil {
		return err
	}
	if _, err := strconv.ParseUint(port, 10, 16); err != nil {
		return err
	}
	client := http.Client{
		Timeout:       3 * time.Second,
		CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse },
	}
	resp, err := client.Get("http://127.0.0.1:" + port + "/healthz")
	if err != nil {
		return err
	}
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		return fmt.Errorf("health check returned %s", resp.Status)
	}
	body, err := io.ReadAll(io.LimitReader(resp.Body, 4097))
	if err != nil {
		return err
	}
	var health struct {
		Status string `json:"status"`
	}
	if len(body) > 4096 || json.Unmarshal(body, &health) != nil || health.Status != "ok" {
		return errors.New("unexpected health check response")
	}
	return nil
}

func env(key, fallback string) string {
	if v := os.Getenv(key); v != "" {
		return v
	}
	return fallback
}

func adminPassword() (auth.Password, error) {
	return auth.ParsePassword(os.Getenv("KB_ADMIN_PASSWORD"), os.Getenv("KB_ADMIN_PASSWORD_HASH"))
}

func validateListenAddr(addr string) error {
	host, port, err := net.SplitHostPort(addr)
	if err != nil {
		return fmt.Errorf("invalid KB_ADDR listen address: %w", err)
	}
	password, err := adminPassword()
	if err != nil {
		return err
	}
	if !password.Required() && host != "localhost" && !net.ParseIP(host).IsLoopback() {
		return fmt.Errorf("KB_ADDR %q rejected: only localhost or a loopback IP is allowed without KB_ADMIN_PASSWORD or KB_ADMIN_PASSWORD_HASH", addr)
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
	version := flag.Bool("version", false, "Print the server build version and exit")
	healthcheck := flag.Bool("healthcheck", false, "Check the local server health and exit")
	flag.Parse()
	if *version {
		fmt.Println("kb", buildVersion)
		return
	}
	addr := env("KB_ADDR", "127.0.0.1:8080")
	if *healthcheck {
		if err := checkHealth(addr); err != nil {
			log.Fatal(err)
		}
		return
	}
	if err := validateListenAddr(addr); err != nil {
		log.Fatal(err)
	}
	password, err := adminPassword()
	if err != nil {
		log.Fatal(err)
	}
	data := env("KB_DATA_DIR", ".kb-data")
	seed, set := os.LookupEnv("KB_SEED_DEMO")
	if set && seed != "true" && seed != "false" {
		log.Fatal("KB_SEED_DEMO must be true or false")
	}
	s, err := store.NewWithSeed(data, env("KB_FIXTURES_DIR", "fixtures"), seed != "false")
	if err != nil {
		log.Fatal(formatStartupError(err))
	}
	tokens, err := auth.Open(data)
	if err != nil {
		log.Fatal(err)
	}
	server := http.Server{
		Addr:              addr,
		Handler:           httpapi.NewVersioned(buildVersion, s, env("KB_WEB_DIST_DIR", "web/dist"), tokens, password),
		ReadHeaderTimeout: 5 * time.Second,
		ReadTimeout:       15 * time.Second,
		WriteTimeout:      30 * time.Second,
		IdleTimeout:       60 * time.Second,
	}
	listener, err := net.Listen("tcp", addr)
	if err != nil {
		log.Fatal(err)
	}
	if !password.Required() && !listener.Addr().(*net.TCPAddr).IP.IsLoopback() {
		listener.Close()
		log.Fatal("refusing non-loopback listener without an admin password")
	}
	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()
	server.BaseContext = func(net.Listener) context.Context { return ctx }
	log.Printf("listening on http://%s", listener.Addr().String())
	result := make(chan error, 1)
	go func() { result <- server.Serve(listener) }()
	select {
	case err := <-result:
		log.Fatal(err)
	case <-ctx.Done():
		shutdown, cancel := context.WithTimeout(context.Background(), 3*time.Second)
		defer cancel()
		if err := server.Shutdown(shutdown); err != nil {
			log.Printf("server shutdown: %v", err)
		}
	}
}
