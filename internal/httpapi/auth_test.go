package httpapi

import (
	"bufio"
	"context"
	"encoding/json"
	"io"
	"net"
	"net/http"
	"net/http/cookiejar"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"moling/internal/auth"
	"moling/internal/store"
)

func authenticatedServer(t *testing.T, password string) (server, *api) {
	t.Helper()
	dir := t.TempDir()
	s, err := store.New(dir, "../../fixtures")
	if err != nil {
		t.Fatal(err)
	}
	tokens, err := auth.Open(dir)
	if err != nil {
		t.Fatal(err)
	}
	pw, err := auth.ParsePassword(password, "")
	if err != nil {
		t.Fatal(err)
	}
	a := newAPI(s, tokens, pw)
	ts := httptest.NewUnstartedServer(a.routes(t.TempDir()))
	ts.Config.WriteTimeout = 150 * time.Millisecond
	ts.Start()
	t.Cleanup(ts.Close)
	return server{ts.URL, dir}, a
}

func (s server) call(t *testing.T, c *http.Client, method, path, token, body string, status int) ([]byte, http.Header) {
	t.Helper()
	req, err := http.NewRequestWithContext(t.Context(), method, s.url+path, strings.NewReader(body))
	if err != nil {
		t.Fatal(err)
	}
	req.Header.Set("If-Match", v1)
	if token != "" {
		req.Header.Set("Authorization", "Bearer "+token)
	}
	res, err := c.Do(req)
	if err != nil {
		t.Fatal(err)
	}
	defer res.Body.Close()
	data, err := io.ReadAll(res.Body)
	if err != nil || res.StatusCode != status {
		t.Fatalf("%s %s: expected %d, got %d (%v)", method, path, status, res.StatusCode, err)
	}
	return data, res.Header
}

func TestPasswordLogin(t *testing.T) {
	s, _ := authenticatedServer(t, "test-password")
	jar, _ := cookiejar.New(nil)
	c := &http.Client{Jar: jar}
	for _, path := range []string{docs, "/api/search", "/api/tokens", "/api/events", "/api/auth/whoami", "/api/unknown"} {
		s.call(t, c, "GET", path, "", "", 401)
	}
	session, _ := s.call(t, c, "GET", "/api/auth/session", "", "", 200)
	if !strings.Contains(string(session), `"authenticated":false`) || !strings.Contains(string(session), `"authRequired":true`) {
		t.Fatal(string(session))
	}
	s.call(t, c, "POST", "/api/auth/login", "", `{"password":"bad"}`, 401)
	_, h := s.call(t, c, "POST", "/api/auth/login", "", `{"password":"test-password"}`, 200)
	for _, part := range []string{"kb_session=", "HttpOnly", "SameSite=Lax", "Path=/"} {
		if !strings.Contains(h.Get("Set-Cookie"), part) {
			t.Fatal("missing cookie property", part)
		}
	}
	s.call(t, c, "GET", docs, "", "", 200)
	s.call(t, c, "GET", docs, "bad", "", 401)
	s.call(t, c, "POST", "/api/auth/logout", "", "", 200)
	s.call(t, c, "GET", docs, "", "", 401)
	req, _ := http.NewRequest("GET", s.url+docs, nil)
	req.Header.Set("Cookie", strings.Split(h.Get("Set-Cookie"), ";")[0])
	res, err := c.Do(req)
	if err != nil {
		t.Fatal(err)
	}
	res.Body.Close()
	if res.StatusCode != 401 {
		t.Fatal("replayed logged out session")
	}
}

func TestBearerAuthorization(t *testing.T) {
	s := start(t)
	c := http.DefaultClient
	for _, path := range []string{docs, "/api/auth/session", "/healthz", "/"} {
		s.call(t, c, "GET", path, "bad", "", 401)
	}
	for _, value := range []string{`{"name":"n","scope":"read","principalType":""}`, `{"name":"n","scope":"admin"}`, `{"name":"n","scope":"write","principalType":"owner"}`} {
		s.call(t, c, "POST", "/api/tokens", "", value, 400)
	}
	for _, kind := range []string{"agent", "client"} {
		for _, scope := range []string{"read", "propose", "write"} {
			input := `{"name":"test","scope":"` + scope + `"}`
			if kind == "client" {
				input = `{"principalType":"client",` + input[1:]
			}
			data, _ := s.call(t, c, "POST", "/api/tokens", "", input, 201)
			var created struct {
				Token  string
				Record auth.Token
			}
			if json.Unmarshal(data, &created) != nil || created.Token == "" || created.Record.PrincipalType != kind {
				t.Fatal("incorrect token response")
			}
			key, id := created.Token, created.Record.ID
			actor := "agent:" + id
			if kind == "client" {
				actor = "human:client:" + id
			}
			me, _ := s.call(t, c, "GET", "/api/auth/whoami", key, "", 200)
			if !strings.Contains(string(me), actor) || !strings.Contains(string(me), `"scope":"`+scope+`"`) {
				t.Fatal(string(me))
			}
			s.call(t, c, "GET", docs, key, "", 200)
			s.call(t, c, "GET", "/api/search?q=test", key, "", 200)
			s.call(t, c, "GET", "/api/docs/tokens", key, "", 404)
			s.call(t, c, "GET", "/api/tokens", key, "", 403)
			s.call(t, c, "POST", "/api/tokens", key, input, 403)
			revoke := "/api/tokens/" + id + "/revoke"
			s.call(t, c, "POST", revoke, key, "", 403)
			if kind == "agent" || scope != "write" {
				s.call(t, c, "PUT", human, key, payload, 403)
				for _, path := range []string{docs, sample + "/move", inbox + "/approve", sample + "/archive"} {
					s.call(t, c, "POST", path, key, `{"kind":"doc"}`, 403)
				}
			} else {
				s.call(t, c, "POST", inbox+"/approve", key, "{}", 200)
				log, err := os.ReadFile(filepath.Join(s.data, "approvals.jsonl"))
				if err != nil || !strings.Contains(string(log), actor) {
					t.Fatal("missing client audit", err)
				}
			}
			if kind == "agent" && scope == "write" {
				memo, _ := s.call(t, c, "POST", docs, key, `{"kind":"memo","title":"AI"}`, 201)
				if !strings.Contains(string(memo), actor) || !strings.Contains(string(memo), `"authorship":"ai"`) {
					t.Fatal("incorrect memo authorship")
				}
			}
			records, _ := s.call(t, c, "GET", "/api/tokens", "", "", 200)
			if strings.Contains(string(records), key) || strings.Contains(string(records), "hash") {
				t.Fatal("token list leaks credentials")
			}
			s.call(t, c, "POST", revoke, "", "", 200)
			s.call(t, c, "GET", docs, key, "", 401)
		}
	}
}

func TestEventStream(t *testing.T) {
	s, a := authenticatedServer(t, "")
	ctx, cancel := context.WithTimeout(t.Context(), 3*time.Second)
	defer cancel()
	req, _ := http.NewRequestWithContext(ctx, "GET", s.url+"/api/events", nil)
	res, err := http.DefaultClient.Do(req)
	if err != nil {
		t.Fatal(err)
	}
	defer res.Body.Close()
	scanner := bufio.NewScanner(res.Body)
	next := func() string {
		for scanner.Scan() {
			if value, ok := strings.CutPrefix(scanner.Text(), "data: "); ok {
				return value
			}
		}
		t.Fatal("stream closed before event", scanner.Err())
		return ""
	}
	if !strings.Contains(next(), "connected") {
		t.Fatal("missing connection event")
	}
	time.Sleep(200 * time.Millisecond)
	s.request(t, "PUT", human, v1, payload, 200)
	var event Event
	if json.Unmarshal([]byte(next()), &event) != nil || event.Type != "doc.updated" || event.DocID != "sample" || event.Revision != "rev-2" || event.CatalogVersion == "" || event.Actor != "human:owner" || event.At.IsZero() {
		t.Fatal(event)
	}
	if json.Unmarshal([]byte(next()), &event) != nil || event.Type != "catalog.updated" {
		t.Fatal("missing catalog notification")
	}
	a.events.publish(Event{Type: "run.created", DocID: "sample", Revision: "rev-2", At: time.Now().UTC()})
	if json.Unmarshal([]byte(next()), &event) != nil || event.Type != "run.created" {
		t.Fatal("missing polish notification")
	}
	cancel()
	waitForUnsubscribe(t, a, time.Second)
}

func TestSlowEventReaderTimesOut(t *testing.T) {
	s, a := authenticatedServer(t, "")
	addr := strings.TrimPrefix(s.url, "http://")
	conn, err := net.DialTimeout("tcp", addr, time.Second)
	if err != nil {
		t.Fatal(err)
	}
	defer conn.Close()
	if err := conn.(*net.TCPConn).SetReadBuffer(4096); err != nil {
		t.Fatal(err)
	}
	if err := conn.SetDeadline(time.Now().Add(20 * time.Second)); err != nil {
		t.Fatal(err)
	}
	if _, err := io.WriteString(conn, "GET /api/events HTTP/1.1\r\nHost: "+addr+"\r\n\r\n"); err != nil {
		t.Fatal(err)
	}
	res, err := http.ReadResponse(bufio.NewReader(conn), nil)
	if err != nil {
		t.Fatal(err)
	}
	if res.StatusCode != http.StatusOK {
		t.Fatalf("unexpected stream status %d", res.StatusCode)
	}
	// Keep the socket open without draining a frame larger than the TCP send buffer.
	a.events.publish(Event{Type: "doc.updated", DocID: strings.Repeat("x", 8<<20)})
	waitForUnsubscribe(t, a, 15*time.Second)
}

func waitForUnsubscribe(t *testing.T, a *api, timeout time.Duration) {
	t.Helper()
	deadline := time.Now().Add(timeout)
	for {
		a.events.mu.Lock()
		n := len(a.events.subscribers)
		a.events.mu.Unlock()
		if n == 0 {
			break
		}
		if time.Now().After(deadline) {
			t.Fatal("subscriber leaked")
		}
		time.Sleep(10 * time.Millisecond)
	}
}
