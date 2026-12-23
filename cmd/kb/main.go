package main

import (
	"log"
	"net"
	"net/http"
	"os"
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

func main() {
	addr := env("KB_ADDR", "127.0.0.1:8080")
	host, _, err := net.SplitHostPort(addr)
	if err != nil {
		log.Fatal(err)
	}
	if !net.ParseIP(host).IsLoopback() && host != "localhost" {
		log.Print("警告：演示服务未鉴权，绑定非回环地址可能暴露文稿，请勿公开部署")
	}
	s, err := store.New(env("KB_DATA_DIR", ".kb-data"), env("KB_FIXTURES_DIR", "fixtures"))
	if err != nil {
		log.Fatal(err)
	}
	server := http.Server{
		Addr:              addr,
		Handler:           httpapi.New(s, env("KB_WEB_DIST_DIR", "web/dist")),
		ReadHeaderTimeout: 5 * time.Second,
		ReadTimeout:       15 * time.Second,
		WriteTimeout:      30 * time.Second,
		IdleTimeout:       60 * time.Second,
	}
	log.Printf("本地演示 http://%s", addr)
	log.Fatal(server.ListenAndServe())
}
