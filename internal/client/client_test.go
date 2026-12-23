package client

import (
	"errors"
	"net/http/httptest"
	"path/filepath"
	"testing"

	"moling/internal/auth"
	"moling/internal/httpapi"
	"moling/internal/store"
)

func TestConfigAndProfiles(t *testing.T) {
	home := t.TempDir()
	t.Setenv("HOME", home)
	t.Setenv("MOLING_CONFIG", "")
	t.Setenv("XDG_CONFIG_HOME", "")
	path, err := ConfigPath()
	if err != nil || path != filepath.Join(home, ".config", "moling", "config.json") {
		t.Fatal(path, err)
	}
	t.Setenv("XDG_CONFIG_HOME", home)
	path, err = ConfigPath()
	if err != nil || path != filepath.Join(home, "moling", "config.json") {
		t.Fatal(path, err)
	}
	cfg := Config{ActiveProfile: "primary", Profiles: map[string]Profile{"primary": {"http://localhost", "one"}, "other": {"https://localhost", "two"}}}
	if err := cfg.Save(path); err != nil {
		t.Fatal(err)
	}
	loaded, err := Load(path)
	if err != nil {
		t.Fatal(err)
	}
	t.Setenv("MOLING_PROFILE", "other")
	t.Setenv("MOLING_SERVER", "")
	t.Setenv("MOLING_TOKEN", "")
	name, p := loaded.Resolve("", "")
	if name != "other" || p.Token != "two" {
		t.Fatal("missing profile")
	}
	t.Setenv("MOLING_SERVER", "http://localhost:8888")
	if _, changed := loaded.Resolve("", ""); changed.Token != "" {
		t.Fatal("saved credential forwarded to another server")
	}
	t.Setenv("MOLING_TOKEN", "env")
	name, p = loaded.Resolve("primary", "http://localhost:9999")
	if name != "primary" || p.Token != "env" || p.Server != "http://localhost:9999" {
		t.Fatal("wrong override priority")
	}
}

func TestClientAuthorizationAndConflict(t *testing.T) {
	for _, server := range []string{"ftp://host", "http://", "http://user:password@host", "https://example.org/?x=1", "local"} {
		if _, err := New(Profile{Server: server}); err == nil {
			t.Fatal("invalid server accepted")
		}
	}
	dir := t.TempDir()
	db, err := store.New(dir, "../../fixtures")
	if err != nil {
		t.Fatal(err)
	}
	tokens, err := auth.Open(dir)
	if err != nil {
		t.Fatal(err)
	}
	token, _, err := tokens.Create("test", "agent", "write")
	if err != nil {
		t.Fatal(err)
	}
	ts := httptest.NewServer(httpapi.New(db, t.TempDir(), tokens, auth.Password{}))
	defer ts.Close()
	c, err := New(Profile{ts.URL + "/", token})
	if err != nil {
		t.Fatal(err)
	}
	who, err := c.WhoAmI()
	if err != nil || who.PrincipalType != "agent" {
		t.Fatal(who, err)
	}
	_, version, err := c.ListDocs()
	if err != nil || version == "" {
		t.Fatal(version, err)
	}
	cr, err := c.CreateChangeSet(ChangeRequest{Title: "Move", Operations: []Operation{{Op: "move", DocID: "draft", ParentID: new("sample")}}}, false)
	if err != nil {
		t.Fatal(err)
	}
	owner, err := New(Profile{Server: ts.URL})
	if err != nil {
		t.Fatal(err)
	}
	_, err = owner.ReviewChangeSet(cr.ID, "approve", "stale")
	var api *APIError
	if !errors.As(err, &api) || api.Status != 412 || api.Hint == "" {
		t.Fatal(err)
	}
	if _, err = owner.ReviewChangeSet(cr.ID, "approve", version); err != nil {
		t.Fatal(err)
	}
	if _, err = owner.ReviewChangeSet(cr.ID, "revert", ""); err != nil {
		t.Fatal(err)
	}
}
