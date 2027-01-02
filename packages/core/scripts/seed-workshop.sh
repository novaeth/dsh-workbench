#!/usr/bin/env bash
set -euo pipefail

DSH_HOME="${DSH_HOME:-$HOME/.dsh}"
WORKBENCH_HOME="${DSH_WORKBENCH_HOME:-$DSH_HOME/${WORKBENCH_PROFILE:-workbench}}"
export DSH_HOME
export DSH_WORKBENCH_HOME="$WORKBENCH_HOME"
SELF="${BASH_SOURCE[0]}"
while [ -L "$SELF" ]; do
  SELF="$(cd "$(dirname "$SELF")" && pwd -P)/$(readlink "$SELF")"
done
REPO_DIR="$(cd "$(dirname "$SELF")/.." && pwd -P)"
case "${1:-full}" in
  entry) MODE="entry" ;;
  sync) MODE="sync" ;;
  full | skeleton) MODE="full" ;;
  *)
    echo "seed-workshop: 未知模式 '${1}'（可用：entry、sync、full、skeleton）" >&2
    exit 1
    ;;
esac

if [ "$MODE" != "sync" ]; then
  ENTRY_DIR="$WORKBENCH_HOME/bin"
  mkdir -p "$ENTRY_DIR"
  rm -f "$ENTRY_DIR/dsh-wb-module"
  cat >"$ENTRY_DIR/dsh-wb-module" <<EOF
#!/bin/sh
BIN="$WORKBENCH_HOME/diy/node_modules/.bin/dsh-wb-module"
MJS="$WORKBENCH_HOME/diy/node_modules/@dsh-workbench/module-tools/bin/dsh-wb-module.mjs"
NODE="${DSH_WB_NODE:-}"
if [ -n "\$NODE" ] && [ -x "\$NODE" ] && [ -f "\$MJS" ]; then exec "\$NODE" "\$MJS" "\$@"; fi
if [ -x "\$BIN" ]; then exec "\$BIN" "\$@"; fi
if command -v pnpm >/dev/null 2>&1; then
  exec pnpm --dir "$WORKBENCH_HOME/diy" exec dsh-wb-module "\$@"
fi
echo "dsh-wb-module: 工坊的依赖还没装 —— 先跑 dsh-workbench setup" >&2
exit 127
EOF
  chmod +x "$ENTRY_DIR/dsh-wb-module"
fi

NODE_BIN="${DSH_WB_NODE:-}"
if [ -z "$NODE_BIN" ] || [ ! -x "$NODE_BIN" ]; then
  NODE_BIN="node"
fi
exec "$NODE_BIN" "$REPO_DIR/scripts/seed-workshop-runner.mjs" "$MODE"
