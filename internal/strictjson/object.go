package strictjson

import (
	"encoding/json"
	jsonv2 "encoding/json/v2"
	"unicode/utf8"
)

func DecodeObject(data []byte, dst any) map[string]json.RawMessage {
	var fields map[string]json.RawMessage
	if !utf8.Valid(data) || json.Unmarshal(data, &fields) != nil || fields == nil {
		return nil
	}
	if err := jsonv2.Unmarshal(data, dst, json.DefaultOptionsV1(),
		jsonv2.MatchCaseInsensitiveNames(false), jsonv2.RejectUnknownMembers(true)); err != nil {
		return nil
	}
	return fields
}
