package httpapi

import (
	"errors"
	"net/http"

	"moling/internal/store"
)

func parameters(w http.ResponseWriter, r *http.Request, req any) bool {
	data, ok := body(w, r)
	if !ok {
		return false
	}
	if _, ok := strict(data, req); !ok {
		fail(w, 400, "请求参数无效")
		return false
	}
	return true
}

func dryRun(w http.ResponseWriter, r *http.Request) (bool, bool) {
	query := r.URL.Query()
	if len(query) == 0 && r.URL.RawQuery == "" {
		return false, true
	}
	if len(query) != 1 || len(query["dryRun"]) != 1 || query.Get("dryRun") != "1" {
		fail(w, 400, "预览参数无效")
		return false, false
	}
	return true, true
}

func (a api) propose(w http.ResponseWriter, r *http.Request) {
	var req store.ProposalRequest
	if !parameters(w, r, &req) {
		return
	}
	d, err := a.store.Propose(identity(r).Actor, req)
	if err != nil {
		respond(w, d, err)
		return
	}
	a.publish(r, "doc.created", d)
	w.Header().Set("ETag", d.ETag())
	send(w, 201, d)
}

func (a api) merged(w http.ResponseWriter, r *http.Request) {
	d, err := a.store.Read(r.PathValue("id"))
	if err != nil {
		respond(w, d, err)
		return
	}
	send(w, 200, map[string]string{"docId": d.DocID, "revision": d.Revision, "mergedMarkdown": d.MergedMarkdown()})
}

func (a api) paragraphs(w http.ResponseWriter, r *http.Request) {
	d, err := a.store.Read(r.PathValue("id"))
	if err != nil {
		respond(w, d, err)
		return
	}
	if identity(r).Type != "agent" || !d.AllowsAgentPatch() {
		d = d.ClientSnapshot()
	}
	w.Header().Set("ETag", d.ETag())
	send(w, 200, map[string]any{"docId": d.DocID, "revision": d.Revision, "kind": d.Kind, "title": d.Title, "authorship": d.Authorship, "reviewStatus": d.ReviewStatus, "blocks": d.Blocks()})
}

func blockError(w http.ResponseWriter, d store.Document, err error) {
	var conflict store.BlockConflict
	if errors.As(err, &conflict) {
		w.Header().Set("ETag", d.ETag())
		send(w, 412, map[string]string{"error": "段落已变更，请重新读取", "revision": d.Revision, "blockId": conflict.BlockID, "digest": conflict.Digest})
		return
	}
	if errors.Is(err, store.ErrForbidden) {
		fail(w, 403, "请通过 POST /api/docs/"+d.DocID+"/runs 提交润色建议")
		return
	}
	respond(w, d, err)
}

func (a api) run(w http.ResponseWriter, r *http.Request) {
	var req store.RunRequest
	if !parameters(w, r, &req) {
		return
	}
	d, err := a.store.AppendRun(r.PathValue("id"), identity(r).Actor, req)
	if err != nil {
		blockError(w, d, err)
		return
	}
	a.publish(r, "run.created", d)
	w.Header().Set("ETag", d.ETag())
	send(w, 201, d.Runs[len(d.Runs)-1])
}

func (a api) patch(w http.ResponseWriter, r *http.Request) {
	id, agent := r.PathValue("id"), identity(r).Type == "agent"
	if agent {
		d, err := a.store.Read(id)
		if err != nil {
			respond(w, d, err)
			return
		}
		if !d.AllowsAgentPatch() {
			blockError(w, d, store.ErrForbidden)
			return
		}
	}
	tag := condition(w, r)
	if tag == "" {
		return
	}
	dry, ok := dryRun(w, r)
	if !ok {
		return
	}
	var req struct {
		Operations []store.BlockOperation `json:"operations"`
	}
	if !parameters(w, r, &req) {
		return
	}
	d, err := a.store.PatchBlocks(id, tag, agent, req.Operations, dry)
	if err != nil {
		blockError(w, d, err)
		return
	}
	if !dry {
		a.publish(r, "doc.updated", d)
	}
	respond(w, d, nil)
}
