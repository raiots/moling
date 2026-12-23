package httpapi

import (
	"io/fs"
	"net/http"
	"os"
	"strings"
)

func static(dist string) http.HandlerFunc {
	files := os.DirFS(dist)
	return func(w http.ResponseWriter, r *http.Request) {
		name := strings.TrimPrefix(r.URL.Path, "/")
		if name == "api" || strings.HasPrefix(name, "api/") {
			fail(w, 404, "接口不存在")
			return
		}
		asset := strings.HasPrefix(name, "assets/")
		info, err := fs.Stat(files, name)
		if err != nil || !info.Mode().IsRegular() {
			if asset {
				http.NotFound(w, r)
				return
			}
			name = "index.html"
		}
		cache := "no-cache"
		if asset {
			cache = "public, max-age=31536000, immutable"
		}
		w.Header().Set("Cache-Control", cache)
		if name == "index.html" {
			r = r.Clone(r.Context())
			r.URL.Path = "/"
		}
		http.ServeFileFS(w, r, files, name)
	}
}
