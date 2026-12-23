package httpapi

import (
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"sync"
	"time"

	"moling/internal/store"
)

type Event struct {
	ChangeSetID    string    `json:"changeSetId,omitempty"`
	Type           string    `json:"type"`
	DocID          string    `json:"docId"`
	Revision       string    `json:"revision"`
	CatalogVersion string    `json:"catalogVersion"`
	Actor          string    `json:"actor"`
	At             time.Time `json:"at"`
}

type broker struct {
	mu          sync.Mutex
	subscribers map[chan Event]struct{}
}

func (b *broker) subscribe() (chan Event, func()) {
	ch := make(chan Event, 32)
	b.mu.Lock()
	b.subscribers[ch] = struct{}{}
	b.mu.Unlock()
	return ch, func() {
		b.mu.Lock()
		defer b.mu.Unlock()
		delete(b.subscribers, ch)
	}
}

func (b *broker) publish(event Event) {
	b.mu.Lock()
	defer b.mu.Unlock()
	for ch := range b.subscribers {
		select {
		case ch <- event:
		default:
			// A reconnect triggers a full catch-up without blocking mutations.
			delete(b.subscribers, ch)
			close(ch)
		}
	}
}

func (a *api) publish(r *http.Request, kind string, d store.Document) {
	_, version, _ := a.store.List()
	event := Event{Type: kind, DocID: d.DocID, Revision: d.Revision, CatalogVersion: version, Actor: identity(r).Actor, At: time.Now().UTC()}
	a.events.publish(event)
	if kind != "catalog.updated" && kind != "run.created" {
		event.Type = "catalog.updated"
		a.events.publish(event)
	}
}

func (a *api) stream(w http.ResponseWriter, r *http.Request) {
	if r.Method == "HEAD" {
		w.WriteHeader(200)
		return
	}
	controller := http.NewResponseController(w)
	w.Header().Set("Content-Type", "text/event-stream")
	w.Header().Set("Cache-Control", "no-store")
	w.Header().Set("X-Accel-Buffering", "no")
	ch, unsubscribe := a.events.subscribe()
	defer unsubscribe()
	write := func(frame string) bool {
		if err := controller.SetWriteDeadline(time.Now().Add(10 * time.Second)); err != nil {
			return false
		}
		if _, err := io.WriteString(w, frame); err != nil || controller.Flush() != nil {
			return false
		}
		return controller.SetWriteDeadline(time.Time{}) == nil
	}
	sendEvent := func(event Event) bool {
		data, err := json.Marshal(event)
		if err != nil {
			return false
		}
		return write(fmt.Sprintf("event: %s\ndata: %s\n\n", event.Type, data))
	}
	if !sendEvent(Event{Type: "connected", At: time.Now().UTC()}) {
		return
	}
	p := identity(r)
	valid := func() bool {
		if p.TokenID != "" {
			return a.tokens.Active(p.TokenID)
		}
		return !a.password.Required() || a.sessions.Valid(sessionID(r), time.Now())
	}
	ticker := time.NewTicker(15 * time.Second)
	defer ticker.Stop()
	for {
		select {
		case <-r.Context().Done():
			return
		case event, ok := <-ch:
			if !ok || !valid() || !sendEvent(event) {
				return
			}
		case <-ticker.C:
			if !valid() || !write(": ping\n\n") {
				return
			}
		}
	}
}
