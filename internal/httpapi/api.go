package httpapi

import (
	"encoding/json"
	"errors"
	"io"
	"log"
	"net/http"
	"strings"

	"moling/internal/auth"
	"moling/internal/store"
)

type api struct {
	version  string
	store    *store.Store
	tokens   *auth.Store
	password auth.Password
	sessions *auth.Sessions
	events   *broker
}

func New(s *store.Store, dist string, tokens *auth.Store, password auth.Password) http.Handler {
	return NewVersioned("dev", s, dist, tokens, password)
}

func NewVersioned(version string, s *store.Store, dist string, tokens *auth.Store, password auth.Password) http.Handler {
	a := newAPI(s, tokens, password)
	a.version = version
	return a.routes(dist)
}

func newAPI(s *store.Store, tokens *auth.Store, password auth.Password) *api {
	return &api{
		version: "dev",
		store:   s, tokens: tokens, password: password,
		sessions: auth.NewSessions(),
		events:   &broker{subscribers: make(map[chan Event]struct{})},
	}
}

func (a *api) routes(dist string) http.Handler {
	mux := http.NewServeMux()
	mux.HandleFunc("GET /healthz", func(w http.ResponseWriter, r *http.Request) {
		send(w, 200, map[string]any{"status": "ok", "mode": "demo-local", "buildVersion": a.version, "seedDemo": a.store.SeedDemo(), "authRequired": a.password.Required()})
	})
	mux.HandleFunc("GET /api/auth/session", a.session)
	mux.HandleFunc("GET /api/auth/whoami", a.whoami)
	mux.HandleFunc("POST /api/auth/login", a.login)
	mux.HandleFunc("POST /api/auth/logout", a.logout)
	mux.HandleFunc("GET /api/tokens", func(w http.ResponseWriter, r *http.Request) { send(w, 200, a.tokens.List()) })
	mux.HandleFunc("POST /api/tokens", a.createToken)
	mux.HandleFunc("POST /api/tokens/{id}/revoke", a.revokeToken)
	mux.HandleFunc("GET /api/events", a.stream)
	mux.HandleFunc("GET /api/docs", a.list)
	mux.HandleFunc("GET /api/search", a.search)
	mux.HandleFunc("GET /api/docs/{id}", a.read)
	mux.HandleFunc("POST /api/docs", a.create)
	mux.HandleFunc("POST /api/proposals", a.propose)
	mux.HandleFunc("GET /api/changesets", a.listChanges)
	mux.HandleFunc("POST /api/changesets", a.createChange)
	mux.HandleFunc("POST /api/changesets/{id}/approve", a.reviewChange)
	mux.HandleFunc("POST /api/changesets/{id}/dismiss", a.reviewChange)
	mux.HandleFunc("POST /api/changesets/{id}/revert", a.reviewChange)
	mux.HandleFunc("GET /api/docs/{id}/merged", a.merged)
	mux.HandleFunc("GET /api/docs/{id}/paragraphs", a.paragraphs)
	mux.HandleFunc("PATCH /api/docs/{id}/blocks", a.patch)
	mux.HandleFunc("POST /api/docs/{id}/runs", a.run)
	mux.HandleFunc("POST /api/docs/{id}/move", a.action)
	mux.HandleFunc("POST /api/docs/{id}/approve", a.action)
	mux.HandleFunc("POST /api/docs/{id}/archive", a.action)
	mux.HandleFunc("PUT /api/docs/{id}/human", a.update)
	mux.HandleFunc("GET /", static(dist))
	return a.authorize(mux, http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		for _, part := range strings.Split(r.URL.Path, "/") {
			if part == ".." || part == "." || strings.Contains(part, `\`) {
				fail(w, 400, "路径无效")
				return
			}
		}
		mux.ServeHTTP(w, r)
	}))
}

func (a api) list(w http.ResponseWriter, r *http.Request) {
	list, version, err := a.store.List()
	if err != nil {
		respond(w, store.Document{}, err)
		return
	}
	w.Header().Set("ETag", `"`+version+`"`)
	send(w, 200, list)
}

func (a api) read(w http.ResponseWriter, r *http.Request) {
	doc, err := a.store.Read(r.PathValue("id"))
	respond(w, doc, err)
}

func condition(w http.ResponseWriter, r *http.Request) string {
	tags := r.Header.Values("If-Match")
	if len(tags) != 1 || tags[0] == "" {
		fail(w, 428, "需要单个 If-Match 版本")
		return ""
	}
	return tags[0]
}

func body(w http.ResponseWriter, r *http.Request) ([]byte, bool) {
	data, err := io.ReadAll(http.MaxBytesReader(w, r.Body, store.MaxHumanUpdateBytes))
	var tooLarge *http.MaxBytesError
	if errors.As(err, &tooLarge) {
		fail(w, 413, "请求体超过 2 MiB")
		return nil, false
	}
	if err != nil {
		fail(w, 400, "请求读取失败")
		return nil, false
	}
	return data, true
}

func (a api) update(w http.ResponseWriter, r *http.Request) {
	tag := condition(w, r)
	if tag == "" {
		return
	}
	data, ok := body(w, r)
	if !ok {
		return
	}
	doc, err := a.store.Update(r.PathValue("id"), tag, data)
	if err == nil {
		a.publish(r, "doc.updated", doc)
	}
	respond(w, doc, err)
}

func respond(w http.ResponseWriter, d store.Document, err error) {
	switch {
	case err == nil:
		w.Header().Set("ETag", d.ETag())
		send(w, 200, d.ClientSnapshot())
	case errors.Is(err, store.ErrConflict):
		w.Header().Set("ETag", d.ETag())
		send(w, 412, map[string]string{"error": err.Error(), "revision": d.Revision})
	case errors.Is(err, store.ErrUnknown):
		fail(w, 404, err.Error())
	case errors.Is(err, store.ErrInvalid):
		fail(w, 400, err.Error())
	case errors.Is(err, store.ErrTooLarge):
		fail(w, http.StatusRequestEntityTooLarge, err.Error())
	case errors.Is(err, store.ErrCorrupt):
		fail(w, 500, err.Error())
	default:
		log.Printf("document I/O failed: %v", err)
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
