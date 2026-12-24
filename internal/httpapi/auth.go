package httpapi

import (
	"context"
	"net/http"
	"strings"
	"time"

	"moling/internal/auth"
)

type principal struct {
	Actor   string `json:"actor"`
	Type    string `json:"principalType"`
	Scope   string `json:"scope"`
	TokenID string `json:"tokenId"`
}

type principalKey struct{}

func identity(r *http.Request) principal {
	return r.Context().Value(principalKey{}).(principal)
}

func sessionID(r *http.Request) string {
	c, err := r.Cookie("kb_session")
	if err != nil {
		return ""
	}
	return c.Value
}

func (a *api) authenticate(r *http.Request) (principal, bool) {
	headers := r.Header.Values("Authorization")
	if len(headers) == 0 {
		if !a.password.Required() || a.sessions.Valid(sessionID(r), time.Now()) {
			return principal{Actor: "human:owner", Type: "owner", Scope: "write"}, true
		}
		return principal{}, true
	}
	fields := strings.Fields(headers[0])
	if len(headers) != 1 || len(fields) != 2 || !strings.EqualFold(fields[0], "Bearer") {
		return principal{}, false
	}
	t, ok := a.tokens.Authenticate(fields[1])
	if !ok {
		return principal{}, false
	}
	actor := "agent:" + t.ID
	if t.PrincipalType == "client" {
		actor = "human:client:" + t.ID
	}
	return principal{Actor: actor, Type: t.PrincipalType, Scope: t.Scope, TokenID: t.ID}, true
}

func (a *api) authorize(mux *http.ServeMux, next http.Handler) http.Handler {
	protection := http.NewCrossOriginProtection()
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		p, ok := a.authenticate(r)
		if !ok {
			fail(w, 401, "访问令牌无效或已撤销")
			return
		}
		path := r.URL.Path
		if strings.HasPrefix(path, "/api/") || path == "/api" {
			public := path == "/api/auth/session" || path == "/api/auth/login" || path == "/api/auth/logout"
			if p.Type == "" && !public {
				fail(w, 401, "请先登录")
				return
			}
			if protection.Check(r) != nil {
				fail(w, 403, "请从当前站点操作")
				return
			}
			if p.TokenID != "" {
				_, route := mux.Handler(r)
				switch {
				case path == "/api/tokens" || strings.HasPrefix(path, "/api/tokens/"):
					fail(w, 403, "仅管理员可以管理访问令牌")
					return
				case r.Method == "GET" || r.Method == "HEAD":
				case strings.HasPrefix(path, "/api/auth/"):
					fail(w, 403, "访问令牌不可管理登录会话")
					return
				case p.Scope == "read":
					fail(w, 403, "当前令牌仅可读取")
					return
				case route == "POST /api/changesets/{id}/approve" || route == "POST /api/changesets/{id}/revert":
					fail(w, 403, "仅管理员可以批准或回滚变更单")
					return
				case route == "POST /api/docs/{id}/runs" || route == "POST /api/proposals" || route == "POST /api/changesets" || route == "POST /api/changesets/{id}/dismiss":
				case p.Type == "agent" && (route == "POST /api/docs" || route == "PATCH /api/docs/{id}/blocks"):
				case p.Type == "agent":
					fail(w, 403, "Agent 请通过润色批次、提案或变更单提交修改")
					return
				case p.Scope != "write":
					fail(w, 403, "当前令牌没有直接写入权限")
					return
				}
			}
		}
		next.ServeHTTP(w, r.WithContext(context.WithValue(r.Context(), principalKey{}, p)))
	})
}

func (a *api) session(w http.ResponseWriter, r *http.Request) {
	p := identity(r)
	send(w, 200, map[string]any{"authenticated": p.Type != "", "authRequired": a.password.Required(), "actor": p.Actor, "principalType": p.Type, "scope": p.Scope})
}

func (a *api) whoami(w http.ResponseWriter, r *http.Request) {
	send(w, 200, struct {
		principal
		Required      bool   `json:"authRequired"`
		Version       string `json:"version"`
		ServerVersion string `json:"serverVersion"`
	}{identity(r), a.password.Required(), "1", a.version})
}

func (a *api) login(w http.ResponseWriter, r *http.Request) {
	data, ok := body(w, r)
	if !ok {
		return
	}
	var req struct {
		Password string `json:"password"`
	}
	if _, ok := strict(data, &req); !ok || !a.password.Check(req.Password) {
		fail(w, 401, "密码错误，请重试")
		return
	}
	a.sessions.Revoke(sessionID(r))
	key := a.sessions.Issue(time.Now())
	setSession(w, r, key, int(auth.SessionTTL.Seconds()))
	send(w, 200, map[string]bool{"authenticated": true})
}

func setSession(w http.ResponseWriter, r *http.Request, value string, age int) {
	http.SetCookie(w, &http.Cookie{Name: "kb_session", Value: value, Path: "/", MaxAge: age, HttpOnly: true, SameSite: http.SameSiteLaxMode, Secure: r.TLS != nil})
}

func (a *api) logout(w http.ResponseWriter, r *http.Request) {
	a.sessions.Revoke(sessionID(r))
	setSession(w, r, "", -1)
	send(w, 200, map[string]bool{"authenticated": !a.password.Required()})
}

func (a *api) createToken(w http.ResponseWriter, r *http.Request) {
	data, ok := body(w, r)
	if !ok {
		return
	}
	req := struct {
		Name          string `json:"name"`
		Scope         string `json:"scope"`
		PrincipalType string `json:"principalType"`
	}{PrincipalType: "agent"}
	if _, ok := strict(data, &req); !ok {
		fail(w, 400, "令牌参数无效")
		return
	}
	token, record, err := a.tokens.Create(req.Name, req.PrincipalType, req.Scope)
	switch err {
	case nil:
		send(w, 201, map[string]any{"token": token, "record": record})
	case auth.ErrInvalid:
		fail(w, 400, "请检查令牌名称、身份和权限")
	default:
		fail(w, 500, "无法保存令牌")
	}
}

func (a *api) revokeToken(w http.ResponseWriter, r *http.Request) {
	switch a.tokens.Revoke(r.PathValue("id")) {
	case nil:
		send(w, 200, map[string]bool{"revoked": true})
	case auth.ErrUnknown:
		fail(w, 404, "未找到令牌")
	default:
		fail(w, 500, "无法撤销令牌")
	}
}
