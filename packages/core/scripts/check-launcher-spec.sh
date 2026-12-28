#!/usr/bin/env bash
#
# 启动器"装哪一份"的探针（selfcheck 调它）：**仓库副本**以 link 装本目录，**装出来的那份**按
# 源上那个版本区间装 —— 后者就算正好落在某个 git 仓库里也一样。
#
# 为什么必须钉：`git rev-parse --show-toplevel` 只说明"**某个祖先目录**是个仓库"。装出来的那份
# 完全可能刚好在某个仓库里（`$HOME` 本身是 dotfiles 仓库、而 npm 前缀就在 `$HOME` 下，最常见），
# 判错的症状是市场里工作台那一行打上「本地」标——顺带不比对源、
# 不给更新；`npm i -g …@latest` 之后 profile 指向的东西还会悄悄变。全程不报错。
#
# 四格：① 装出来的那份在一个空 git 仓库里 → 走源上那支 ② 同一份不在任何仓库里 → 走源上那支
#      ③ 工作树里那份（package.json 被那个仓库跟踪）→ 走仓库副本那支
#      ④ 已经装坏的机器（profile 里那条 link: 正指着装出来的那份）→ 重跑 setup 改回版本区间并说明
#
# 只跑启动器自己那两步（`seed-profile.sh` + `dsh plugin add`），dsh 与 pnpm 都是假的：
# 假 dsh 把 profile 骨架摆好、并把"装的是哪条 spec"照 pnpm 的做法写进 profile 清单；
# 假 pnpm 按工坊清单里的目标版本把三个包"装上"。
#
# 用法: bash scripts/check-launcher-spec.sh   # 成功打印 ALL OK，失败打印 FAIL: ...

set -uo pipefail

SELF_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd -P)"
PKG_DIR="$(cd "$SELF_DIR/.." && pwd -P)"
SHARED_DIR="$(cd "$PKG_DIR/../shared" && pwd -P)"
WHICH_DIR="$(cd "$PKG_DIR/node_modules/which" && pwd -P)"
PKG_VERSION="$(node -p "require('$PKG_DIR/package.json').version")"
# 版本下限门禁要的是 `>=X`：假 dsh 直接报那个 X（正好够）。
DSH_FLOOR="$(node -p "require('$PKG_DIR/package.json').engines?.dsh ?? ''" 2>/dev/null || true)"
FAKE_DSH_VERSION="$(printf '%s' "$DSH_FLOOR" | sed -E 's/^>=[[:space:]]*//; s/[[:space:]].*$//')"

work="$(mktemp -d)"; trap 'rm -rf "$work"' EXIT
fail() { echo "FAIL: $1"; exit 1; }

fake_bin() {
  mkdir -p "$1"
  cat >"$1/dsh" <<'SH'
#!/usr/bin/env bash
if [ "${1:-}" = "--version" ]; then echo "$FAKE_DSH_VERSION"; exit 0; fi
if [ "${1:-}" = "plugin" ]; then
  shift; profile=""; spec=""; action=""
  while [ $# -gt 0 ]; do
    case "$1" in
      --profile) profile="$2"; shift 2 ;;
      add) action=add; shift; spec="${1:-}"; shift ;;
      *) shift ;;
    esac
  done
  [ -n "$profile" ] || exit 0
  [ -n "$spec" ] || exit 0
  WB_MANIFEST="$FAKE_DSH_HOME/profiles/$profile/package.json" WB_SPEC="$spec" node -e '
const fs = require("node:fs");
const file = process.env.WB_MANIFEST;
const manifest = JSON.parse(fs.readFileSync(file, "utf8"));
manifest.dependencies = { ...(manifest.dependencies ?? {}), "@dsh-workbench/core": process.env.WB_SPEC };
fs.writeFileSync(file, JSON.stringify(manifest, null, 2) + "\n");
'
  exit 0
fi
profile="${1:-}"
[ -n "$profile" ] || exit 0
mkdir -p "$FAKE_DSH_HOME/profiles/$profile"
printf '{"name":"%s","dependencies":{},"dsh":{"profile":{"bundles":[]}}}\n' "$profile" \
  >"$FAKE_DSH_HOME/profiles/$profile/package.json"
printf '# profile patch（假 dsh 摆的骨架）\n[]\n' >"$FAKE_DSH_HOME/profiles/$profile/cordis.patch.yml"
exit 0
SH
  cat >"$1/pnpm" <<'SH'
#!/bin/sh
if [ "${1:-}" = "--version" ] || [ "${1:-}" = "-v" ]; then echo "0.0.0-fake"; exit 0; fi
if [ "${FAKE_PNPM_FAIL:-}" = "1" ]; then echo "fake pnpm failed" >&2; exit 1; fi
[ -n "${FAKE_PNPM_DIY:-}" ] || exit 0
[ -f "$FAKE_PNPM_DIY/package.json" ] || exit 0
target="$(node -p "String(require('$FAKE_PNPM_DIY/package.json').devDependencies['@dsh-workbench/core'] ?? '').replace('^','')")"
[ -n "$target" ] || exit 0
for name in core module-tools shared; do
  mkdir -p "$FAKE_PNPM_DIY/node_modules/@dsh-workbench/$name"
  printf '{"name":"@dsh-workbench/%s","version":"%s"}\n' "$name" "$target" \
    >"$FAKE_PNPM_DIY/node_modules/@dsh-workbench/$name/package.json"
done
exit 0
SH
  chmod +x "$1/dsh" "$1/pnpm"
}

# $1=当成"启动器落点"的包目录 $2=格名 $3=（可选）先按这条写法把依赖写进 profile（造"已经装坏"的现场）
# → 打印那一格的 profile 目录
run_setup() {
  local pkg="$1" tag="$2" pre_dep="${3:-}"
  if [ $# -ge 3 ]; then shift 3; else shift $#; fi
  local bin="$work/$tag-bin" home="$work/$tag-home"
  mkdir -p "$home/profiles/web"
  printf '{"name":"web","dsh":{"profile":{"bundles":["@deepseek-ai/dsh-base","@deepseek-ai/dsh-web-app"]}}}\n' \
    >"$home/profiles/web/package.json"
  if [ -n "$pre_dep" ]; then
    mkdir -p "$home/profiles/probe"
    printf '{"name":"probe","dependencies":{"@dsh-workbench/core":"%s"},"dsh":{"profile":{"bundles":[]}}}\n' "$pre_dep" \
      >"$home/profiles/probe/package.json"
    printf '# profile patch（假 dsh 摆的骨架）\n[]\n' >"$home/profiles/probe/cordis.patch.yml"
  fi
  fake_bin "$bin"
  PATH="$bin:$PATH" \
    DSH_HOME="$home" WORKBENCH_PROFILE=probe \
    FAKE_DSH_HOME="$home" FAKE_DSH_VERSION="$FAKE_DSH_VERSION" \
    FAKE_PNPM_DIY="$home/workbench/diy" \
    bash "$pkg/bin/dsh-workbench" setup "$@" >"$work/$tag.out" 2>&1
  echo "$home"
}

# ① 装出来的那份，落在一个**空 git 仓库**里（$HOME 是 dotfiles 仓库那一类）
mkdir -p "$work/trap/lib/node_modules/@dsh-workbench"
cp -a "$PKG_DIR" "$work/trap/lib/node_modules/@dsh-workbench/core"
ln -s "$SHARED_DIR" "$work/trap/lib/node_modules/@dsh-workbench/shared"
ln -s "$WHICH_DIR" "$work/trap/lib/node_modules/which"
( cd "$work/trap" && git init -q . ) || fail "建不了那个 git 仓库"
home="$(run_setup "$work/trap/lib/node_modules/@dsh-workbench/core" trap)"
spec="$(node -p "require('$home/profiles/probe/package.json').dependencies['@dsh-workbench/core']")"
[ "$spec" = "@dsh-workbench/core@^$PKG_VERSION" ] ||
  fail "① 装出来的那份落在 git 仓库里时被判成了仓库副本（装的是 ${spec}）"
grep -q "仓库副本" "$work/trap.out" && fail "① 启动器说了「仓库副本」"

# ② 同一份不在任何仓库里（对照组：这支本来就在做对的事）
mkdir -p "$work/plain/lib/node_modules/@dsh-workbench"
cp -a "$PKG_DIR" "$work/plain/lib/node_modules/@dsh-workbench/core"
ln -s "$SHARED_DIR" "$work/plain/lib/node_modules/@dsh-workbench/shared"
ln -s "$WHICH_DIR" "$work/plain/lib/node_modules/which"
home="$(run_setup "$work/plain/lib/node_modules/@dsh-workbench/core" plain)"
spec="$(node -p "require('$home/profiles/probe/package.json').dependencies['@dsh-workbench/core']")"
[ "$spec" = "@dsh-workbench/core@^$PKG_VERSION" ] || fail "② 不在仓库里时也装错了（装的是 ${spec}）"

# ③ 工作树里那份（package.json 被这个仓库跟踪）→ 仓库副本那支
home="$(run_setup "$PKG_DIR" repo)"
spec="$(node -p "require('$home/profiles/probe/package.json').dependencies['@dsh-workbench/core']")"
[ "$spec" = "$PKG_DIR" ] || fail "③ 工作树里那份没以 link 装本目录（装的是 ${spec}）"
grep -q "仓库副本" "$work/repo.out" || fail "③ 工作树里那份没说「仓库副本」"

# ④ 已经装坏的机器：profile 里那条 link: 正指着我这份装出来的副本（旧版启动器判错的产物）
#    —— 重跑一次 setup 就该改回版本区间，并且说清改了什么（不然用户只看到"装好了"）。
home="$(run_setup "$work/trap/lib/node_modules/@dsh-workbench/core" heal \
  "link:$work/trap/lib/node_modules/@dsh-workbench/core")"
spec="$(node -p "require('$home/profiles/probe/package.json').dependencies['@dsh-workbench/core']")"
[ "$spec" = "@dsh-workbench/core@^$PKG_VERSION" ] || fail "④ 旧版留下的那条 link: 没被改回去（还是 ${spec}）"
grep -q "旧启动器判错的产物" "$work/heal.out" || fail "④ 改了却没说（用户看不到发生了什么）"

# ⑤ 新入口：一条命令以 web 为模板建新 profile（不再是五个环境变量）；数据根跟 web 共用
home="$(run_setup "$PKG_DIR" flags "" --from web --profile wb3)"
wb3_home="$home"
[ -f "$home/profiles/wb3/package.json" ] || fail "⑤ --from/--profile 没建出目标 profile"
spec="$(node -p "require('$home/profiles/wb3/package.json').dependencies['@dsh-workbench/core']")"
[ "$spec" = "$PKG_DIR" ] || fail "⑤ 目标 profile 没装对（装的是 ${spec}）"
grep -q -- "--profile wb3" "$work/flags.out" || fail "⑤ 没说清怎么启动新 profile"
patch="$home/profiles/wb3/cordis.patch.yml"
grep -q 'id: sandbox-policy' "$patch" && fail "⑤ setup 还在往 profile 里塞可写根（该由产品代码声明了）"
grep -q 'session-persistence-jsonl\|storage-json\|attachment-local' "$patch" &&
  fail "⑤ setup 还在往 profile 里写数据隔离层"

# ⑥ create 是交互入口；非终端下要明确拒绝，不能挂着等输入
if bash "$PKG_DIR/bin/dsh-workbench" create </dev/null >"$work/create.out" 2>&1; then
  fail "⑥ create 在非终端下没有拒绝"
fi
grep -q "交互终端" "$work/create.out" || fail "⑥ create 非终端下没说清为什么不能跑"

# ⑦ 没有本机 web 也能建：dsh 自带出厂 web 模板，seed 不该把「先跑 dsh web」当硬前提
home="$work/nosource-home"
mkdir -p "$home"
fake_bin "$work/nosource-bin"
PATH="$work/nosource-bin:$PATH" \
  DSH_HOME="$home" WORKBENCH_PROFILE=wb6 \
  FAKE_DSH_HOME="$home" FAKE_DSH_VERSION="$FAKE_DSH_VERSION" \
  FAKE_PNPM_DIY="$home/wb6/diy" \
  bash "$PKG_DIR/bin/dsh-workbench" setup --profile wb6 >"$work/nosource.out" 2>&1 ||
  fail "⑦ 没有 web 时 setup 失败"
[ -f "$home/profiles/wb6/package.json" ] || fail "⑦ 没有 web 时没建出 profile"
grep -q "本机还没有来源 profile" "$work/nosource.out" || fail "⑦ 没有 web 时没说清用了出厂模板"

# ⑧ `desktop` 只归 Desktop app 管：启动器（尤其 setup）不许碰它 —— setup 会往那个 profile
#    里装 bundle、补可写根，等于把 Desktop 自己那份 shell 配置改掉。拒掉，而且在落任何文件之前拒。
home="$work/desktop-home"
mkdir -p "$home/profiles/desktop"
printf '{"name":"dsh-profile-desktop"}\n' >"$home/profiles/desktop/package.json"
fake_bin "$work/desktop-bin"
if PATH="$work/desktop-bin:$PATH" \
  DSH_HOME="$home" FAKE_DSH_HOME="$home" FAKE_DSH_VERSION="$FAKE_DSH_VERSION" \
  bash "$PKG_DIR/bin/dsh-workbench" setup --profile desktop >"$work/desktop.out" 2>&1; then
  fail "⑧ --profile desktop 没有被拒"
fi
grep -q "Desktop app" "$work/desktop.out" || fail "⑧ 拒的时候没说清 desktop 归谁管"
[ -f "$home/profiles/desktop/cordis.patch.yml" ] && fail "⑧ 拒之前已经往 desktop 的 profile 写了东西"

# ⑨ 独立实例的端口写在 **profile** 里，不是只由启动器的 --port 决定：裸 `dsh workbench`
#    （不带 --port）起的是同一个实例，也得落在同一个端口上，否则掉回 dsh 的 3080 跟 dsh web 撞。
patch="$wb3_home/profiles/wb3/cordis.patch.yml"
grep -q '^- id: webserver$' "$patch" ||
  fail "⑨ setup 没把独立实例的端口写进 profile（裸 dsh workbench 会掉回 3080）"
grep -qF 'ctx.webStartup.port ?? (+process.env.WORKBENCH_PORT || 3081)' "$patch" ||
  fail "⑨ 端口行没保留 --port / WORKBENCH_PORT 的优先级"
grep -q 'webserver' "$PKG_DIR/cordis.patch.yml" &&
  fail "⑨ 端口写进了 bundle 层（会跟着工作台装进 dsh web 自己的 profile 与 Desktop）"
cp "$patch" "$work/wb3.patch.pinned"
DSH_HOME="$wb3_home" WORKBENCH_PROFILE=wb3 \
  bash "$PKG_DIR/scripts/seed-profile.sh" pin-port >"$work/pin.out" 2>&1 ||
  fail "⑨ pin-port 单跑失败（见 $work/pin.out）"
cmp -s "$patch" "$work/wb3.patch.pinned" || fail "⑨ pin-port 不幂等：第二次跑改了字节"
grep -q "已有 webserver 行" "$work/pin.out" || fail "⑨ 第二次跑没说清「一个字节没动」"

# ⑩ profile 里的 dsh 插件层：旧版装进来的那份必须被认出来，第三方插件不误伤
#
# 现场：旧版 `@dsh-workbench/shared` 把 dsh 包放在 `dependencies`（类型面用，ADR-0110），
# 装包时会跟着进 profile；dsh 一升级，预检就把这批旧插件逐个停用，启动只剩一句
# "N required plugins did not activate"。新装已经不会再带这棵树，这里只拦旧 profile。
make_fake_runtime() {
  local root="$1"
  mkdir -p "$root/node_modules/@deepseek-ai/dsh/node_modules/@deepseek-ai/dsh-session" \
    "$root/node_modules/.bin"
  printf '{"name":"@deepseek-ai/dsh","version":"%s"}\n' "$FAKE_DSH_VERSION" \
    >"$root/node_modules/@deepseek-ai/dsh/package.json"
  printf '{"name":"@deepseek-ai/dsh-session","version":"%s"}\n' "$FAKE_DSH_VERSION" \
    >"$root/node_modules/@deepseek-ai/dsh/node_modules/@deepseek-ai/dsh-session/package.json"
  fake_bin "$root/node_modules/@deepseek-ai/dsh/lib"
  ln -s ../@deepseek-ai/dsh/lib/dsh "$root/node_modules/.bin/dsh"
}

layer_home="$work/layer-home"
layer_rt="$work/layer-rt"
make_fake_runtime "$layer_rt"
mkdir -p "$layer_home/profiles/probe/node_modules/@deepseek-ai/dsh-session" \
  "$layer_home/profiles/probe/node_modules/@deepseek-ai/dsh-web-search-exa"
printf '{"name":"probe","dependencies":{},"dsh":{"profile":{"bundles":["@dsh-workbench/core"]}}}\n' \
  >"$layer_home/profiles/probe/package.json"
printf '{"name":"@deepseek-ai/dsh-session","version":"9.9.9"}\n' \
  >"$layer_home/profiles/probe/node_modules/@deepseek-ai/dsh-session/package.json"
printf '{"name":"@deepseek-ai/dsh-web-search-exa","version":"9.9.9"}\n' \
  >"$layer_home/profiles/probe/node_modules/@deepseek-ai/dsh-web-search-exa/package.json"

PATH="$layer_rt/node_modules/.bin:$PATH" DSH_HOME="$layer_home" FAKE_DSH_HOME="$layer_home" \
  FAKE_DSH_VERSION="$FAKE_DSH_VERSION" \
  bash "$PKG_DIR/bin/dsh-workbench" --profile probe >"$work/layer.out" 2>&1 &&
  fail "⑩ 插件层和运行时不同代，启动器没拒绝"
grep -q "dsh 插件层和运行时不是同一版" "$work/layer.out" ||
  fail "⑩ 拒绝时没说清是插件层不同代（见 $work/layer.out）"
grep -q "@deepseek-ai/dsh-session@9.9.9" "$work/layer.out" ||
  fail "⑩ 没列出对不上的那个包"
grep -q "dsh-web-search-exa" "$work/layer.out" &&
  fail "⑩ 把运行时里没有的第三方插件也当成插件层（会误伤）"
grep -q "dsh plugin --profile probe add @dsh-workbench/core" "$work/layer.out" ||
  fail "⑩ 没给重装工作台的修复命令"

# ⑪ 工坊依赖安装失败不阻断 setup：profile 照常建出，只留一条明确的工坊依赖失败提示
home="$work/wbfail-home"
mkdir -p "$home"
fake_bin "$work/wbfail-bin"
if ! PATH="$work/wbfail-bin:$PATH" \
  DSH_HOME="$home" WORKBENCH_PROFILE=wbfail \
  FAKE_DSH_HOME="$home" FAKE_DSH_VERSION="$FAKE_DSH_VERSION" \
  FAKE_PNPM_FAIL=1 \
  bash "$PKG_DIR/bin/dsh-workbench" setup --profile wbfail >"$work/wbfail.out" 2>&1; then
  fail "⑪ 工坊依赖失败把 setup 带崩了"
fi
[ -f "$home/profiles/wbfail/package.json" ] || fail "⑪ 工坊依赖失败时 profile 没建出来"
[ "$(grep -c "工坊依赖没有安装完成" "$work/wbfail.out")" = "1" ] ||
  fail "⑪ 工坊依赖失败提示不是恰好一条"

echo "ALL OK"
