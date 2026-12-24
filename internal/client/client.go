package client

import (
	"bytes"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"strings"
	"time"
)

type Client struct {
	server string
	token  string
	http   *http.Client
}

func NormalizeServer(server string) (string, error) {
	u, err := url.Parse(server)
	if err != nil || u.Hostname() == "" || u.Scheme != "http" && u.Scheme != "https" || u.User != nil || u.RawQuery != "" || u.ForceQuery || u.Fragment != "" || strings.Contains(server, "#") {
		return "", errors.New("expected an HTTP or HTTPS server URL without credentials, query or fragment")
	}
	return strings.TrimRight(u.String(), "/"), nil
}

func New(p Profile) (*Client, error) {
	server, err := NormalizeServer(p.Server)
	if err != nil {
		return nil, err
	}
	return &Client{server: server, token: p.Token, http: &http.Client{
		Timeout:       15 * time.Second,
		CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse },
	}}, nil
}

type APIError struct {
	Message  string `json:"error"`
	Status   int    `json:"status,omitempty"`
	Hint     string `json:"hint,omitempty"`
	Revision string `json:"revision,omitempty"`
	BlockID  string `json:"blockId,omitempty"`
	Digest   string `json:"digest,omitempty"`
	DocID    string `json:"docId,omitempty"`
}

func (e *APIError) Error() string { return e.Message }

func responseError(res *http.Response, path string) error {
	var e APIError
	_ = json.NewDecoder(io.LimitReader(res.Body, 65536)).Decode(&e)
	e.Status = res.StatusCode
	if e.Message == "" {
		e.Message = http.StatusText(e.Status)
	}
	if rest, ok := strings.CutPrefix(path, "/api/docs/"); ok {
		e.DocID, _, _ = strings.Cut(rest, "/")
	}
	switch e.Status {
	case 401:
		e.Hint = "Check MOLING_TOKEN or run moling auth login --server <url>."
	case 403:
		e.Hint = "Check your scope with moling auth status. Approval and rollback require the owner."
		if strings.HasSuffix(strings.SplitN(path, "?", 2)[0], "/blocks") {
			e.Hint = "Agents can only patch unpublished pending drafts. Use moling polish submit " + e.DocID + " to suggest replacements, deletions, or continuations."
		}
	case 412:
		e.Hint = "Read moling status --json and moling cr list --status all --json before retrying."
		if e.DocID != "" {
			e.Hint = fmt.Sprintf("Re-read moling get %s --format paragraphs --json before retrying.", e.DocID)
			if e.Revision != "" {
				e.Hint += " Current revision: " + e.Revision + "."
			}
			if e.Digest != "" {
				e.Hint += " Current digest: " + e.Digest + "."
			}
		}
	case 400, 428:
		e.Hint = "Check command arguments and payloads with moling schema."
	case 413:
		e.Hint = "Reduce the request size to at most 2 MiB."
	case 404:
		e.Hint = "Check IDs with moling tree, moling memo list or moling inbox list."
	}
	return &e
}

func (c *Client) request(method, path, version string, body, out any) (string, error) {
	var input io.Reader
	if body != nil {
		b, err := json.Marshal(body)
		if err != nil {
			return "", err
		}
		input = bytes.NewReader(b)
	}
	req, err := http.NewRequest(method, c.server+path, input)
	if err != nil {
		return "", err
	}
	req.Header.Set("Accept", "application/json")
	if body != nil {
		req.Header.Set("Content-Type", "application/json")
	}
	if c.token != "" {
		req.Header.Set("Authorization", "Bearer "+c.token)
	}
	if version != "" {
		req.Header.Set("If-Match", `"`+strings.Trim(version, `"`)+`"`)
	}
	res, err := c.http.Do(req)
	if err != nil {
		return "", err
	}
	defer res.Body.Close()
	if res.StatusCode < 200 || res.StatusCode >= 300 {
		return "", responseError(res, path)
	}
	if err := json.NewDecoder(res.Body).Decode(out); err != nil {
		return "", fmt.Errorf("invalid server response: %w", err)
	}
	return strings.Trim(res.Header.Get("ETag"), `"`), nil
}

func (c *Client) Healthz() (v Health, err error) {
	_, err = c.request("GET", "/healthz", "", nil, &v)
	return
}
func (c *Client) WhoAmI() (v Identity, err error) {
	_, err = c.request("GET", "/api/auth/whoami", "", nil, &v)
	return
}
func (c *Client) ListDocs() (docs []Summary, version string, err error) {
	version, err = c.request("GET", "/api/docs", "", nil, &docs)
	return
}
func (c *Client) Search(query string) (hits []SearchHit, err error) {
	_, err = c.request("GET", "/api/search?q="+url.QueryEscape(query), "", nil, &hits)
	return
}
func docPath(id string) string { return "/api/docs/" + url.PathEscape(id) }
func (c *Client) ReadDoc(id string) (d Document, err error) {
	_, err = c.request("GET", docPath(id), "", nil, &d)
	return
}
func (c *Client) ReadMerged(id string) (m Merged, err error) {
	_, err = c.request("GET", docPath(id)+"/merged", "", nil, &m)
	return
}
func (c *Client) ReadParagraphs(id string) (p Paragraphs, err error) {
	_, err = c.request("GET", docPath(id)+"/paragraphs", "", nil, &p)
	return
}
func (c *Client) CreateMemo(markdown string, tags []string) (d Document, err error) {
	if tags == nil {
		tags = []string{}
	}
	_, err = c.request("POST", "/api/docs", "", map[string]any{"kind": "memo", "markdown": markdown, "tags": tags}, &d)
	return
}
func (c *Client) Propose(req Proposal) (d Document, err error) {
	_, err = c.request("POST", "/api/proposals", "", req, &d)
	return
}
func (c *Client) SubmitRun(id string, req RunRequest) (r Run, err error) {
	_, err = c.request("POST", docPath(id)+"/runs", "", req, &r)
	return
}
func preview(dry bool) string {
	if dry {
		return "?dryRun=1"
	}
	return ""
}
func (c *Client) PatchBlocks(id, revision string, req Patch, dry bool) (d Document, err error) {
	_, err = c.request("PATCH", docPath(id)+"/blocks"+preview(dry), revision, req, &d)
	return
}
func (c *Client) ListChangeSets(status string, summary bool) (items []ChangeSet, err error) {
	path := "/api/changesets?status=" + url.QueryEscape(status)
	if summary {
		path += "&view=summary"
	}
	_, err = c.request("GET", path, "", nil, &items)
	return
}
func (c *Client) CreateChangeSet(req ChangeRequest, dry bool) (v ChangeSet, err error) {
	_, err = c.request("POST", "/api/changesets"+preview(dry), "", req, &v)
	return
}
func (c *Client) ReviewChangeSet(id, action, version string) (v ChangeSet, err error) {
	if action != "approve" && action != "dismiss" && action != "revert" {
		return v, errors.New("invalid review action")
	}
	_, err = c.request("POST", "/api/changesets/"+url.PathEscape(id)+"/"+action, version, nil, &v)
	return
}
