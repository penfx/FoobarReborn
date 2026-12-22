#!/bin/bash
# FoobarReborn — double-click installer for macOS
cd "$(dirname "$0")" || exit 1
if [ -f ./install.sh ]; then
  bash ./install.sh
else
  curl -fsSL https://raw.githubusercontent.com/penfx/FoobarReborn/main/install.sh | bash
fi
STATUS=$?
printf '\n'
read -r -p "Nhấn Enter để đóng cửa sổ..." _ </dev/tty || true
exit $STATUS
