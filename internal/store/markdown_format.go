package store

import (
	"regexp"
	"strings"
)

const whitespace = "\t\n\v\f\r \u00a0\u1680\u2000\u2001\u2002\u2003\u2004\u2005\u2006\u2007\u2008\u2009\u200a\u2028\u2029\u202f\u205f\u3000\ufeff"

var (
	lineBreak    = regexp.MustCompile("[\r\n\u2028\u2029]")
	special      = regexp.MustCompile(`[\\*_\[\]~<>\x60]`)
	linePrefix   = regexp.MustCompile(`^(#{1,6}|[+-]|={2,}|-{2,})([` + whitespace + `]|$)`)
	numberPrefix = regexp.MustCompile(`^([0-9]+)([.)])([` + whitespace + `])`)
	backticks    = regexp.MustCompile("`+")
	escapeTitle  = strings.NewReplacer(`"`, `\"`, `\`, `\\`)
	escapeHref   = strings.NewReplacer("(", `\(`, ")", `\)`)
)

func escapeText(text string) string {
	text = special.ReplaceAllString(text, `\$0`)
	var out strings.Builder
	line := func(s string) {
		s = linePrefix.ReplaceAllString(s, `\$0`)
		out.WriteString(numberPrefix.ReplaceAllString(s, `$1\$2$3`))
	}
	start := 0
	for _, br := range lineBreak.FindAllStringIndex(text, -1) {
		line(text[start:br[0]])
		out.WriteString(text[br[0]:br[1]])
		start = br[1]
	}
	line(text[start:])
	return out.String()
}

func ticks(text string, minimum int) string {
	for _, run := range backticks.FindAllString(text, -1) {
		minimum = max(minimum, len(run)+1)
	}
	return strings.Repeat("`", minimum)
}

func inlineCode(text string) string {
	fence := ticks(text, 1)
	if text[0] == '`' || text[len(text)-1] == '`' ||
		len(text) >= 2 && text[0] == ' ' && text[len(text)-1] == ' ' && !lineBreak.MatchString(text) {
		text = " " + text + " "
	}
	return fence + text + fence
}

func (m mark) wrap(text string) string {
	body := strings.Trim(text, whitespace)
	if body == "" {
		return text
	}
	start := strings.Index(text, body)
	before, after := text[:start], text[start+len(body):]
	switch m.Type {
	case "bold":
		body = "**" + body + "**"
	case "italic":
		body = "*" + body + "*"
	case "strike":
		body = "~~" + body + "~~"
	case "underline":
		body = "<u>" + body + "</u>"
	case "link":
		href := escapeHref.Replace(m.Attrs["href"].(string))
		if title, _ := m.Attrs["title"].(string); title != "" {
			href += ` "` + escapeTitle.Replace(title) + `"`
		}
		body = "[" + body + "](" + href + ")"
	}
	return before + body + after
}
