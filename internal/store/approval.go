package store

import (
	"bytes"
	"encoding/json"
	"strings"
	"time"
	"unicode/utf8"
)

type approval struct {
	At       time.Time `json:"at"`
	Action   string    `json:"action"`
	DocID    string    `json:"docId"`
	Revision string    `json:"revision"`
	ParentID *string   `json:"parentId"`
	Actor    string    `json:"actor"`
}

func approvalFields(line []byte) map[string]json.RawMessage {
	if !utf8.Valid(line) || !json.Valid(line) {
		return nil
	}
	dec := json.NewDecoder(bytes.NewReader(line))
	if first, err := dec.Token(); err != nil || first != json.Delim('{') {
		return nil
	}
	fields := map[string]json.RawMessage{}
	for dec.More() {
		name, err := dec.Token()
		if err != nil {
			return nil
		}
		key := name.(string)
		var value json.RawMessage
		if fields[key] != nil || dec.Decode(&value) != nil {
			return nil
		}
		fields[key] = value
	}
	return fields
}

func validApproval(line []byte) bool {
	fields := approvalFields(line)
	if fields == nil {
		return false
	}
	// 旧版日志的时间和目标字段必须成对出现，兼容读取时保留原始字节。
	if fields["time"] != nil && fields["targetParentId"] != nil && fields["at"] == nil && fields["parentId"] == nil {
		fields["at"], fields["parentId"] = fields["time"], fields["targetParentId"]
		delete(fields, "time")
		delete(fields, "targetParentId")
		var err error
		line, err = json.Marshal(fields)
		if err != nil {
			return false
		}
	}
	var event approval
	dec := json.NewDecoder(bytes.NewReader(line))
	dec.DisallowUnknownFields()
	if dec.Decode(&event) != nil || event.At.IsZero() || strings.TrimSpace(event.Actor) == "" ||
		!idPattern.MatchString(event.DocID) || !revisionPattern.MatchString(event.Revision) {
		return false
	}
	for name := range fields {
		switch name {
		case "at", "action", "docId", "revision", "actor", "parentId":
		default:
			return false
		}
	}
	switch event.Action {
	case "approve":
		return fields["parentId"] != nil && (event.ParentID == nil || idPattern.MatchString(*event.ParentID) && *event.ParentID != event.DocID)
	case "archive":
		return fields["parentId"] != nil && event.ParentID == nil
	}
	return false
}
