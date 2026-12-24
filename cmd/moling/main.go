package main

import (
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"os"
	"regexp"
	"slices"
	"strconv"
	"strings"
	"unicode/utf8"

	"moling/internal/client"
)

var buildVersion = "dev"

type arguments struct {
	name, arg    string
	depth, limit int
	values       map[string][]string
}

func (a arguments) has(key string) bool { return len(a.values[key]) != 0 }
func (a arguments) get(key string) string {
	if a.has(key) {
		return a.values[key][0]
	}
	return ""
}
func (a arguments) count(keys ...string) int {
	n := 0
	for _, key := range keys {
		if a.has(key) {
			n++
		}
	}
	return n
}
func (a arguments) number(key string) (int, error) {
	if !a.has(key) {
		return 0, nil
	}
	n, err := strconv.Atoi(a.get(key))
	if err != nil || n < 1 {
		return 0, invalid("--" + key + " must be a positive integer")
	}
	return n, nil
}

type invalid string

func (e invalid) Error() string { return string(e) }

var digestPattern = regexp.MustCompile(`^sha256:[0-9a-f]{64}$`)
var idPattern = regexp.MustCompile(`^[a-zA-Z0-9][a-zA-Z0-9_-]{0,63}$`)

var booleanFlags = []string{"--json", "--help", "--token-stdin", "--delete", "--insert", "--dry-run", "--start", "--end"}

func parse(args []string) (arguments, error) {
	a := arguments{values: map[string][]string{}}
	var words []string
	for _, s := range args {
		if s == "--token" || strings.HasPrefix(s, "--token=") {
			return a, invalid("--token leaks credentials into shell history. Use the hidden prompt, --token-stdin or MOLING_TOKEN")
		}
	}
	for i := 0; i < len(args); i++ {
		s := args[i]
		if s == "--" {
			words = append(words, args[i+1:]...)
			break
		}
		if s == "-h" {
			s = "--help"
		}
		if s == versionAlias && len(words) == 0 {
			s = "version"
		}
		if !strings.HasPrefix(s, "--") {
			words = append(words, s)
			continue
		}
		key, value, hasValue := strings.Cut(s[2:], "=")
		if slices.Contains(booleanFlags, "--"+key) {
			if hasValue {
				return a, invalid("boolean flags do not accept values")
			}
			value = "true"
		} else {
			if !hasValue {
				i++
				if i >= len(args) || args[i] == "-h" || strings.HasPrefix(args[i], "--") {
					return a, invalid("expected a flag value. Run moling --help")
				}
				value = args[i]
			}
			if strings.TrimSpace(value) == "" {
				return a, invalid("empty flag value")
			}
		}
		a.values[key] = append(a.values[key], value)
	}
	if len(args) == 0 {
		a.values["help"] = []string{"true"}
	}
	if len(words) > 0 {
		a.name, words = words[0], words[1:]
	}
	switch a.name {
	case "auth", "memo", "inbox", "polish", "cr", "block":
		if len(words) > 0 {
			a.name, words = a.name+" "+words[0], words[1:]
		}
	}
	if a.has("help") {
		if len(words) != 0 {
			return a, invalid("unexpected arguments for help")
		}
		return a, a.validateFlags(globals)
	}
	for _, c := range commands {
		if c.Name != a.name {
			continue
		}
		if err := a.validateFlags(c.Usage + " " + globals); err != nil {
			return a, err
		}
		needsArg := strings.HasPrefix(c.Usage, "<")
		if len(words) > 1 || needsArg != (len(words) == 1) {
			return a, invalid("invalid arguments. Run moling " + a.name + " --help")
		}
		if needsArg {
			a.arg = words[0]
			if strings.TrimSpace(a.arg) == "" {
				return a, invalid("empty argument")
			}
		}
		if a.name == "search" && (len(a.arg) > 256 || !utf8.ValidString(a.arg)) {
			return a, invalid("search query must be UTF-8 and at most 256 bytes")
		}
		var err error
		a.depth, err = a.number("depth")
		if err != nil {
			return a, err
		}
		a.limit, err = a.number("limit")
		return a, err
	}
	return a, invalid("unknown or incomplete command. Run moling --help")
}

func (a arguments) validateFlags(usage string) error {
	flags := flagPattern.FindAllString(usage, -1)
	for key, values := range a.values {
		if !slices.Contains(flags, "--"+key) {
			return invalid("unexpected flag. Run moling --help")
		}
		repeat := key == "move" || key == "archive" || key == "tag" && (a.name == "memo create" || a.name == "propose")
		if len(values) > 1 && !repeat {
			return invalid("duplicate flag --" + key)
		}
	}
	if a.has("digest") && !digestPattern.MatchString(a.get("digest")) {
		return invalid("expected --digest sha256:<64 lowercase hex digits>")
	}
	for _, key := range []string{"run-id", "parent", "archive"} {
		for _, id := range a.values[key] {
			if !idPattern.MatchString(id) {
				return invalid("invalid ID for --" + key)
			}
		}
	}
	if a.name == "polish submit" && len(a.get("reason")) > 4096 {
		return invalid("--reason must be at most 4096 bytes")
	}
	if a.has("if-match") {
		version := strings.Trim(a.get("if-match"), `"`)
		if version == "" || strings.IndexFunc(version, func(r rune) bool { return r <= ' ' || r == '"' || r == 127 }) >= 0 {
			return invalid("expected a single version for --if-match")
		}
	}
	if a.has("server") {
		if _, err := client.NormalizeServer(a.get("server")); err != nil {
			return invalid(err.Error())
		}
	}
	for key, choices := range map[string][]string{
		"kind":       {"doc", "memo"},
		"format":     {"md", "paragraphs", "merged", "json"},
		"authorship": {"human", "ai", "mixed"},
		"status":     {"pending", "history", "all"},
	} {
		if a.has(key) && !slices.Contains(choices, a.get(key)) {
			return invalid("expected --" + key + " " + strings.Join(choices, "|"))
		}
	}
	return nil
}

func (a arguments) run() (any, error) {
	if a.has("help") {
		return help(a.name)
	}
	switch a.name {
	case "version":
		if a.has("json") {
			return object{"version": buildVersion}, nil
		}
		return "moling " + buildVersion, nil
	case "guide", "schema":
		return discovery(a.name, a.has("json")), nil
	case "auth login", "auth status", "auth logout":
		_, result, err := a.connect()
		return result, err
	case "status", "tree", "search", "get", "memo list", "inbox list":
		return a.withClient(a.discover)
	case "memo create", "propose", "polish submit":
		return a.submit()
	case "cr create":
		return a.createChangeSet()
	case "cr list", "cr show", "cr approve", "cr revert", "cr dismiss":
		return a.withClient(a.changes)
	default:
		return a.block()
	}
}

func (a arguments) withClient(send func(*client.Client) (any, error)) (any, error) {
	c, _, err := a.connect()
	if err != nil {
		return nil, err
	}
	return send(c)
}

func failure(err error, jsonMode bool) int {
	code := 1
	e := &client.APIError{Message: err.Error()}
	var bad invalid
	var api *client.APIError
	if errors.As(err, &bad) {
		code = 2
	}
	if errors.As(err, &api) {
		copy := *api
		e = &copy
		switch e.Status {
		case 400, 413, 428:
			code = 2
		case 401:
			code = 3
		case 403:
			code = 4
		case 404:
			code = 5
		case 412:
			code = 6
		}
		if e.Status != 0 {
			e.Message = http.StatusText(e.Status)
		}
	}
	if jsonMode {
		_ = json.NewEncoder(os.Stderr).Encode(struct {
			*client.APIError
			ExitCode int `json:"exitCode"`
		}{e, code})
	} else {
		fmt.Fprintln(os.Stderr, e.Message)
		if e.BlockID != "" {
			fmt.Fprintln(os.Stderr, "Block:", e.BlockID)
		}
		if e.Hint != "" {
			fmt.Fprintln(os.Stderr, e.Hint)
		}
	}
	return code
}

func main() {
	args := os.Args[1:]
	a, err := parse(args)
	jsonMode := a.has("json") || err != nil && slices.Contains(args, "--json")
	var result any
	if err == nil {
		result, err = a.run()
	}
	if err == nil {
		err = a.output(result)
	}
	if err != nil {
		os.Exit(failure(err, jsonMode))
	}
}
