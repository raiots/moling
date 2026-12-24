package main

import "strings"

const (
	maxChangeOps = 500
	maxBlockOps  = 1000
)

type object = map[string]any

type commandSpec struct {
	command
	Flags     []string `json:"flags"`
	Arguments []string `json:"arguments"`
}

func schema(codes map[int]string) object {
	specs := []commandSpec{}
	for _, c := range commands {
		flags := flagPattern.FindAllString(c.Usage, -1)
		args := []string{}
		if strings.HasPrefix(c.Usage, "<") {
			args = append(args, strings.Fields(c.Usage)[0])
		}
		specs = append(specs, commandSpec{c, append([]string{}, flags...), args})
	}
	return object{
		"commands": specs, "exitCodes": codes,
		"commandAliases":  object{versionAlias: "version"},
		"globalFlags":     object{"--profile": "name", "--server": "http(s) URL", "--json": "boolean", "--help": "boolean, alias -h"},
		"environment":     []string{"MOLING_PROFILE", "MOLING_SERVER", "MOLING_TOKEN", "MOLING_CONFIG", "XDG_CONFIG_HOME"},
		"booleanFlags":    booleanFlags,
		"repeatableFlags": object{"--tag": []string{"memo create", "propose"}, "--move": []string{"cr create"}, "--archive": []string{"cr create"}},
		"output":          object{"success": "JSON value on stdout with --json", "failure": "JSON object on stderr with --json", "errorFields": []string{"error", "exitCode", "status?", "hint?", "revision?", "blockId?", "digest?", "docId?"}},
		"input":           "Use --file - for stdin. polish submit --insert accepts Markdown or text split at blank lines, or a JSON insert batch with its own positions. --format merged --json returns docId, revision and mergedMarkdown. Batch files accept the object or its groups/operations array. Flags override file metadata. For cr create, supply --title unless the JSON object includes title.",
		"payloads":        payloads(),
	}
}

func record(fields object, required ...string) object {
	return object{"type": "object", "properties": fields, "required": required, "additionalProperties": false}
}

func batchSchema(fields object, key string, maxItems int, items ...object) object {
	array := object{"type": "array", "minItems": 1, "items": object{"oneOf": items}}
	if maxItems > 0 {
		array["maxItems"] = maxItems
	}
	fields[key] = array
	return object{"$schema": "https://json-schema.org/draft/2020-12/schema", "oneOf": []object{record(fields, key), array}}
}

func payloads() object {
	str := object{"type": "string"}
	text := object{"type": "string", "minLength": 1}
	stringsList := object{"type": "array", "items": text}
	digest := object{"type": "string", "pattern": digestPattern.String()}
	groupID := object{"type": "string", "pattern": idPattern.String()}
	parent := object{"type": []string{"string", "null"}}
	create := record(object{
		"op": object{"const": "create_doc"}, "title": text, "tempId": text, "parentId": parent, "parentTempId": text,
		"tags": stringsList, "citations": stringsList, "markdown": str, "humanDoc": object{"type": "object", "description": "Tiptap document"},
	}, "op", "title")
	move := record(object{
		"op": object{"const": "move"}, "docId": text, "parentId": parent, "parentTempId": text, "index": object{"type": "integer", "minimum": 0},
	}, "op", "docId")
	oneParent := object{"required": []string{"parentId", "parentTempId"}}
	create["not"] = object{"anyOf": []object{oneParent, {"required": []string{"markdown", "humanDoc"}}}}
	move["not"] = oneParent
	insert := record(object{"action": object{"const": "insert"}, "id": groupID, "text": text, "texts": object{"type": "array", "items": text, "minItems": 1}, "position": object{"enum": []string{"before", "after", "end"}}, "anchorId": text, "expectedDigest": digest, "reason": str}, "action")
	insert["oneOf"] = []object{{"required": []string{"text"}}, {"required": []string{"texts"}}}
	insert["if"] = object{"required": []string{"position"}, "properties": object{"position": object{"enum": []string{"before", "after"}}}}
	insert["then"] = object{"required": []string{"anchorId"}}
	insert["else"] = object{"not": object{"anyOf": []object{{"required": []string{"anchorId"}}, {"required": []string{"expectedDigest"}}}}}
	return object{
		"memo create": text, "propose": text, "block replace": text, "block insert": text,
		"polish submit": batchSchema(object{"runId": text, "label": str}, "groups", 0, insert,
			record(object{"id": groupID, "sourceId": text, "expectedDigest": digest, "action": object{"const": "replace"}, "text": text, "reason": str}, "sourceId", "expectedDigest", "text"),
			record(object{"id": groupID, "sourceId": text, "expectedDigest": digest, "action": object{"const": "delete"}, "reason": str}, "sourceId", "expectedDigest", "action")),
		"cr create": batchSchema(object{"title": text, "reason": str}, "operations", maxChangeOps, create, move,
			record(object{"op": object{"const": "archive"}, "docId": text}, "op", "docId")),
		"block patch": batchSchema(object{}, "operations", maxBlockOps,
			record(object{"op": object{"const": "replace_block"}, "blockId": text, "expectedDigest": digest, "markdown": text}, "op", "blockId", "expectedDigest", "markdown"),
			record(object{"op": object{"enum": []string{"insert_before", "insert_after"}}, "blockId": text, "markdown": text}, "op", "markdown"),
			record(object{"op": object{"const": "delete_block"}, "blockId": text, "expectedDigest": digest}, "op", "blockId", "expectedDigest")),
	}
}
