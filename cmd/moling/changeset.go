package main

import (
	"cmp"
	"strconv"
	"strings"

	"moling/internal/client"
)

func (a arguments) changes(c *client.Client) (any, error) {
	switch a.name {
	case "cr list":
		return c.ListChangeSets(cmp.Or(a.get("status"), "pending"), true)
	case "cr show":
		list, err := c.ListChangeSets("all", false)
		if err != nil {
			return nil, err
		}
		for _, cr := range list {
			if cr.ID == a.arg {
				return cr, nil
			}
		}
		return nil, &client.APIError{Status: 404, Hint: "Check moling cr list --status all."}
	default:
		return c.ReviewChangeSet(a.arg, strings.TrimPrefix(a.name, "cr "), a.get("if-match"))
	}
}

func (a arguments) createChangeSet() (any, error) {
	req, err := a.plan()
	if err != nil {
		return nil, err
	}
	return a.withClient(func(c *client.Client) (any, error) {
		return c.CreateChangeSet(req, a.has("dry-run"))
	})
}

func (a arguments) plan() (client.ChangeRequest, error) {
	var req client.ChangeRequest
	if a.has("file") {
		if a.count("move", "archive") != 0 {
			return req, invalid("use --file or --move/--archive separately")
		}
		if err := a.batch("operations", &req); err != nil {
			return req, err
		}
	}
	req.Title = cmp.Or(a.get("title"), req.Title)
	req.Reason = cmp.Or(a.get("reason"), req.Reason)
	if strings.TrimSpace(req.Title) == "" {
		return req, invalid("cr create requires a title")
	}
	for _, v := range a.values["move"] {
		parts := strings.Split(v, ":")
		if len(parts) < 2 || len(parts) > 3 || !idPattern.MatchString(parts[0]) || !idPattern.MatchString(parts[1]) {
			return req, invalid("expected --move docId:parentId[:index] or docId:root[:index]")
		}
		op := client.Operation{Op: "move", DocID: parts[0]}
		if parts[1] != "root" {
			op.ParentID = &parts[1]
		}
		if len(parts) == 3 {
			n, err := strconv.Atoi(parts[2])
			if err != nil || n < 0 {
				return req, invalid("move index must be a non-negative integer")
			}
			op.Index = &n
		}
		req.Operations = append(req.Operations, op)
	}
	for _, id := range a.values["archive"] {
		req.Operations = append(req.Operations, client.Operation{Op: "archive", DocID: id})
	}
	if len(req.Operations) == 0 {
		return req, invalid("cr create requires --file, --move or --archive")
	}
	if len(req.Operations) > maxChangeOps {
		return req, invalid("expected at most 500 change set operations")
	}
	return req, nil
}
