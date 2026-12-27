# 工作台调试场景 E2E

用 Playwright 在真实浏览器里跑 `dev-plugin` 的全部调试场景。每个场景都有独立的 `verify`：打开对应面、执行动作、断言该场景必须出现/不能出现的内容；缺 `verify` 直接失败，新增场景不补验收就进不了 CI。测试只通过 `dev-plugin` 已有的场景控制面制造状态，断言只看工作台 UI。

## 先决条件

```bash
pnpm install
pnpm run build:libs
pnpm --filter @dsh-workbench/dev-plugin run build
```

`dsh` 要在 `PATH` 上，版本要满足工作台的 `engines.dsh`。默认 `web` 目标会新建一个临时 `DSH_HOME`，把工作台和 `dev-plugin` 以 link 方式安装到 `dev-scenes` profile，然后起一个独立端口的工作台。

## 命令

```bash
pnpm e2e:scenes     # 163 个场景逐场景验收 + 完整性门禁 + 分组断言
pnpm e2e:flows      # 审计复现流程
pnpm e2e:lifecycle  # 停用 / 重新启用工作台（issue #11 场景）
pnpm e2e            # 三个项目都跑
pnpm e2e:report     # 打开 HTML 报告
pnpm e2e:typecheck  # 只做 TypeScript 检查
pnpm e2e:failed     # 只重跑上一次失败的用例
WB_E2E_SHARDS=3 pnpm e2e:parallel  # 3 个分片并行（各自一套 dsh + Chrome）
```

`e2e:parallel` 按**分类**（场景分组 `Group / id` 的前半段）把用例切成 N 份，每份一套独立的
`tests/e2e/.runtime/shard-<n>` 与 `tests/e2e/reports/shard-<n>`（`WB_E2E_RUNTIME_DIR` /
`WB_E2E_REPORTS_DIR` 可覆盖），各自起一个 `dsh` + 一个 Chrome，场景状态与端口互不干扰；
分片的 HTML 报告在 `tests/e2e/reports/shard-<n>/html`。

CI 上每台机器跑全部场景（`pnpm e2e:scenes`，不分片）；需要手动分片时仍可
`WB_E2E_SHARD=2/3 pnpm e2e:shard` 只跑第 2 片（清单不在时先用一条用例把 `.runtime` 准备出来）。

分片按“分类总条数”贪心分配（大分类先落位），不会把同一个分类拆到两个分片里；先跑过一次
`pnpm e2e:scenes`（`.runtime/scenes.json` 在）之后才能列出用例。代价是每个分片首跑都要准备
自己的临时 `DSH_HOME`，之后用 `WB_E2E_REUSE_HOME=1` 复用。

## 三种目标

### web（默认）

```bash
pnpm e2e:scenes
```

会准备 `tests/e2e/.runtime/dsh-home`、起 `dsh dev-scenes --port <free> --no-open`、从启动日志解析 token URL、登录并保存 `storageState`。第一次会创建 profile、装工作台，并把钉住的 opencli 隔离运行时 `npm install` 到 `tests/e2e/.runtime/dsh-home/workbench/opencli`（需要 npm 网络；之后可复用）：

```bash
WB_E2E_REUSE_HOME=1 pnpm e2e:scenes
```

## 停用 / 重新启用（issue #11）

`specs/disable-restart.spec.ts` 复刻用户报的那条路：装好工作台和一个模块 → 在插件页把
`@dsh-workbench/core` 的开关关掉 → 停进程 → 用同一份 profile 重启 → 断言 dsh 仍然能启动。

- 首启后 profile patch 里要有 `wb-hello`；停用后这些模块行要被写成 `disabled: true`
  （工作台不在图里时，模块客户端 require 不到它的 kit）。
- 重启后页面不能停在 `Loading plugins…` 遮罩，不能出现 `Failed to load plugins`，
  也不能有 `did not activate` / `import failed` 的 console 警告。
- 再回到插件页启用，工作台与模块行都要恢复。

它用独立的 `tests/e2e/.runtime/dsh-home-disable-restart`，不和 `dev-scenes` 共用 profile；
每次也会预装 opencli，所以启动页能走完。

### attach（接正在跑的工作台）

```bash
WB_BASE_URL=http://127.0.0.1:3081 \
WB_LOGIN_URL='http://127.0.0.1:3081/?token=...' \
pnpm e2e:attach
```

也可以只给 `WB_STORAGE_STATE`（Playwright storageState 文件）。不启动新进程。

### desktop（接 Desktop）

```bash
node tests/e2e/scripts/install-desktop-plugin.mjs
# 重启 Desktop，并带 --remote-debugging-port=9222 启动
WB_CDP_URL=http://127.0.0.1:9222 pnpm e2e:desktop
```

Desktop 必须已经装好工作台和 `dev-plugin`（都由插件页安装）；`patch-desktop-locale.mjs` 只把中文写进 `desktop` profile 的 `cordis.patch.yml`，不碰 `package.json` —— 那个文件由 Electron 独占管理。

## CI

`.github/workflows/e2e.yml` 在 macOS 15 和 Windows Server 2025 上分别运行 web 与真实 Desktop。触发时机是 PR、推送到 `main`、每周一和手动 `workflow_dispatch`；推 `main` 后不需要再手动触发。web 任务把 `dsh` 固定到 `tests/e2e/versions.json`，并用 `tests/e2e/scripts/prepare-chrome.mjs` 下载与 desktop-smoke fixture 一致的 Chrome for Testing。Desktop 任务复用 `desktop-smoke` 的固定版本安装包与 CDP 探针：安装 Desktop、把本地工作台与 `dev-plugin` 装入该配置、以远程调试端口启动，再运行 `WB_E2E_TARGET=desktop pnpm e2e`。未安装 CFT 时也可以直接指定系统 Chrome：

```bash
WB_CHROME_EXECUTABLE="/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" pnpm e2e:scenes
```

这个 workflow 独立于 `pnpm run check`；先让 macOS / Windows 两个任务稳定运行，再考虑设为必需检查。

## 环境变量

| 变量 | 作用 |
|---|---|
| `WB_E2E_TARGET` | `web` / `attach` / `desktop`，默认 `web` |
| `WB_BASE_URL` | attach 目标的 base URL |
| `WB_LOGIN_URL` | attach 目标的 token 登录 URL |
| `WB_STORAGE_STATE` | 已保存的 Playwright storageState |
| `WB_CDP_URL` | Desktop 远程调试地址，默认 `http://127.0.0.1:9222` |
| `WB_CHROME_EXECUTABLE` | 指定 Chrome 可执行文件 |
| `WB_DSH_BIN` | 指定 `dsh` 命令 |
| `WB_E2E_REUSE_HOME` | `1` 时复用已有 profile/home |
| `WB_E2E_SKIP_OPENCLI` | `1` 时首启不预装 opencli；启动页会停在「先进入工作台」，用于本机没 npm 缓存时快速跑场景 |
| `WB_E2E_HEADFUL` | `1` 时有头运行；`pnpm e2e --headed` 也行 |
| `WB_FIXTURE_TIME_SCALE` | dev-plugin 夹具时间缩放，默认 `0.2`；`1` 恢复真实时长 |

## 结构

- `targets` 决定工作台从哪来（自管 web / attach / Desktop），只改这里，不改 spec。
- `fixtures` 提供 `appPage`、`workbench`、`setScene`、`consoleErrors`，以及每个测试结束重置回 `real`。
- `expectations/scenes.ts` 汇总各组场景的独立验收；`expectations/<group>.ts` 放该组场景的 surface、动作和断言。
- `specs/scenes.spec.ts` 从控制面清单生成，一场景一个 test；没有 `verify` 的场景会失败。
- `specs/coverage.spec.ts` 是完整性门禁：163 个可测场景必须一一有验收，验收也不能对应不存在的场景。
- `specs/groups` 是分组加深断言；`specs/flows` 是手写交互流程；`specs/disable-restart.spec.ts` 是停用 / 重新启用的独立进程场景（自己的 profile 与端口）。
- `lib/assertions.ts` 放就绪、入口边界和 surface 打开；`lib/verify.ts` 放正文/角色/动作断言和添加模块动作。

## 失败产物

每个失败测试会自动附带：

- 截图：`tests/e2e/reports/screenshots`
- trace：`tests/e2e/reports/traces`
- 页面正文：Playwright attachment
- 工作台启动日志：`tests/e2e/reports/workbench.log`
- HTML/JSON 报告：`tests/e2e/reports/html`、`tests/e2e/reports/results.json`

## 时间与超时

`WB_FIXTURE_TIME_SCALE` 只缩放 `dev-plugin` 夹具的 phase / 延迟，不改产品常量。17–45 秒的 slow 场景默认按 `0.2` 快进；`slow-live` 的现场 20 秒动作同样缩放。`audit-working-forever` 不在浏览器里等 10 分钟：10 分钟超时由 [`market-journal.test.ts`](../../packages/core/src/modules/panels/model/__tests__/market-journal.test.ts) 的单测覆盖，E2E 用夹具直接呈现超时后的「上次操作中断」终态。要看真实时长时，单独跑一次 real-time smoke：

```bash
WB_FIXTURE_TIME_SCALE=1 pnpm e2e:scenes --grep 'slow-live'
```

场景状态是服务端全局的，所以默认 `workers: 1`、串行执行；要并行按 CI job 分片，每个 job 自己的 `DSH_HOME` 和端口。
