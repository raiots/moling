#!/usr/bin/env bash
set -euo pipefail
export LC_ALL=C
shopt -s globstar nullglob dotglob

failed=0
for file in AGENTS.md cmd/kb/main.go \
  testdata/compat/v0-m0/{draft,sample}.json \
  testdata/compat/v1-m1a/{draft,sample,wing-modes,sensor-grid,memo-1,memo-2,ai-inbox-1}.json \
  testdata/compat/v1-m1a/{.seeded,approvals.jsonl}; do
  if [[ ! -f $file || ! -s $file ]]; then
    printf '%s:1: 必需文件缺失或为空\n' "$file" >&2
    failed=1
  fi
done

sources=()
for file in {cmd,internal}/**/*.go web/src/**/*.{ts,tsx,css}; do
  [[ -f $file ]] || continue
  [[ $file == *_test.go || ( $file == web/src/* && ${file##*/} == *.test.* ) ]] && continue
  sources+=("$file")
done

awk '
function violation(line, message) {
  printf "%s:%d: %s\n", FILENAME, line, message
  failed = 1
}
function token(word,    packageName) {
  if (domain) {
    if (word == "window" || word == "document")
      violation(FNR, "domain 不得引用 " word)
    if (prev == "from" || prev == "import" || (prev == "(" && (prev2 == "import" || prev2 == "require"))) {
      packageName = substr(word, 2, length(word)-2)
      if (packageName ~ /^react(-dom)?(\/|$)/)
        violation(FNR, "domain 不得引入 " packageName)
    }
  }
  if (word == "(" && prev ~ /^(alert|confirm|prompt)$/ && prev2 == "." && prev3 == "window")
    violation(FNR, "禁止调用 window." prev)
  if (word == "dangerouslySetInnerHTML")
    violation(FNR, "禁止使用 dangerouslySetInnerHTML")
  if (word == "select" && prev == "<")
    violation(FNR, "原生 select 请改用项目菜单组件")
}
function scan(line,    word, code) {
  while (length(line)) {
    if (comment) {
      if (!match(line, /\*\//)) break
      comment = 0
      line = substr(line, RSTART + 2)
      continue
    }
    if (!match(line, /\/\*|\/\/|"([^"\\]|\\.)*"|\047([^\047\\]|\\.)*\047|`[^`$]*`|[[:alnum:]_$]+|[^[:space:]]/)) break
    word = substr(line, RSTART, RLENGTH)
    line = substr(line, RSTART + RLENGTH)
    if (word == "/*") {
      comment = 1
      continue
    }
    if (!css && word == "//") break
    if (ts) token(word)
    if (css && prev == "#" && length(word) == 6 && word ~ /^[[:xdigit:]]+$/ &&
        !(prev2 == "(" && prev3 == "url") && line !~ /^[[:space:]]*\{/)
      violation(FNR, "CSS Modules 请使用设计令牌，禁止六位十六进制颜色")
    prev3 = prev2
    prev2 = prev
    prev = word
    if (word ~ /^["\047`]/) word = "STRING"
    code = code word
  }
  return code
}
FNR == 1 {
  count = comment = 0
  prev = prev2 = prev3 = ""
  ts = FILENAME ~ /\.tsx?$/
  css = FILENAME ~ /\.module\.css$/
  domain = FILENAME ~ /^web\/src\/domain\//
  main = FILENAME == "cmd/kb/main.go"
}
FILENAME == "AGENTS.md" {
  if (FNR == 201) violation(FNR, "AGENTS.md 超过 200 行")
  next
}
NF && ++count == 501 { violation(FNR, "生产源码超过 500 个非空行") }
ts || css || main {
  code = scan($0)
  if (main && code == "funcmain(){") mainLine = FNR
  if (main && mainLine && code ~ /^if[[:alnum:]_]+:=validateListenAddr\(addr\);[[:alnum:]_]+!=nil\{/) checked = 1
}
END {
  if (!checked) {
    printf "cmd/kb/main.go:%d: main 必须调用 validateListenAddr(addr) 并检查错误\n", mainLine ? mainLine : 1
    failed = 1
  }
  exit failed
}
' AGENTS.md "${sources[@]}" >&2 || failed=1

if git rev-parse --is-inside-work-tree >/dev/null 2>&1; then
  commit_range="HEAD"
  if git cat-file -e 9d311d3^{commit} 2>/dev/null; then
    commit_range="9d311d3..HEAD"
  fi
  while IFS= read -r entry; do
    [[ -z $entry ]] && continue
    sha=${entry%% *}
    subject=${entry#* }
    [[ $subject == "Initial commit" ]] && continue
    if [[ ! $subject =~ ^(feat|fix|refactor|docs|chore|ci|test|style|perf)(\([a-z0-9-]+\))?!?:[[:space:]][A-Za-z0-9][[:print:]]*$ ]]; then
      printf 'git:%s: commit message must use English Conventional Commits, got: %s\n' "$sha" "$subject" >&2
      failed=1
    fi
  done < <(git log --no-merges --format='%h %s' "$commit_range")
fi

if (( failed )); then exit 1; fi
printf '架构、样式、监听地址、提交规范及兼容性基线检查通过。\n'
