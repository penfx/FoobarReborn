#!/bin/sh
# Regenerate version.json (OTA manifest) for the AppleMusicVinyl skin.
# Usage: scripts/update-ota-manifest.sh [version] [notes]
# OTA_MODE=auto|manual  (default: auto)
set -eu

ROOT=$(CDPATH= cd -- "$(dirname -- "$0")/.." && pwd)
cd "$ROOT"

A="AppleMusicCD/webview-ui/AppleMusicVinyl/index.html"
B="webview-ui/AppleMusicVinyl/index.html"
SRC_VER="src/core/store.version.js"
MARKER="AMV_VERSION (synced by scripts/update-ota-manifest.sh)"
BUILD_SKIN="node scripts/build-skin.mjs"

TODAY=$(date +%Y.%m.%d)
VERSION=${1:-}
NOTES=${2:-OTA auto-update}
MODE=${OTA_MODE:-auto}
case "$MODE" in
  manual|MANUAL) MODE=manual ;;
  *) MODE=auto ;;
esac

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

js_escape() {
  printf '%s' "$1" | sed -e 's/\\/\\\\/g' -e "s/'/\\\\'/g"
}

ESC_JS_VERSION=$(js_escape "$VERSION")
VERSION_LINE="  const AMV_VERSION = '$ESC_JS_VERSION'; // $MARKER"

HTML_TMP_A="$ROOT/.amv-version-a.tmp.$$"
HTML_TMP_B="$ROOT/.amv-version-b.tmp.$$"
JSON_TMP="$ROOT/version.json.tmp.$$"
trap 'rm -f "$HTML_TMP_A" "$HTML_TMP_B" "$JSON_TMP"' EXIT HUP INT TERM

if [ ! -f "$SRC_VER" ]; then
  echo "error: missing $SRC_VER (edit src/ and build-skin.mjs)" >&2
  exit 1
fi
COUNT_SRC=$(grep -cF "$MARKER" "$SRC_VER" || true)
if [ "$COUNT_SRC" -ne 1 ]; then
  echo "error: expected exactly one AMV_VERSION marker in $SRC_VER (found $COUNT_SRC)" >&2
  exit 1
fi

REPL="$VERSION_LINE" awk -v marker="$MARKER" '
  index($0, marker) { print ENVIRON["REPL"]; next }
  { print }
' "$SRC_VER" > "$HTML_TMP_A"
cat "$HTML_TMP_A" > "$SRC_VER"

if ! command -v node >/dev/null 2>&1; then
  echo "error: node is required to run scripts/build-skin.mjs" >&2
  exit 1
fi
$BUILD_SKIN

DECL="const AMV_VERSION = "
for f in "$A" "$B"; do
  # Count only the version declaration line; src/core/store.js also mentions the marker text.
  COUNT=$(grep -F "$MARKER" "$f" | grep -cF "$DECL" || true)
  if [ "$COUNT" -ne 1 ]; then
    echo "error: expected exactly one AMV_VERSION marker in $f (found $COUNT)" >&2
    exit 1
  fi
done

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

json_escape() {
  printf '%s' "$1" | sed -e 's/\\/\\\\/g' -e 's/"/\\"/g' | tr '\n\r\t' '   '
}

ESC_VERSION=$(json_escape "$VERSION")
ESC_NOTES=$(json_escape "$NOTES")
ESC_MODE=$(json_escape "$MODE")

cat > "$JSON_TMP" <<EOF
{
  "version": "$ESC_VERSION",
  "sha256": "$SHA",
  "url": "https://raw.githubusercontent.com/penfx/FoobarReborn/main/webview-ui/AppleMusicVinyl/index.html",
  "notes": "$ESC_NOTES",
  "mode": "$ESC_MODE"
}
EOF

mv "$JSON_TMP" version.json
trap - EXIT HUP INT TERM
rm -f "$HTML_TMP_A" "$HTML_TMP_B"
echo "version.json: version=$VERSION sha256=$SHA"
