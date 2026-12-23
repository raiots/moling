package auth

import (
	"crypto/sha256"
	"crypto/subtle"
	"encoding/hex"
	"errors"
	"maps"
	"strings"
	"sync"
	"time"
)

type Password struct{ hash []byte }

func ParsePassword(plain, encoded string) (Password, error) {
	if encoded != "" {
		hash, err := hex.DecodeString(strings.TrimPrefix(encoded, "sha256:"))
		if plain != "" || !strings.HasPrefix(encoded, "sha256:") || err != nil || len(hash) != sha256.Size {
			return Password{}, errors.New("set only KB_ADMIN_PASSWORD_HASH in sha256:<64 hex digits> format or KB_ADMIN_PASSWORD")
		}
		empty := sha256.Sum256(nil)
		if subtle.ConstantTimeCompare(hash, empty[:]) == 1 {
			return Password{}, errors.New("admin password must not be empty")
		}
		return Password{hash}, nil
	}
	if plain == "" {
		return Password{}, nil
	}
	if strings.TrimSpace(plain) == "" {
		return Password{}, errors.New("KB_ADMIN_PASSWORD must not be blank")
	}
	h := sha256.Sum256([]byte(plain))
	return Password{h[:]}, nil
}

func (p Password) Required() bool { return len(p.hash) != 0 }
func (p Password) Check(plain string) bool {
	if strings.TrimSpace(plain) == "" {
		return false
	}
	h := sha256.Sum256([]byte(plain))
	return subtle.ConstantTimeCompare(h[:], p.hash) == 1
}

const SessionTTL = 12 * time.Hour

type Sessions struct {
	mu      sync.Mutex
	expires map[string]time.Time
}

func NewSessions() *Sessions { return &Sessions{expires: make(map[string]time.Time)} }

func (s *Sessions) Issue(now time.Time) string {
	key := randomHex(32)
	s.mu.Lock()
	defer s.mu.Unlock()
	maps.DeleteFunc(s.expires, func(_ string, expires time.Time) bool { return !now.Before(expires) })
	s.expires[digest(key)] = now.Add(SessionTTL)
	return key
}

func (s *Sessions) Valid(key string, now time.Time) bool {
	s.mu.Lock()
	defer s.mu.Unlock()
	return now.Before(s.expires[digest(key)])
}

func (s *Sessions) Revoke(key string) {
	s.mu.Lock()
	defer s.mu.Unlock()
	delete(s.expires, digest(key))
}
