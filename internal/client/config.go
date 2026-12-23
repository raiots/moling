package client

import (
	"encoding/json"
	"errors"
	"os"
	"path/filepath"
	"strings"

	"moling/internal/durable"
)

type Profile struct {
	Server string `json:"server"`
	Token  string `json:"token"`
}

type Config struct {
	ActiveProfile string             `json:"activeProfile"`
	Profiles      map[string]Profile `json:"profiles"`
}

func ConfigPath() (string, error) {
	if path := os.Getenv("MOLING_CONFIG"); path != "" {
		return filepath.Abs(path)
	}
	dir := os.Getenv("XDG_CONFIG_HOME")
	if dir == "" {
		home, err := os.UserHomeDir()
		if err != nil {
			return "", err
		}
		dir = filepath.Join(home, ".config")
	}
	return filepath.Abs(filepath.Join(dir, "moling", "config.json"))
}

func Load(path string) (Config, error) {
	var cfg Config
	data, err := os.ReadFile(path)
	if errors.Is(err, os.ErrNotExist) {
		return Config{Profiles: map[string]Profile{}}, nil
	}
	if err != nil {
		return cfg, err
	}
	if json.Unmarshal(data, &cfg) != nil || cfg.Profiles == nil {
		return Config{}, errors.New("invalid Moling configuration")
	}
	return cfg, nil
}

func (cfg Config) Save(path string) error {
	dir := filepath.Dir(path)
	if err := os.MkdirAll(dir, 0700); err != nil {
		return err
	}
	f, err := os.CreateTemp(dir, ".moling-*")
	if err != nil {
		return err
	}
	defer os.Remove(f.Name())
	if err = f.Chmod(0600); err == nil {
		err = json.NewEncoder(f).Encode(cfg)
	}
	if err == nil {
		err = f.Sync()
	}
	if err = errors.Join(err, f.Close()); err != nil {
		return err
	}
	if err = os.Rename(f.Name(), path); err != nil {
		return err
	}
	return durable.SyncDir(dir)
}

func (cfg Config) Resolve(name, server string) (string, Profile) {
	if name == "" {
		name = os.Getenv("MOLING_PROFILE")
	}
	if name == "" {
		name = cfg.ActiveProfile
	}
	if name == "" {
		name = "default"
	}
	p := cfg.Profiles[name]
	if server == "" {
		server = os.Getenv("MOLING_SERVER")
	}
	if server != "" {
		if strings.TrimRight(server, "/") != strings.TrimRight(p.Server, "/") {
			p.Token = ""
		}
		p.Server = server
	}
	if token := os.Getenv("MOLING_TOKEN"); token != "" {
		p.Token = token
	}
	return name, p
}
