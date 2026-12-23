#!/usr/bin/env bash
set -euo pipefail

if [[ $# != 2 || ! $1 =~ ^[a-zA-Z0-9][a-zA-Z0-9._-]*$ || -z $2 ]]; then
  echo "Usage: $0 <version> <out-dir>" >&2
  exit 2
fi
version=$1
mkdir -p -- "$2"
out=$(cd -- "$2" && pwd)
cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.."
epoch="${SOURCE_DATE_EPOCH:-$(git log -1 --format=%ct 2>/dev/null || echo 0)}"
umask 022

if [[ ${SKIP_WEB_BUILD:-0} != 1 || ! -s web/dist/index.html ]]; then
  echo "Building web assets."
  (
    cd web
    if [[ ! -d node_modules ]]; then
      pnpm install --frozen-lockfile
    fi
    pnpm build
  )
fi

work=$(mktemp -d "$out/.build.XXXXXXXX")
trap 'rm -rf -- "$work"' EXIT
archives=()
package() {
  local name=$1 os=$2 arch=$3 binary=$1
  local base="${name}_${version}_${os}_${arch}"
  local archive="$base.tar.gz" stage="$work/$base"
  if [[ $os == windows ]]; then
    binary+=.exe
    archive="$base.zip"
  fi
  mkdir "$stage"
  if [[ $name == moling ]]; then
    cp README.md "$stage/"
  else
    mkdir "$stage/web"
    cp -R web/dist "$stage/web/"
    cp -R fixtures docker-compose.yml .env.example "$stage/"
  fi
  echo "Building $name $version for $os/$arch."
  CGO_ENABLED=0 GOOS=$os GOARCH=$arch go build -trimpath \
    -ldflags "-s -w -X main.buildVersion=$version" -o "$stage/$binary" "./cmd/$name"
  find "$stage" -exec touch -d "@${epoch}" {} +
  (
    cd "$stage"
    export LC_ALL=C
    shopt -s dotglob
    if [[ $os == windows ]]; then
      TZ=UTC zip -X -q "$work/$archive" "$binary" README.md
    else
      tar --sort=name --mtime="@${epoch}" --owner=0 --group=0 --numeric-owner -cf - -- * |
        gzip -n > "$work/$archive"
    fi
  )
  archives+=("$archive")
}

for platform in linux/amd64 linux/arm64 darwin/amd64 darwin/arm64 windows/amd64; do
  package moling "${platform%/*}" "${platform#*/}"
done
for platform in linux/amd64 linux/arm64 darwin/arm64; do
  package kb "${platform%/*}" "${platform#*/}"
done

cd "$work"
sha256sum "${archives[@]}" > SHA256SUMS.txt
sha256sum -c SHA256SUMS.txt
mv -- "${archives[@]}" SHA256SUMS.txt "$out/"
echo "Release archives and checksums are ready in $out."
