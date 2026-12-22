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
if [ ! -d "$FOOBAR_DIR" ]; then
  info "Chưa có thư mục cấu hình foobar2000: $FOOBAR_DIR — sẽ tạo mới."
fi
mkdir -p "$FOOBAR_DIR"
mkdir -p "$FOOBAR_DIR/user-components"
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

# Panels UI (reborn) on macOS loads skins straight from the profile folder:
#   $FOOBAR_DIR/AppleMusicCD   (verified in foo_ui_panels.log: "loading skin .../foobar2000-v2/AppleMusicCD")
rm -rf "$FOOBAR_DIR/$SKIN"
mkdir -p "$FOOBAR_DIR/$SKIN"
cp -Rp "$SRC/$SKIN/." "$FOOBAR_DIR/$SKIN/"
ok "Skin: $FOOBAR_DIR/$SKIN/"

if [ -d "$FOOBAR_DIR/foo_ui_panels/$SKIN" ]; then
  rm -rf "$FOOBAR_DIR/foo_ui_panels/$SKIN"
  mkdir -p "$FOOBAR_DIR/foo_ui_panels/$SKIN"
  cp -Rp "$SRC/$SKIN/." "$FOOBAR_DIR/foo_ui_panels/$SKIN/"
  ok "Đã đồng bộ bản cũ trong foo_ui_panels/$SKIN/ (Panels UI trên macOS dùng $FOOBAR_DIR/$SKIN)."
fi

mkdir -p "$FOOBAR_DIR/webview-ui/AppleMusicVinyl"
cp -p "$SRC/webview-ui/AppleMusicVinyl/index.html" "$FOOBAR_DIR/webview-ui/AppleMusicVinyl/index.html"
ok "Giao diện WebView: $FOOBAR_DIR/webview-ui/AppleMusicVinyl/index.html"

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

# ---- 7. Next steps --------------------------------------------------------------------------
printf '\n%sHoàn tất.%s Các bước tiếp theo:\n' "$C_BOLD$C_GREEN" "$C_RESET"
info "  1. Mở (hoặc khởi động lại) foobar2000."
info "  2. Preferences → Display → Panels UI (reborn) → chọn skin ${C_BOLD}$SKIN${C_RESET}."
info "  3. Nếu giao diện chưa đổi: chuột phải lên panel → Reload, hoặc chọn lại skin $SKIN."
if [ "$BACKED_UP" -eq 1 ]; then
  info ""
  info "${C_DIM}Khôi phục bản cũ nếu cần: chép lại từ $BACKUP_DIR${C_RESET}"
fi
if [ "$MISSING" -eq 1 ]; then
  info ""
  warn "Một số component còn thiếu — xem cảnh báo ở trên."
fi
printf '\n'
