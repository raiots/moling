package main

import (
	"bytes"
	"cmp"
	"io"
	"os"
	"unicode/utf8"

	"moling/internal/client"
	"moling/internal/strictjson"
)

func input(path string) ([]byte, error) {
	f := os.Stdin
	if path != "-" {
		file, err := os.Open(path)
		if err != nil {
			return nil, err
		}
		defer file.Close()
		f = file
	}
	b, err := io.ReadAll(io.LimitReader(f, (2<<20)+1))
	if err != nil {
		return nil, err
	}
	if len(b) > 2<<20 {
		return nil, &client.APIError{Status: 413, Hint: "Use at most 2 MiB of input."}
	}
	if !utf8.Valid(b) || len(bytes.TrimSpace(b)) == 0 {
		return nil, invalid("expected nonempty UTF-8 input")
	}
	return b, nil
}

func (a arguments) text() (string, error) {
	if a.count("text", "file") != 1 {
		return "", invalid("provide exactly one of --text or --file")
	}
	if a.has("text") {
		return a.get("text"), nil
	}
	b, err := input(a.get("file"))
	return string(b), err
}

func (a arguments) batch(key string, target any) error {
	data, err := input(a.get("file"))
	if err != nil {
		return err
	}
	return decodeBatch(data, key, target)
}

func decodeBatch(data []byte, key string, target any) error {
	data = bytes.TrimSpace(data)
	if data[0] == '[' {
		data = append(append([]byte(`{"`+key+`":`), data...), '}')
	}
	fields := strictjson.DecodeObject(data, target)
	if fields == nil {
		return invalid("invalid JSON batch. Check moling schema for supported fields")
	}
	if req, ok := target.(*client.RunRequest); ok {
		return validateGroupFields(fields[key], req.Groups)
	}
	return nil
}

func (a arguments) submit() (any, error) {
	if a.name == "polish submit" {
		req, err := a.runRequest()
		if err != nil {
			return nil, err
		}
		return a.withClient(func(c *client.Client) (any, error) {
			return c.SubmitRun(a.arg, req)
		})
	}
	if a.name == "propose" && !a.has("title") {
		return nil, invalid("propose requires --title")
	}
	var text string
	if a.name == "memo create" || a.count("file", "text") > 0 {
		s, err := a.text()
		if err != nil {
			return nil, err
		}
		text = s
	}
	return a.withClient(func(c *client.Client) (any, error) {
		if a.name == "memo create" {
			return c.CreateMemo(text, a.values["tag"])
		}
		return c.Propose(client.Proposal{Title: a.get("title"), ProposedParentID: a.get("parent"), ProposedReason: a.get("reason"), Markdown: text, Tags: a.values["tag"]})
	})
}

func (a arguments) runRequest() (client.RunRequest, error) {
	var req client.RunRequest
	if a.has("insert") {
		var err error
		req, err = a.continuation()
		if err != nil {
			return req, err
		}
	} else if a.count("before", "after", "end") > 0 {
		return req, invalid("position flags require --insert")
	} else if a.has("file") {
		if a.count("source", "digest", "text", "delete", "reason") != 0 {
			return req, invalid("use --file or single suggestion flags separately")
		}
		if err := a.batch("groups", &req); err != nil {
			return req, err
		}
	} else {
		if a.count("source", "digest") != 2 || a.count("text", "delete") != 1 || a.has("reason") && !a.has("delete") {
			return req, invalid("provide --source, --digest and either --text or --delete [--reason <reason>]")
		}
		g := client.Suggestion{SourceID: a.get("source"), ExpectedDigest: a.get("digest"), Action: "delete", Reason: a.get("reason")}
		if a.has("text") {
			g.Action = "replace"
			g.Text = new(a.get("text"))
		}
		req.Groups = []client.Suggestion{g}
	}
	if len(req.Groups) == 0 {
		return req, invalid("expected at least one suggestion")
	}
	for _, g := range req.Groups {
		if g.Action == "insert" {
			if err := validateInsert(g); err != nil {
				return req, err
			}
		} else if a.has("insert") {
			return req, invalid("--insert batches require insert groups")
		}
	}
	req.Label = cmp.Or(a.get("label"), req.Label)
	req.RunID = cmp.Or(a.get("run-id"), req.RunID)
	return req, nil
}

func (a arguments) block() (any, error) {
	if !a.has("if-match") {
		return nil, invalid("block edits require --if-match <revision>")
	}
	var req client.Patch
	if a.name == "block patch" {
		if !a.has("file") {
			return nil, invalid("block patch requires --file")
		}
		if err := a.batch("operations", &req); err != nil {
			return nil, err
		}
	} else {
		op, err := a.operation()
		if err != nil {
			return nil, err
		}
		req.Operations = []client.BlockOperation{op}
	}
	if len(req.Operations) == 0 || len(req.Operations) > maxBlockOps {
		return nil, invalid("expected 1 to 1000 block operations")
	}
	return a.withClient(func(c *client.Client) (any, error) {
		return c.PatchBlocks(a.arg, a.get("if-match"), req, a.has("dry-run"))
	})
}

func (a arguments) operation() (client.BlockOperation, error) {
	var op client.BlockOperation
	if a.name == "block insert" {
		if a.count("after", "before", "start", "end") != 1 {
			return op, invalid("select exactly one of --after, --before, --start, --end")
		}
		op.Op = "insert_after"
		if a.has("before") || a.has("start") {
			op.Op = "insert_before"
		}
		op.BlockID = cmp.Or(a.get("before"), a.get("after"))
	} else {
		if a.count("block", "digest") != 2 {
			return op, invalid("provide --block and --digest")
		}
		op.BlockID = a.get("block")
		op.ExpectedDigest = a.get("digest")
		if a.name == "block delete" {
			op.Op = "delete_block"
			return op, nil
		}
		op.Op = "replace_block"
	}
	text, err := a.text()
	op.Markdown = &text
	return op, err
}
