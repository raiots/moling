package main

import (
	"fmt"
	"regexp"
	"strings"
)

type command struct {
	Name        string `json:"name"`
	Usage       string `json:"usage"`
	Scope       string `json:"scope"`
	Description string `json:"description"`
	Example     string `json:"example"`
}

const (
	versionAlias = "--version"
	local        = "none"
	read         = "read"
	propose      = "propose or write"
	write        = "write (agents may also use propose)"
	patchScope   = "write for clients, propose or write for agents on legacy pending AI proposals"
	owner        = "owner"
	textInput    = "(--text <markdown> | --file <path|->)"
	condition    = " --if-match <revision> [--dry-run]"
	statusFilter = "[--status pending|history|all]"
)

var commands = []command{
	{"version", "", local, "Print the local CLI build version. Alias: moling " + versionAlias + ".", "version --json"},
	{"guide", "", local, "Read the agent workflow and conflict recovery steps.", "guide --json"},
	{"schema", "", local, "Print the command and payload schema as JSON.", "schema"},
	{"auth login", "--server <url> [--token-stdin]", read, "Verify and save a token. Use a hidden prompt, --token-stdin or MOLING_TOKEN. Never use --token.", "auth login --server http://127.0.0.1:8080 --token-stdin"},
	{"auth status", "", read, "Check the profile, server build, API version and identity.", "auth status --json"},
	{"auth logout", "", local, "Remove the selected local profile without revoking the server token.", "auth logout --profile lab"},
	{"status", "", read, "Show health, server build, API version, identity, catalog version and pending counts.", "status --json"},
	{"tree", "[--parent <id>] [--depth <n>] [--tag <tag>]", read, "List published descendants in tree order. Depth starts at 1.", "tree --parent sample --depth 2"},
	{"search", "<query> [--kind doc|memo] [--tag <tag>] [--limit <n>]", read, "Search titles, tags and manuscript text.", "search notes --kind doc"},
	{"get", "<docId> [--format md|paragraphs|merged|json]", read, "Read manuscript Markdown (default), block IDs and digests, merged Markdown with fresh suggestions, or the full document.", "get sample --format paragraphs --json"},
	{"memo list", "[--tag <tag>] [--authorship human|ai|mixed] [--limit <n>]", read, "List memos newest first.", "memo list --limit 5"},
	{"memo create", textInput + " [--tag <tag>]...", write, "Publish a memo to the timeline.", "memo create --text 'Check units' --tag lab"},
	{"inbox list", statusFilter, read, "List proposals and change sets. Defaults to pending.", "inbox list --status all"},
	{"propose", "--title <title> [--parent <id>] [--reason <reason>] [--tag <tag>]... [" + textInput + "]", propose, "Submit a single pending document.", "propose --title Notes --file notes.md"},
	{"polish submit", "<docId> [--label <label>] [--run-id <id>] (--file <path|-> | --insert [--end | (--after <blockId> | --before <blockId>) [--digest <digest>]] " + textInput + " | --source <blockId> --digest <digest> (--text <text> | --delete [--reason <reason>]))", propose, "Submit a read-only suggestion or JSON batch. --insert splits text on blank lines and defaults to the end, including on blank documents. Insert batches specify their own positions.", "polish submit draft --insert --file -"},
	{"cr list", statusFilter, read, "List change sets. Defaults to pending.", "cr list --status history"},
	{"cr show", "<crId>", read, "Read a complete change set and available snapshots.", "cr show $CR --json"},
	{"cr create", "[--title <title>] [--reason <reason>] (--file <path|-> | [--move <docId:parentId|root[:index]>]... [--archive <docId>]...) [--dry-run]", propose, "Submit a change set. --title is required for --move or --archive and optional when --file supplies title in a JSON object. Index starts at zero.", "cr create --title Sort --move draft:sample:0 --archive wing-modes --dry-run"},
	{"cr dismiss", "<crId>", "owner or submitter with propose or write", "Dismiss a pending change set.", "cr dismiss $CR"},
	{"cr approve", "<crId> [--if-match <catalogVersion>]", owner, "Apply a batch using the optional catalog version from status.", "cr approve $CR --if-match $VERSION"},
	{"cr revert", "<crId>", owner, "Roll back an approved batch after checking for drift.", "cr revert $CR"},
	{"block replace", "<docId> --block <id> --digest <digest> " + textInput + condition, patchScope, "Replace one block. Keep its ID.", "block replace $DOC --block $ID --digest $DIGEST --text Updated --if-match $REV"},
	{"block insert", "<docId> (--after <id> | --before <id> | --start | --end) " + textInput + condition, patchScope, "Insert one or more blocks.", "block insert $DOC --end --text Appendix --if-match $REV"},
	{"block delete", "<docId> --block <id> --digest <digest>" + condition, patchScope, "Delete one block by ID and digest.", "block delete $DOC --block $ID --digest $DIGEST --if-match $REV"},
	{"block patch", "<docId> --file <path|->" + condition, patchScope, "Apply ordered block operations atomically.", "block patch $DOC --file ops.json --if-match $REV --dry-run"},
}

var exits = []string{"success", "network, server or general failure", "invalid arguments or request (400, 413, 428)", "missing, invalid or revoked token (401)", "forbidden or protected manuscript (403)", "not found (404)", "revision, catalog or digest conflict (412)"}
var steps = []string{
	"Check the server build (serverVersion) and API version (version) with moling auth status and moling status --json. Discover documents with moling tree and moling search <query>.",
	"Inspect moling get <docId> --format paragraphs --json. Use the exact block ID and digest, even for duplicate text.",
	"Never overwrite human prose. Use moling polish submit <docId> --source <id> --digest <digest> --text <suggestion> or moling polish submit <docId> --source <id> --digest <digest> --delete --reason <reason>.",
	"Use moling propose for new documents and moling memo create for timeline notes. Agents may patch legacy pending AI proposals only.",
	"Continue even a blank document with moling polish submit <docId> --insert --text <text> or --file <path|->. Blank lines split paragraphs. Use --end (default), --after <blockId> or --before <blockId>. Add --digest <digest> only with an anchor. JSON batches supply their own positions.",
	"Read the result with moling get <docId> --format merged. Use --format md for the manuscript or --format json for the complete snapshot.",
	"Preview batch tree changes with moling cr create --title <title> --file plan.json --dry-run. Submit without --dry-run for owner review.",
	"On exit 6, re-read paragraphs or the catalog, reconcile changes and retry with fresh identifiers. Never retry blindly.",
}

const globals = "--json  --profile <name>  --server <url>  --help (-h)"

var flagPattern = regexp.MustCompile(`--[a-z-]+`)

func exitHelp() string {
	var b strings.Builder
	b.WriteString("\nExit codes\n")
	for i, s := range exits {
		fmt.Fprintf(&b, "  %d  %s\n", i, s)
	}
	return b.String()
}

func help(prefix string) (string, error) {
	var b strings.Builder
	b.WriteString("Usage: moling [global flags] <command> [flags]\nGlobal flags: " + globals + "\nUse --file - to read stdin. --dry-run previews changes. --json writes errors only to stderr.\n")
	found := false
	for _, c := range commands {
		if prefix != "" && c.Name != prefix && !strings.HasPrefix(c.Name, prefix+" ") {
			continue
		}
		found = true
		fmt.Fprintf(&b, "\n  moling %s %s\n    %s Scope: %s.\n", c.Name, c.Usage, c.Description, c.Scope)
		if prefix != "" {
			fmt.Fprintf(&b, "    Example: moling %s\n", c.Example)
		}
	}
	if !found {
		return "", invalid("unknown command. Run moling --help")
	}
	if prefix == "" {
		b.WriteString("\nExample: moling get sample --format paragraphs --json\n")
	}
	return b.String() + exitHelp(), nil
}

func discovery(name string, jsonMode bool) any {
	codes := map[int]string{}
	for i, s := range exits {
		codes[i] = s
	}
	if name == "guide" {
		if !jsonMode {
			return strings.Join(steps, "\n") + "\n" + exitHelp()
		}
		return map[string]any{"steps": steps, "exitCodes": codes}
	}
	return schema(codes)
}
