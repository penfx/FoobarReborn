#!/bin/bash
# FoobarReborn — AppleMusicCD Liquid Glass skin installer / updater for foobar2000 macOS
#
#   curl -fsSL https://raw.githubusercontent.com/penfx/FoobarReborn/main/install.sh | bash
#   ./install.sh
#
# Environment variables:
#   FOOBAR_DIR       foobar2000 profile folder (default: $HOME/Library/foobar2000-v2)
#   REPO_REF         branch or tag to download when piped (default: main)
#   FORCE_COMPONENTS set to 1 to reinstall/replace foo_ui_panels and foo_js_panel
#                    from components/ (the existing ones are backed up first)
#
# Compatible with the macOS default bash 3.2.

set -euo pipefail

REPO="penfx/FoobarReborn"
FOOBAR_DIR="${FOOBAR_DIR:-$HOME/Library/foobar2000-v2}"
REPO_REF="${REPO_REF:-main}"
FORCE_COMPONENTS="${FORCE_COMPONENTS:-0}"
SKIN="AppleMusicCD"

if [ -t 1 ]; then
  C_RESET="$(printf '\033[0m')"; C_BOLD="$(printf '\033[1m')"; C_DIM="$(printf '\033[2m')"
  C_GREEN="$(printf '\033[32m')"; C_YELLOW="$(printf '\033[33m')"; C_RED="$(printf '\033[31m')"; C_CYAN="$(printf '\033[36m')"
else
  C_RESET=""; C_BOLD=""; C_DIM=""; C_GREEN=""; C_YELLOW=""; C_RED=""; C_CYAN=""
fi
info() { printf '%s\n' "$*"; }
ok()   { printf '%s✓%s %s\n' "$C_GREEN" "$C_RESET" "$*"; }
warn() { printf '%s⚠%s %s\n' "$C_YELLOW" "$C_RESET" "$*"; }
fail() { printf '%s✗ %s%s\n' "$C_RED" "$*" "$C_RESET" >&2; exit 1; }

TMP_DIR=""
COMP_TMP=""
cleanup() {
  if [ -n "$TMP_DIR" ] && [ -d "$TMP_DIR" ]; then rm -rf "$TMP_DIR"; fi
  if [ -n "$COMP_TMP" ] && [ -d "$COMP_TMP" ]; then rm -rf "$COMP_TMP"; fi
}
trap cleanup EXIT

printf '\n%s%sFoobarReborn · AppleMusicCD%s — cài đặt / cập nhật skin cho foobar2000 macOS\n\n' "$C_BOLD" "$C_CYAN" "$C_RESET"

# ---- 1. Locate the source files -------------------------------------------------------------
SRC=""
SCRIPT_DIR=""
if [ -n "${BASH_SOURCE:-}" ] && [ -f "${BASH_SOURCE}" ]; then
  SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE}")" && pwd)"
fi
if [ -n "$SCRIPT_DIR" ] && [ -f "$SCRIPT_DIR/$SKIN/main.txt" ] && [ -f "$SCRIPT_DIR/webview-ui/AppleMusicVinyl/index.html" ]; then
  SRC="$SCRIPT_DIR"
  info "Nguồn: thư mục cục bộ ${C_DIM}$SRC${C_RESET}"
else
  command -v curl >/dev/null 2>&1 || fail "Cần có curl để tải skin."
  command -v tar  >/dev/null 2>&1 || fail "Cần có tar để giải nén skin."
  TMP_DIR="$(mktemp -d "${TMPDIR:-/tmp}/foobarrebor.XXXXXX")"
  URL="https://github.com/$REPO/archive/refs/heads/$REPO_REF.tar.gz"
  case "$REPO_REF" in
    v[0-9]*) URL="https://github.com/$REPO/archive/refs/tags/$REPO_REF.tar.gz" ;;
  esac
  info "Đang tải ${C_DIM}$URL${C_RESET} ..."
  curl -fsSL "$URL" -o "$TMP_DIR/src.tar.gz" || fail "Tải thất bại: $URL"
  tar -xzf "$TMP_DIR/src.tar.gz" -C "$TMP_DIR" || fail "Giải nén thất bại."
  for d in "$TMP_DIR"/*/; do
    if [ -f "$d/$SKIN/main.txt" ]; then SRC="${d%/}"; break; fi
  done
  [ -n "$SRC" ] || fail "Không tìm thấy $SKIN/main.txt trong gói tải về."
  ok "Đã tải và giải nén."
fi
[ -f "$SRC/webview-ui/AppleMusicVinyl/index.html" ] || fail "Thiếu webview-ui/AppleMusicVinyl/index.html trong nguồn."

# ---- 2. Check the foobar2000 profile --------------------------------------------------------
PROFILE_FRESH=0
if [ ! -e "$FOOBAR_DIR/config.sqlite" ] && [ ! -e "$FOOBAR_DIR/config.sqlite.bad" ] && [ ! -d "$FOOBAR_DIR/playlists-v2.0" ] && [ ! -e "$FOOBAR_DIR/metadb.sqlite" ]; then
  PROFILE_FRESH=1
fi
if [ ! -d "$FOOBAR_DIR" ]; then
  info "Chưa có thư mục cấu hình foobar2000: $FOOBAR_DIR — sẽ tạo mới."
fi
mkdir -p "$FOOBAR_DIR"
mkdir -p "$FOOBAR_DIR/user-components"
mkdir -p "$FOOBAR_DIR/foo_ui_panels"
info "Thư mục foobar2000: ${C_DIM}$FOOBAR_DIR${C_RESET}"

FOUND_APP=0
for app in "/Applications/foobar2000.app" "$HOME/Applications/foobar2000.app"; do
  if [ -d "$app" ]; then FOUND_APP=1; fi
done
if [ "$FOUND_APP" -eq 0 ]; then
  info "${C_YELLOW}Lưu ý:${C_RESET} chưa thấy foobar2000.app trong /Applications hoặc ~/Applications — hãy cài foobar2000 for Mac trước khi mở skin."
fi

# ---- 3. Back up the existing installation ---------------------------------------------------
STAMP="$(date +%Y%m%d-%H%M%S)"
BACKUP_DIR="$FOOBAR_DIR/.backups/$SKIN-$STAMP"
BACKED_UP=0
backup_path() { # $1 = path relative to FOOBAR_DIR
  if [ -e "$FOOBAR_DIR/$1" ]; then
    mkdir -p "$BACKUP_DIR/$(dirname "$1")"
    cp -Rp "$FOOBAR_DIR/$1" "$BACKUP_DIR/$1"
    BACKED_UP=1
  fi
}
backup_path "$SKIN"
backup_path "webview-ui/AppleMusicVinyl"
backup_path "foo_ui_panels/$SKIN"
backup_path "foo_ui_panels/main.txt"
backup_path "foo_ui_panels/foo_ui_panels.ini"
backup_path "foo_ui_panels/js"
backup_path "foo_ui_panels/images"
backup_path "foo_ui_panels/preview.png"
backup_path "foo_ui_panels/webview-ui"

# Any other top-level .txt in foo_ui_panels/ would make Panels UI's automatic
# main script choice ambiguous. Move them into the backup.
if [ -d "$FOOBAR_DIR/foo_ui_panels" ]; then
  for f in "$FOOBAR_DIR/foo_ui_panels"/*.txt; do
    [ -e "$f" ] || [ -L "$f" ] || continue
    f_name="$(basename "$f")"
    if [ "$f_name" != "main.txt" ]; then
      mkdir -p "$BACKUP_DIR/foo_ui_panels"
      mv "$f" "$BACKUP_DIR/foo_ui_panels/$f_name"
      BACKED_UP=1
    fi
  done
fi

if [ "$BACKED_UP" -eq 1 ]; then
  ok "Đã sao lưu bản cũ vào ${C_DIM}$BACKUP_DIR${C_RESET}"
else
  info "Chưa có bản cài cũ — cài mới."
fi

# ---- 4. Install -----------------------------------------------------------------------------
has_component() { # $1 = component name
  if [ -d "$FOOBAR_DIR/user-components/$1" ] && [ -d "$FOOBAR_DIR/user-components/$1/$1.component" ]; then return 0; fi
  for app in "/Applications/foobar2000.app" "$HOME/Applications/foobar2000.app"; do
    if [ -d "$app" ] && find "$app" -maxdepth 6 -name "$1.component" 2>/dev/null | grep -q .; then return 0; fi
  done
  return 1
}

install_component() { # $1 = name, $2 = version, $3 = package filename in components/
  c_name="$1"; c_ver="$2"; c_pkg="$SRC/components/$3"
  c_dest="$FOOBAR_DIR/user-components/$c_name"
  if [ ! -f "$c_pkg" ]; then
    warn "Thiếu gói component $3 trong components/ — bỏ qua cài tự động $c_name."
    return 1
  fi
  COMP_TMP="$(mktemp -d "${TMPDIR:-/tmp}/foobarreborn-comp.XXXXXX")"
  if ! unzip -q "$c_pkg" "mac/$c_name.component/*" -d "$COMP_TMP" 2>/dev/null; then
    rm -rf "$COMP_TMP"; COMP_TMP=""
    warn "Không giải nén được $3 — bỏ qua cài tự động $c_name."
    return 1
  fi
  c_src="$COMP_TMP/mac/$c_name.component"
  if [ ! -f "$c_src/Contents/MacOS/$c_name" ]; then
    rm -rf "$COMP_TMP"; COMP_TMP=""
    warn "Gói $3 không chứa mac/$c_name.component hợp lệ — bỏ qua cài tự động $c_name."
    return 1
  fi
  if [ "$FORCE_COMPONENTS" = "1" ] && [ -d "$c_dest/$c_name.component" ]; then
    backup_path "user-components/$c_name"
    ok "Đã sao lưu component cũ $c_name vào ${C_DIM}$BACKUP_DIR/user-components/$c_name${C_RESET}"
  fi
  mkdir -p "$c_dest"
  rm -rf "$c_dest/$c_name.component"
  cp -Rp "$c_src" "$c_dest/$c_name.component"
  rm -rf "$COMP_TMP"; COMP_TMP=""
  chmod +x "$c_dest/$c_name.component/Contents/MacOS/$c_name"
  xattr -dr com.apple.quarantine "$c_dest" 2>/dev/null || true
  if [ -x "$c_dest/$c_name.component/Contents/MacOS/$c_name" ]; then
    ok "Component $c_name $c_ver: $c_dest/$c_name.component/"
    return 0
  fi
  warn "Cài $c_name chưa đầy đủ — thiếu $c_dest/$c_name.component/Contents/MacOS/$c_name"
  return 1
}

# Panels UI (reborn) on macOS uses the single skin placed directly in
#   $FOOBAR_DIR/foo_ui_panels/      (default when Skins root folder is empty)
# while existing profiles that set Skins root = $FOOBAR_DIR and Active skin = AppleMusicCD
# keep loading $FOOBAR_DIR/AppleMusicCD/ (verified in foo_ui_panels.log).
SKIN_ROOT="$FOOBAR_DIR/foo_ui_panels"
rm -rf "$SKIN_ROOT/main.txt" "$SKIN_ROOT/foo_ui_panels.ini" "$SKIN_ROOT/js" "$SKIN_ROOT/images" "$SKIN_ROOT/preview.png" "$SKIN_ROOT/webview-ui"
mkdir -p "$SKIN_ROOT"
cp -Rp "$SRC/$SKIN/." "$SKIN_ROOT/"
ok "Skin (mặc định Panels UI): $SKIN_ROOT/"

rm -rf "$FOOBAR_DIR/$SKIN"
mkdir -p "$FOOBAR_DIR/$SKIN"
cp -Rp "$SRC/$SKIN/." "$FOOBAR_DIR/$SKIN/"
ok "Skin: $FOOBAR_DIR/$SKIN/"

if [ -d "$FOOBAR_DIR/foo_ui_panels/$SKIN" ]; then
  rm -rf "$FOOBAR_DIR/foo_ui_panels/$SKIN"
  mkdir -p "$FOOBAR_DIR/foo_ui_panels/$SKIN"
  cp -Rp "$SRC/$SKIN/." "$FOOBAR_DIR/foo_ui_panels/$SKIN/"
  ok "Đã đồng bộ bản cũ trong foo_ui_panels/$SKIN/."
fi

mkdir -p "$FOOBAR_DIR/webview-ui/AppleMusicVinyl"
cp -p "$SRC/webview-ui/AppleMusicVinyl/index.html" "$FOOBAR_DIR/webview-ui/AppleMusicVinyl/index.html"
ok "Giao diện WebView: $FOOBAR_DIR/webview-ui/AppleMusicVinyl/index.html"

[ -f "$SKIN_ROOT/main.txt" ] || fail "Cài đặt không thành công: thiếu foo_ui_panels/main.txt"
[ -f "$FOOBAR_DIR/$SKIN/main.txt" ] || fail "Cài đặt không thành công: thiếu $SKIN/main.txt"
[ -s "$FOOBAR_DIR/webview-ui/AppleMusicVinyl/index.html" ] || fail "Cài đặt không thành công: thiếu index.html"

# ---- 5. Install bundled components (foo_ui_panels, foo_js_panel) -----------------------------
for spec in \
  "foo_ui_panels|1.31.0|foo_ui_panels_1.31.0.fb2k-component" \
  "foo_js_panel|1.20.0|foo_js_panel_1.20.0.fb2k-component"; do
  c_name="${spec%%|*}"
  c_rest="${spec#*|}"
  c_ver="${c_rest%%|*}"
  c_pkg="${c_rest#*|}"
  if [ "$FORCE_COMPONENTS" = "1" ] || ! has_component "$c_name"; then
    install_component "$c_name" "$c_ver" "$c_pkg" || true
  else
    info "Component $c_name đã có — giữ nguyên (dùng FORCE_COMPONENTS=1 để cài lại)."
  fi
done

# ---- 6. Component checks --------------------------------------------------------------------
printf '\n%sThành phần cần thiết:%s\n' "$C_BOLD" "$C_RESET"
MISSING=0
if has_component foo_ui_panels; then
  ok "Panels UI (reborn) — foo_ui_panels đã cài"
else
  warn "Chưa thấy Panels UI (reborn) — foo_ui_panels. Cài component này trong Preferences → Components."
  MISSING=1
fi
if has_component foo_js_panel; then
  ok "JS Panel — foo_js_panel đã cài"
else
  warn "Chưa thấy JS Panel — foo_js_panel. Cần component này để hiện giao diện Liquid Glass (Web Panel)."
  MISSING=1
fi

# ---- 6b. Activate Panels UI (reborn) on a fresh profile -------------------------------
# foobar2000 macOS stores the user interface module in configStrings "ui.module".
# Default UI is used when the key is absent. Only set it when foobar2000 is NOT running,
# the profile is fresh (or has never chosen a UI module), and never overwrite a value.
PANELS_UI_GUID="6F0A1B2C-3D4E-4F50-9A1B-2C3D4E5F6071"
UI_MODULE_NOTE=""
activate_ui_module() {
  command -v sqlite3 >/dev/null 2>&1 || { UI_MODULE_NOTE="prefs"; return 0; }
  db="$FOOBAR_DIR/config.sqlite"
  if command -v lsof >/dev/null 2>&1; then
    if { [ -e "$FOOBAR_DIR/running" ] && lsof -t "$FOOBAR_DIR/running" >/dev/null 2>&1; } || \
       { [ -e "$db" ] && lsof -t "$db" >/dev/null 2>&1; }; then
      UI_MODULE_NOTE="running"
      return 0
    fi
  else
    case "$FOOBAR_DIR" in
      "$HOME/Library/foobar2000-v2")
        if pgrep -x foobar2000 >/dev/null 2>&1; then
          UI_MODULE_NOTE="running"
          return 0
        fi
        ;;
    esac
  fi
  if [ -e "$db" ]; then
    if ! sqlite3 -readonly "$db" "SELECT 1 FROM configStrings LIMIT 1;" >/dev/null 2>&1; then
      return 0
    fi
    current="$(sqlite3 -readonly "$db" "SELECT value FROM configStrings WHERE name = 'ui.module';" 2>/dev/null || true)"
    if [ -n "$current" ]; then
      if [ "$current" = "$PANELS_UI_GUID" ]; then
        ok "User interface module: Panels UI (reborn) đã bật."
      else
        info "Giữ nguyên User interface module hiện tại của hồ sơ."
        UI_MODULE_NOTE="other"
      fi
      return 0
    fi
    mkdir -p "$BACKUP_DIR"
    cp -p "$db" "$BACKUP_DIR/config.sqlite"
    if sqlite3 "$db" "INSERT OR REPLACE INTO configStrings (name, value) VALUES ('ui.module', '$PANELS_UI_GUID');" >/dev/null 2>&1; then
      ok "Đã bật Panels UI (reborn) làm User interface module cho hồ sơ mới."
    else
      UI_MODULE_NOTE="prefs"
    fi
    return 0
  fi
  if [ "$PROFILE_FRESH" -ne 1 ]; then
    UI_MODULE_NOTE="prefs"
    return 0
  fi
  if sqlite3 "$db" <<SQL
CREATE TABLE config ( name TEXT UNIQUE PRIMARY KEY NOT NULL, value INTEGER);
INSERT OR REPLACE INTO config (name, value) VALUES ('version', 1);
INSERT OR REPLACE INTO config (name, value) VALUES ('version2', 2);
CREATE TABLE configStrings ( name TEXT UNIQUE PRIMARY KEY NOT NULL, value TEXT);
CREATE TABLE configInts ( name TEXT UNIQUE PRIMARY KEY NOT NULL, value INTEGER);
CREATE TABLE configBlobs ( name TEXT UNIQUE PRIMARY KEY NOT NULL, value BLOB);
CREATE TABLE configReals ( name TEXT UNIQUE PRIMARY KEY NOT NULL, value REAL);
INSERT OR REPLACE INTO configStrings (name, value) VALUES ('ui.module', '$PANELS_UI_GUID');
SQL
  then
    ok "Đã bật Panels UI (reborn) làm User interface module cho hồ sơ mới."
  else
    rm -f "$db"
    UI_MODULE_NOTE="prefs"
  fi
}
activate_ui_module

# ---- 7. Next steps --------------------------------------------------------------------------
printf '\n%sHoàn tất.%s Các bước tiếp theo:\n' "$C_BOLD$C_GREEN" "$C_RESET"
info "  1. Mở (hoặc khởi động lại) foobar2000 — skin ${C_BOLD}$SKIN${C_RESET} sẽ tự hiện."
if [ "$UI_MODULE_NOTE" = "running" ]; then
  info "  2. Nếu foobar2000 đang ở giao diện mặc định: thoát hẳn foobar2000 rồi chạy lại lệnh cài này, hoặc vào Preferences → Display → User interface module → chọn Panels UI (reborn)."
elif [ -n "$UI_MODULE_NOTE" ]; then
  info "  2. Nếu giao diện chưa đổi: Preferences → Display → User interface module → chọn Panels UI (reborn), rồi khởi động lại foobar2000 (skin đã nằm sẵn trong $SKIN_ROOT/)."
fi
info "  Không cần chọn skin: Panels UI (reborn) tự dùng $SKIN_ROOT/ (Skins root folder để trống, Main script tự động = main.txt)."
info "  Nếu skin chưa cập nhật: chuột phải lên panel → Reload, hoặc mở lại foobar2000."
if [ "$BACKED_UP" -eq 1 ]; then
  info ""
  info "${C_DIM}Khôi phục bản cũ nếu cần: chép lại từ $BACKUP_DIR${C_RESET}"
fi
if [ "$MISSING" -eq 1 ]; then
  info ""
  warn "Một số component còn thiếu — xem cảnh báo ở trên."
fi
printf '\n'
