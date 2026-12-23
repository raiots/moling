package main

import (
	"errors"
	"fmt"
	"io"
	"net/url"
	"os"
	"strings"

	"golang.org/x/term"
	"moling/internal/client"
)

type session struct {
	client.Identity
	Profile    string `json:"profile"`
	ConfigPath string `json:"configPath"`
	Server     string `json:"server"`
	Connected  bool   `json:"connected"`
}

func (a arguments) token() (string, error) {
	if a.has("token-stdin") {
		b, err := io.ReadAll(io.LimitReader(os.Stdin, 4097))
		if err != nil {
			return "", err
		}
		if len(b) > 4096 {
			return "", invalid("token input too long")
		}
		return strings.TrimSpace(string(b)), nil
	}
	if s := os.Getenv("MOLING_TOKEN"); s != "" {
		return strings.TrimSpace(s), nil
	}
	fd := int(os.Stdin.Fd())
	if !term.IsTerminal(fd) {
		return "", invalid("use --token-stdin or MOLING_TOKEN for non-interactive login")
	}
	if !a.has("json") {
		fmt.Fprint(os.Stderr, "Token: ")
	}
	b, err := term.ReadPassword(fd)
	if !a.has("json") {
		fmt.Fprintln(os.Stderr)
	}
	return strings.TrimSpace(string(b)), err
}

func (a arguments) connect() (*client.Client, any, error) {
	if a.has("token-stdin") && term.IsTerminal(int(os.Stdin.Fd())) {
		return nil, nil, invalid("--token-stdin requires piped or redirected input; omit --token-stdin for hidden interactive prompt")
	}
	path, err := client.ConfigPath()
	if err != nil {
		return nil, nil, err
	}
	cfg, err := client.Load(path)
	if err != nil {
		return nil, nil, err
	}
	name, p := cfg.Resolve(a.get("profile"), a.get("server"))
	if a.name == "auth logout" {
		if _, ok := cfg.Profiles[name]; !ok {
			return nil, nil, &client.APIError{Status: 404, Hint: "Check the stored profile name."}
		}
		delete(cfg.Profiles, name)
		if cfg.ActiveProfile == name {
			cfg.ActiveProfile = ""
		}
		return nil, object{"profile": name, "loggedOut": true}, cfg.Save(path)
	}
	login := a.name == "auth login"
	if p.Server == "" {
		if login {
			return nil, nil, invalid("auth login requires --server <url>")
		}
		return nil, nil, missingToken()
	}
	p.Server, err = client.NormalizeServer(p.Server)
	if err != nil {
		return nil, nil, invalid(err.Error())
	}
	if login {
		p.Token, err = a.token()
		if err != nil {
			return nil, nil, err
		}
	}
	if strings.ContainsAny(p.Token, "\r\n\t ") {
		return nil, nil, missingToken()
	}
	if p.Token == "" && (login || !a.localOwner(cfg, p)) {
		return nil, nil, missingToken()
	}
	c, err := client.New(p)
	if err != nil {
		return nil, nil, invalid(err.Error())
	}
	if !login && a.name != "auth status" {
		return c, nil, nil
	}
	who, err := c.WhoAmI()
	if err != nil {
		return nil, nil, err
	}
	if who.Actor == "" || who.PrincipalType == "" || who.Scope == "" {
		return nil, nil, errors.New("missing identity in server response")
	}
	if login {
		cfg.Profiles[name] = p
		cfg.ActiveProfile = name
		if err := cfg.Save(path); err != nil {
			return nil, nil, err
		}
	}
	return nil, session{who, name, path, p.Server, true}, nil
}

func missingToken() error {
	return &client.APIError{Status: 401, Hint: "Use moling auth login --server <url> or set MOLING_SERVER and MOLING_TOKEN."}
}

// Only an explicit local URL with no profile may use the demo owner's identity.
func (a arguments) localOwner(cfg client.Config, p client.Profile) bool {
	if !a.has("server") || a.has("profile") || os.Getenv("MOLING_PROFILE") != "" || len(cfg.Profiles) > 0 {
		return false
	}
	u, err := url.Parse(p.Server)
	if err != nil {
		return false
	}
	switch u.Hostname() {
	case "127.0.0.1", "localhost", "::1":
		return true
	}
	return false
}
