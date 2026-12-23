package httpapi

import (
	"bytes"
	"encoding/json"
	"net/http"
	"unicode/utf8"

	"moling/internal/store"
)

func strict(data []byte, dst any) (map[string]json.RawMessage, bool) {
	var fields map[string]json.RawMessage
	if !utf8.Valid(data) || json.Unmarshal(data, &fields) != nil || fields == nil {
		return nil, false
	}
	for key, value := range fields {
		if key != "parentId" && bytes.Equal(value, []byte("null")) {
			return nil, false
		}
	}
	decoder := json.NewDecoder(bytes.NewReader(data))
	decoder.DisallowUnknownFields()
	return fields, decoder.Decode(dst) == nil
}

func (a api) create(w http.ResponseWriter, r *http.Request) {
	data, ok := body(w, r)
	if !ok {
		return
	}
	var req store.CreateRequest
	if _, ok := strict(data, &req); !ok {
		fail(w, 400, "新建文稿参数无效")
		return
	}
	p := identity(r)
	if p.Type == "agent" && req.Kind != "memo" {
		fail(w, 403, "Agent 请通过提案或变更单创建文稿")
		return
	}
	doc, err := a.store.CreateAs(p.Actor, req)
	if err != nil {
		respond(w, doc, err)
		return
	}
	a.publish(r, "doc.created", doc)
	w.Header().Set("ETag", doc.ETag())
	send(w, http.StatusCreated, doc)
}

func (a api) action(w http.ResponseWriter, r *http.Request) {
	tag := condition(w, r)
	if tag == "" {
		return
	}
	data, ok := body(w, r)
	if !ok {
		return
	}
	if len(data) == 0 {
		data = []byte("{}")
	}
	id := r.PathValue("id")
	var d store.Document
	var err error
	var event string
	actor := identity(r).Actor
	switch r.Pattern {
	case "POST /api/docs/{id}/move":
		event = "doc.moved"
		var req struct {
			ParentID *string `json:"parentId"`
			Index    *int    `json:"index"`
		}
		if fields, ok := strict(data, &req); !ok || fields["parentId"] == nil || req.Index == nil {
			fail(w, 400, "请指定目标父页面和位置")
			return
		}
		d, err = a.store.Move(id, tag, req.ParentID, *req.Index)
	case "POST /api/docs/{id}/approve":
		event = "doc.approved"
		var req struct {
			ParentID *string `json:"parentId"`
		}
		fields, ok := strict(data, &req)
		if !ok || len(fields) > 0 && fields["parentId"] == nil {
			fail(w, 400, "确认参数无效")
			return
		}
		if len(fields) == 0 {
			d, err = a.store.ApproveAs(actor, id, tag)
		} else {
			d, err = a.store.ApproveAs(actor, id, tag, req.ParentID)
		}
	case "POST /api/docs/{id}/archive":
		event = "doc.archived"
		if _, ok := strict(data, &struct{}{}); !ok {
			fail(w, 400, "归档参数无效")
			return
		}
		d, err = a.store.ArchiveAs(actor, id, tag)
	}
	if err == nil {
		a.publish(r, event, d)
	}
	respond(w, d, err)
}
