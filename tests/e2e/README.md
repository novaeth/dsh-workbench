# 工作台调试场景 E2E

用 Playwright 在真实浏览器里跑 `dev-plugin` 的全部调试场景，另加审计复现的交互流程。测试只通过 `dev-plugin` 已有的场景控制面制造状态，断言只看工作台 UI。

## 先决条件

```bash
pnpm install
pnpm run build:libs
pnpm --filter @dsh-workbench/dev-plugin run build
```

`dsh` 要在 `PATH` 上，版本要满足工作台的 `engines.dsh`。默认 `web` 目标会新建一个临时 `DSH_HOME`，把工作台和 `dev-plugin` 以 link 方式装进 `dev-scenes` profile，然后起一个独立端口的工作台。

## 命令

```bash
pnpm e2e:scenes     # 全量场景冒烟 + 分组断言
pnpm e2e:flows      # 审计复现流程
pnpm e2e            # 两者都跑
pnpm e2e:report     # 打开 HTML 报告
pnpm e2e:typecheck  # 只做 TypeScript 检查
```

## 三种目标

### web（默认）

```bash
pnpm e2e:scenes
```

会准备 `tests/e2e/.runtime/dsh-home`、起 `dsh dev-scenes --port <free> --no-open`、从启动日志解析 token URL、登录并保存 `storageState`。第一次会创建 profile、装工作台，并把钉住的 opencli 隔离运行时 `npm install` 到 `tests/e2e/.runtime/dsh-home/workbench/opencli`（需要 npm 网络；之后可复用）：

```bash
WB_E2E_REUSE_HOME=1 pnpm e2e:scenes
```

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

Desktop 必须已经装好工作台；`install-desktop-plugin.mjs` 只负责把 `dev-plugin` 写进 `desktop` profile，重启后生效。

## CI

`.github/workflows/e2e.yml` 在 macOS 15 和 Windows Server 2025 上跑 `pnpm e2e`（全量场景 + 审计流程）。它在 workflow 里把 `dsh` 钉到 `tests/e2e/versions.json`，并用 `tests/e2e/scripts/prepare-chrome.mjs` 下载与 desktop-smoke fixture 一致的 Chrome for Testing；本地没装 CFT 时也可以直接指定系统 Chrome：

```bash
WB_CHROME_EXECUTABLE="/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" pnpm e2e:scenes
```

这个 workflow 是独立套件，不并进 `pnpm run check`；先把 macOS / Windows 两条腿跑稳，再考虑设为 required。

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
| `WB_E2E_HEADFUL` | `1` 时有头运行；`pnpm e2e --headed` 也行 |

## 结构

- `targets` 决定工作台从哪来（自管 web / attach / Desktop），只改这里，不改 spec。
- `fixtures` 提供 `appPage`、`workbench`、`setScene`、`consoleErrors`，以及每个测试结束重置回 `real`。
- `expectations/scenes.ts` 只写例外：跳过原因、console 白名单。
- `specs/scenes.spec.ts` 从控制面清单生成，一场景一个 test；新场景自动出现。
- `specs/groups` 是分组加深断言；`specs/flows` 是手写交互流程。
- `lib/assertions.ts` 放就绪、入口边界、分组标记和 console 白名单断言。

## 失败产物

每个失败测试会自动附带：

- 截图：`tests/e2e/reports/screenshots`
- trace：`tests/e2e/reports/traces`
- 页面正文：Playwright attachment
- 工作台启动日志：`tests/e2e/reports/workbench.log`
- HTML/JSON 报告：`tests/e2e/reports/html`、`tests/e2e/reports/results.json`

场景状态是服务端全局的，所以默认 `workers: 1`、串行执行；要并行按 CI job 分片，每个 job 自己的 `DSH_HOME` 和端口。
