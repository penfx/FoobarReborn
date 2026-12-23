#!/bin/sh
# Regenerate version.json (OTA manifest) for the AppleMusicVinyl skin.
# Usage: scripts/update-ota-manifest.sh [version] [notes]
set -eu

ROOT=$(CDPATH= cd -- "$(dirname -- "$0")/.." && pwd)
cd "$ROOT"

A="AppleMusicCD/webview-ui/AppleMusicVinyl/index.html"
B="webview-ui/AppleMusicVinyl/index.html"

if ! cmp -s "$A" "$B"; then
  echo "error: $A and $B differ; both copies must stay byte-for-byte identical" >&2
  exit 1
fi

if command -v shasum >/dev/null 2>&1; then
  SHA=$(shasum -a 256 "$B" | awk '{print $1}')
elif command -v sha256sum >/dev/null 2>&1; then
  SHA=$(sha256sum "$B" | awk '{print $1}')
else
  echo "error: neither shasum nor sha256sum is available" >&2
  exit 1
fi

TODAY=$(date +%Y.%m.%d)
VERSION=${1:-}
NOTES=${2:-OTA auto-update}

if [ -z "$VERSION" ]; then
  CUR=""
  if [ -f version.json ]; then
    CUR=$(sed -n 's/.*"version"[[:space:]]*:[[:space:]]*"\([^"]*\)".*/\1/p' version.json | head -n 1)
  fi
  N=1
  case "$CUR" in
    "$TODAY".*)
      LAST=${CUR#"$TODAY".}
      case "$LAST" in
        ''|*[!0-9]*) N=1 ;;
        *) N=$((LAST + 1)) ;;
      esac
      ;;
  esac
  VERSION="$TODAY.$N"
fi

json_escape() {
  printf '%s' "$1" | sed -e 's/\\/\\\\/g' -e 's/"/\\"/g' | tr '\n\r\t' '   '
}

ESC_VERSION=$(json_escape "$VERSION")
ESC_NOTES=$(json_escape "$NOTES")

TMP="version.json.tmp.$$"
trap 'rm -f "$TMP"' EXIT HUP INT TERM

cat > "$TMP" <<EOF
{
  "version": "$ESC_VERSION",
  "sha256": "$SHA",
  "url": "https://raw.githubusercontent.com/penfx/FoobarReborn/main/webview-ui/AppleMusicVinyl/index.html",
  "notes": "$ESC_NOTES"
}
EOF

mv "$TMP" version.json
trap - EXIT HUP INT TERM
echo "version.json: version=$VERSION sha256=$SHA"
