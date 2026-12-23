package httpapi

import (
	"errors"
	"net/http"
	"path"
	"time"

	"moling/internal/store"
)

func (a api) listChanges(w http.ResponseWriter, r *http.Request) {
	q := r.URL.Query()
	list, err := a.store.ChangeSets(q.Get("status"), q.Get("view") == "summary")
	if err != nil {
		respond(w, store.Document{}, err)
		return
	}
	send(w, 200, list)
}

func (a api) createChange(w http.ResponseWriter, r *http.Request) {
	dry, ok := dryRun(w, r)
	if !ok {
		return
	}
	var req store.ChangeRequest
	if !parameters(w, r, &req) {
		return
	}
	c, err := a.store.CreateChangeSet(identity(r).Actor, req, dry)
	if err != nil {
		respond(w, store.Document{}, err)
		return
	}
	if dry {
		send(w, 200, c)
		return
	}
	a.publishChange(r, c, "created")
	send(w, 201, c)
}

func (a api) reviewChange(w http.ResponseWriter, r *http.Request) {
	data, ok := body(w, r)
	if !ok {
		return
	}
	if _, ok := strict(data, &struct{}{}); len(data) > 0 && !ok {
		fail(w, 400, "审批参数无效")
		return
	}
	tag := ""
	if len(r.Header.Values("If-Match")) > 0 {
		tag = condition(w, r)
		if tag == "" {
			return
		}
	}
	c, err := a.store.ReviewChangeSet(r.PathValue("id"), path.Base(r.URL.Path), identity(r).Actor, tag)
	var conflict store.ChangeConflict
	switch {
	case errors.Is(err, store.ErrForbidden):
		fail(w, 403, "没有处理此变更单的权限")
	case errors.As(err, &conflict):
		send(w, 412, map[string]string{"error": "文稿已变更，无法回滚", "docId": conflict.DocID})
	case errors.Is(err, store.ErrConflict):
		fail(w, 412, "目录已变更，请核对后重新批准")
	case err != nil:
		respond(w, store.Document{}, err)
	default:
		a.publishChange(r, c, c.Status)
		send(w, 200, c)
	}
}

func (a api) publishChange(r *http.Request, c store.ChangeSet, status string) {
	_, version, _ := a.store.List()
	a.events.publish(Event{Type: "changeset." + status, ChangeSetID: c.ID, CatalogVersion: version, Actor: identity(r).Actor, At: time.Now().UTC()})
}
