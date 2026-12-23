package auth

import (
	"bytes"
	"crypto/rand"
	"crypto/sha256"
	"crypto/subtle"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"regexp"
	"slices"
	"strings"
	"sync"
	"time"
	"unicode/utf8"

	"moling/internal/durable"
)

type Token struct {
	ID            string     `json:"id"`
	Name          string     `json:"name"`
	PrincipalType string     `json:"principalType"`
	Scope         string     `json:"scope"`
	Prefix        string     `json:"prefix"`
	CreatedAt     time.Time  `json:"createdAt"`
	LastUsedAt    *time.Time `json:"lastUsedAt"`
	RevokedAt     *time.Time `json:"revokedAt"`
}

type stored struct {
	Token
	Hash string `json:"hash"`
}

type Store struct {
	mu      sync.Mutex
	path    string
	records []stored
}

var (
	ErrInvalid    = errors.New("invalid token metadata")
	ErrUnknown    = errors.New("unknown token")
	idPattern     = regexp.MustCompile("^[0-9a-f]{32}$")
	prefixPattern = regexp.MustCompile("^mlk_[0-9a-f]{4}$")
)

func valid(name, kind, scope string) bool {
	return strings.TrimSpace(name) != "" && utf8.RuneCountInString(name) <= 100 &&
		(kind == "agent" || kind == "client") && (scope == "read" || scope == "propose" || scope == "write")
}

func Open(dir string) (*Store, error) {
	s := &Store{path: filepath.Join(dir, "tokens.json")}
	info, err := os.Lstat(s.path)
	if errors.Is(err, os.ErrNotExist) {
		return s, nil
	}
	if err != nil {
		return nil, err
	}
	if !info.Mode().IsRegular() {
		return nil, errors.New("expected regular tokens.json")
	}
	data, err := os.ReadFile(s.path)
	if err != nil {
		return nil, err
	}
	dec := json.NewDecoder(bytes.NewReader(data))
	dec.DisallowUnknownFields()
	if !json.Valid(data) || dec.Decode(&s.records) != nil || s.records == nil {
		return nil, errors.New("invalid tokens.json")
	}
	seen := map[string]bool{}
	for _, r := range s.records {
		digest, err := hex.DecodeString(r.Hash)
		if err != nil || len(digest) != sha256.Size || !valid(r.Name, r.PrincipalType, r.Scope) ||
			!idPattern.MatchString(r.ID) || !prefixPattern.MatchString(r.Prefix) || r.CreatedAt.IsZero() ||
			seen[r.ID] || seen[r.Hash] {
			return nil, errors.New("invalid token record in tokens.json")
		}
		seen[r.ID], seen[r.Hash] = true, true
	}
	if err := os.Chmod(s.path, 0600); err != nil {
		return nil, err
	}
	return s, nil
}

func (s *Store) commit(records []stored) error {
	file, err := os.CreateTemp(filepath.Dir(s.path), ".tokens-*")
	if err != nil {
		return err
	}
	defer os.Remove(file.Name())
	err = json.NewEncoder(file).Encode(records)
	if err == nil {
		err = file.Sync()
	}
	closeErr := file.Close()
	if err != nil {
		return err
	}
	if closeErr != nil {
		return closeErr
	}
	if err = os.Rename(file.Name(), s.path); err != nil {
		return err
	}
	s.records = records
	return durable.SyncDir(filepath.Dir(s.path))
}

func randomHex(n int) string {
	buf := make([]byte, n)
	rand.Read(buf)
	return hex.EncodeToString(buf)
}

func digest(secret string) string { return fmt.Sprintf("%x", sha256.Sum256([]byte(secret))) }

func (s *Store) Create(name, kind, scope string) (string, Token, error) {
	name = strings.TrimSpace(name)
	if !valid(name, kind, scope) {
		return "", Token{}, ErrInvalid
	}
	secret := "mlk_" + randomHex(32)
	record := Token{ID: randomHex(16), Name: name, PrincipalType: kind, Scope: scope, Prefix: secret[:8], CreatedAt: time.Now().UTC()}
	s.mu.Lock()
	defer s.mu.Unlock()
	if err := s.commit(append(s.records, stored{record, digest(secret)})); err != nil {
		return "", Token{}, err
	}
	return secret, record, nil
}

func (s *Store) List() []Token {
	s.mu.Lock()
	defer s.mu.Unlock()
	records := make([]Token, len(s.records))
	for i, r := range s.records {
		records[i] = r.Token
	}
	return records
}

func (s *Store) Revoke(id string) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	for i, r := range s.records {
		if r.ID != id {
			continue
		}
		if r.RevokedAt != nil {
			return nil
		}
		records := slices.Clone(s.records)
		now := time.Now().UTC()
		records[i].RevokedAt = &now
		return s.commit(records)
	}
	return ErrUnknown
}

func (s *Store) Active(id string) bool {
	s.mu.Lock()
	defer s.mu.Unlock()
	return slices.ContainsFunc(s.records, func(r stored) bool { return r.ID == id && r.RevokedAt == nil })
}

func (s *Store) Authenticate(secret string) (Token, bool) {
	if len(secret) != 68 || !strings.HasPrefix(secret, "mlk_") {
		return Token{}, false
	}
	hash := digest(secret)
	s.mu.Lock()
	defer s.mu.Unlock()
	for i, r := range s.records {
		if r.RevokedAt != nil || subtle.ConstantTimeCompare([]byte(r.Hash), []byte(hash)) != 1 {
			continue
		}
		records := slices.Clone(s.records)
		now := time.Now().UTC()
		records[i].LastUsedAt = &now
		if s.commit(records) != nil {
			return Token{}, false
		}
		return records[i].Token, true
	}
	return Token{}, false
}
