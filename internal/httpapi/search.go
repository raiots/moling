package httpapi

import (
	"errors"
	"fmt"
	"net/http"

	"moling/internal/store"
)

func (a api) search(w http.ResponseWriter, r *http.Request) {
	hits, err := a.store.Search(r.URL.Query().Get("q"))
	if errors.Is(err, store.ErrInvalid) {
		fail(w, http.StatusBadRequest, fmt.Sprintf("搜索词须为 UTF-8 文本且不超过 %d 字节", store.MaxSearchBytes))
		return
	}
	if err != nil {
		respond(w, store.Document{}, err)
		return
	}
	send(w, http.StatusOK, hits)
}
