package httpapi

import (
	"encoding/json"
	"errors"
	"io"
	"log"
	"net/http"
	"strings"
	"time"

	"moling/internal/store"
)

type api struct{ store *store.Store }

func New(s *store.Store, dist string) http.Handler {
	a := api{s}
	mux := http.NewServeMux()
	mux.HandleFunc("GET /healthz", func(w http.ResponseWriter, r *http.Request) {
		send(w, 200, map[string]string{"status": "ok", "mode": "demo-local"})
	})
	mux.HandleFunc("GET /api/docs", a.list)
	mux.HandleFunc("GET /api/docs/{id}", a.read)
	mux.HandleFunc("PUT /api/docs/{id}/human", a.update)
	mux.HandleFunc("GET /", static(dist))
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		for _, part := range strings.Split(r.URL.Path, "/") {
			if part == ".." || part == "." || strings.Contains(part, `\`) {
				fail(w, 400, "路径无效")
				return
			}
		}
		mux.ServeHTTP(w, r)
	})
}

type summary struct {
	DocID     string    `json:"docId"`
	Title     string    `json:"title"`
	Revision  string    `json:"revision"`
	UpdatedAt time.Time `json:"updatedAt"`
	HasPolish bool      `json:"hasPolish"`
}

func (a api) list(w http.ResponseWriter, r *http.Request) {
	var result []summary
	for _, id := range []string{"draft", "sample"} {
		d, err := a.store.Read(id)
		if err != nil {
			respond(w, d, err)
			return
		}
		result = append(result, summary{d.DocID, d.Title, d.Revision, d.UpdatedAt, len(d.Runs) > 0})
	}
	send(w, 200, result)
}

func (a api) read(w http.ResponseWriter, r *http.Request) {
	doc, err := a.store.Read(r.PathValue("id"))
	respond(w, doc, err)
}

func (a api) update(w http.ResponseWriter, r *http.Request) {
	tags := r.Header.Values("If-Match")
	if len(tags) != 1 || tags[0] == "" {
		fail(w, 428, "需要单个 If-Match 版本")
		return
	}
	data, err := io.ReadAll(http.MaxBytesReader(w, r.Body, 2<<20))
	var tooLarge *http.MaxBytesError
	if errors.As(err, &tooLarge) {
		fail(w, 413, "请求体超过 2 MiB")
		return
	}
	if err != nil {
		fail(w, 400, "请求读取失败")
		return
	}
	doc, err := a.store.Update(r.PathValue("id"), tags[0], data)
	respond(w, doc, err)
}

func respond(w http.ResponseWriter, d store.Document, err error) {
	switch err {
	case nil:
		w.Header().Set("ETag", d.ETag())
		send(w, 200, d)
	case store.ErrConflict:
		w.Header().Set("ETag", d.ETag())
		send(w, 412, map[string]string{"error": err.Error(), "revision": d.Revision})
	case store.ErrUnknown:
		fail(w, 404, err.Error())
	case store.ErrInvalid:
		fail(w, 400, err.Error())
	case store.ErrCorrupt:
		fail(w, 500, err.Error())
	default:
		log.Printf("文稿读写失败 %v", err)
		fail(w, 500, "文稿读写失败")
	}
}

func fail(w http.ResponseWriter, status int, message string) {
	send(w, status, map[string]string{"error": message})
}

func send(w http.ResponseWriter, status int, v any) {
	w.Header().Set("Cache-Control", "no-store")
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.WriteHeader(status)
	if err := json.NewEncoder(w).Encode(v); err != nil {
		log.Print(err)
	}
}
