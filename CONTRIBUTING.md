# Contributing

Thanks for helping. This is a pnpm workspace: the shell is
`packages/core` (published as `@dsh-workbench/core`), the shared contracts
live in `packages/shared`, module tooling in `packages/module-tools`, and
`packages/module-hello` is the smallest installable module.

Most documentation is written in Chinese; `CONTRIBUTING.md`, `SECURITY.md` and
`THIRD-PARTY-NOTICES.md` are in English. If you only need the quickest path:
install, run the gate, then read [`AGENTS.md`](AGENTS.md) for the repository
map and the six hard constraints.

## Prerequisites

- Node.js 22+ (CI uses the version in `.nvmrc`)
- pnpm 10 (`packageManager` in the root `package.json`; CI reads it, so the version lives there only)
- [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness) on `PATH`
  and at least one `dsh web` run, for the runtime/integration checks
- macOS, Linux or Windows; the shell is developed primarily on macOS

## Setup

```bash
git clone https://github.com/novaeth/dsh-workbench.git
cd dsh-workbench
pnpm install
pnpm run check
```

`pnpm run check` runs the one gate in this order:

<!-- doc-facts:begin gate-chain-inline -->
`lint:commit` → `build` → `check:deps` → `typecheck` → `lint` → `check:duplication` →
`check:swallow:strict` → `coverage` → `check:gates:target --fail-on-red` → `arch` →
`check:docs` → `check:copy:strict` → `check:runtimes` → `selfcheck` → `check:modules` →
`check:adapter-defaults` → `scripts/check-adapter-contract.mjs` →
`scripts/check-opencli-wire.mjs` → `check:release-packages` → `check:release-artifacts`
<!-- doc-facts:end gate-chain-inline -->

`pnpm run check` 默认不在第一个失败处停：互不依赖的判据照常运行，最后列出失败清单与各自的输出末尾；
依赖 `build` 的步骤在 `build` 失败时标为未运行。要恢复第一个失败就停，用 `--fail-fast`；只跑其中几条
用 `--only <名字,名字>`（没选中的依赖视为满足）。

`pnpm run dev` starts the workbench on `:3081` next to `dsh web` on `:3080` and
watches `packages/core/src/**`.

The gate builds before it typechecks: `packages/module-hello` imports the kit from
`@dsh-workbench/core/client`, and that is a build artifact (`client.js` and
`dist/types`, both ignored). `pnpm install` already runs a `prepare` that writes
the type surface, so editors and a per-package `typecheck` work right after
install; running one package's tests before any build does not, so run
`pnpm run build` once if you go that way.

### Tests fail to start with `Cannot find native binding`

`vitest` loads a native `@rolldown/binding-*` module. A Node binary built with the
hardened runtime and library validation (common for Node bundled inside a desktop app)
refuses to load it, because the module is only ad-hoc signed:

```text
mapping process and mapped file (non-platform) have different Team IDs
```

Use an official Node build instead of the bundled one — install Node 22+ and put it
first on `PATH`, or fetch one without touching the repo:

```bash
npx --yes --cache /tmp/wb-npm-cache node@24 -p "process.execPath"
```

Prepend that path's directory to `PATH` for the test command. Do not re-sign Node or
the binding to work around this.

Internal maintainers: the design docs and ADRs live in the private `private-docs/`
repo, cloned into the repo root as `private-docs/` (gitignored; ask a maintainer
for access). Public builds and the gate do not need it. The full command list is in
[`AGENTS.md`](AGENTS.md).

## Writing tests

Tests in `packages/core` describe **what the adapter protocol promises**, never how the
current adapter implements it. Use `fakeAdapterSet()` from `@dsh-workbench/shared/testing`
(or a double written against the port) and keep `@dsh-workbench/adapter-*` imports out of
`packages/core` entirely — S70 enforces this. Tests for adapter internals belong to the
adapter package that owns them. Test files live in a `__tests__/` folder next to the code
they cover — never scattered next to it (S73).

One deliberate exception is the browser bridge path: the DIY browser and record suites use
a port double that models a command-based runtime, and those suites may assert the command
line and window environment the double receives so the workbench's browser flow is covered
end to end. Adapter packages still own the real runtime's command grammar; WB-A3 keeps
adapter names out of `packages/core` production sources.

Assert **which key** the code used, not how the sentence reads. A UI assertion
should read the text from the dictionary (`dictionaries.zh['panels.market.…']`, or
`zh['env.bridge.…']`) or assert the key itself through a pass-through `t`; a bare
Chinese literal breaks every time the wording changes, and it does not prove the
copy is right either. Wording quality is covered once, in `packages/shared/src/i18n`
(keys aligned in both languages, no empty value, placeholders match) and by the
`wording` check for modules. Old test files migrate when a wording change touches
them — there is no bulk rewrite.

## Before you open a pull request

- Keep the change to one concern. A refactor and a behaviour change in one PR
  are hard to review.
- Run the gate on a **frozen tree**: record `git status --short` before and
  after `pnpm run check`. Do not run two gates at once — `check:standalone`
  temporarily renames `packages/core/src/`, and `coverage` rewrites
  `packages/core/coverage/`.
- Do not commit `dist/`, `coverage/`, `client.js`, probe output or machine
  specific paths. See [`.gitignore`](.gitignore).
- Commit messages follow Conventional Commits (`feat(scope): …`, `fix: …`,
  `chore: …`). A `commit-msg` hook rejects anything else, and `pnpm run check`
  lints the HEAD message through `pnpm run lint:commit`. The same check applies
  the wording term list (`.agents/skills/wording/TERMS.md`): colloquial words
  and terms banned everywhere in that list fail the message; put old copy you
  quote inside 「」 or backticks so it is skipped.
- New decisions get an ADR in the private `private-docs/` repo. Internal feature
  specs and work items live there too; they are not part of the public tree.
- Code comments are not allowed anywhere in the repo (JS / TS / CSS). The only
  exception is JSDoc attached to exported members of a public entry — the kit,
  `@dsh-workbench/core/contract` (types only), plus `@dsh-workbench/shared`'s
  `.` / `/host` / `/testing` — and tool
  directives (eslint / ts / vitest). The check derives that surface from the
  barrels and the kit object, so internal helper files get no exception. The
  "why" goes into an ADR, `CONTEXT.md`, or the feature spec. CSS carries none.
- UI is written as components with their own `.module.css`; dsh primitives are
  reused instead of re-drawn. See [`ARCHITECTURE.md`](ARCHITECTURE.md) §7.
- Modules must not import the shell's source, must ship a single client bundle,
  and must pass `dsh-wb-module check`. Start from
  [`packages/core/skills/workbench-module-diy/`](packages/core/skills/workbench-module-diy/SKILL.md).

## Releasing

`pnpm release` runs the full gate plus a mandatory changelog check that `--skip-gate`
cannot bypass. What ships is the `files` whitelist in `packages/core/package.json`;
the list and the checks around it are in [`ARCHITECTURE.md`](ARCHITECTURE.md) §9.1.
It applies to stable versions only: prereleases (`-beta`, `-rc`, …) skip
it. Before you start, `packages/docs/site/desktop/views/changelog.md` must
already contain a `## v<version>` section with content for the version being released;
after the release build, `packages/core/CHANGELOG.md` (shipped with
`@dsh-workbench/core`) must contain the same version. Check one version directly with
`pnpm run check:changelog -- --version <version>`.

正式版本发布成功后，`pnpm release` 会把文档站构建并推到 `gh-pages`（即
`pnpm run deploy:docs`），再提交、打 tag；预发布版跳过文档部署。
文档部署失败不回滚已发布的包：修好后 `pnpm run release:resume` 会重试部署与 git 收尾。

`pnpm release` 的 preflight 会跑 `pnpm run check:compat`：有未解决的 `compat` issue 就停。凭据先取
`GH_TOKEN` / `GITHUB_TOKEN`，都没有就回落 `gh auth token`；再取不到时终端能交互就当场跑 `gh auth login`，
非交互环境直接 fail-closed，不会静默放行。确需豁免时先跑 `pnpm run check:compat -- --waiver "原因"`，把理由记进发布记录。
要暂缓处理某条漂移，就在那条 compat issue 上加 `compat-deferred` 标签并写明原因：
`check:compat` 跳过它，`compat-watch` 也不再跑 latest canary。决定恢复时摘掉标签。

`compat-watch` 每 6 小时看三样，漂了会开 `compat` issue：Desktop / Chrome for Testing 的 latest
与 `scripts/desktop-smoke/fixture.json` 的固定版本；opencli CLI 的 latest（npm）与 `OPENCLI_PIN`。
方向也判：fixture / pin 比上游新就是上游回退，issue 标题带「回退」，这一档不跑 latest canary，
处理方式是把 fixture 退回去。
CLI 默认**跟最新**——漂了先跑 `opencli-latest` canary（最新 CLI + 钉住的扩展），绿了就抬
`OPENCLI_PIN`。扩展是另一条规矩：随包副本停在 fixture 那一版，**不跟上游**，只要扩展的
`compatRange` 认新 CLI 就不动——浏览器里装的比随包新也不提示，比随包旧才提示更新；只有
`compatRange` 不认最新 CLI 时才抬扩展 pin（`compat-watch` 会从 vendor 的 `background.js` 里读这段范围）。
`OPENCLI_SUPPORTED_RANGE` 是 `>=2.2.0 <3.0.0`，`OPENCLI_PIN` 钉在 2.2.0；两者都只走单独的
bump PR，不和产品改动混在一起。旧插件模型已经移除；已有用户的旧 `~/.opencli/plugins` 布局会在
启动时一次性接成 `clis/<site>` 站点并清理旧目录，不需要重装。
需要跑桌面 smoke 的 required 路径按 fixture 下载，不和上游 latest 比（Desktop 比两样：下载地址的
ETag，和 `content-disposition` 里的版本号——上游可能只改文件名、产物字节不变；Chrome 用版本号）。
想看浏览器侧最新扩展行不行，手动触发 `desktop-smoke` 并把 `browserMode` 选 `latest`。升级 fixture
（扩展或 Chrome）或 `OPENCLI_PIN` 只走独立 bump PR，不和产品改动混在一起。

## Documentation facts

Some document blocks are generated from code, not hand-written. Change the source
(for example `scripts/gate/steps.mjs` for the gate chain, `arch.config.mjs`, or a package's `arch.config.mjs`) and run
`pnpm run doc-facts:write`; `pnpm run check:doc-facts` fails when a block is stale.
`pnpm run check:docs` runs it together with the other document checks.
Husky also runs `pnpm run check:docs` plus the `DOC-3` link/§N gate on every
commit; run the full `pnpm run check` before pushing. Set `HUSKY=0` to skip
hooks for a one-off commit.

## Duplication

`check:duplication` runs [jscpd](https://github.com/kucherenko/jscpd) over `packages/` and
`scripts/` (TypeScript / JavaScript; tests and build output excluded, see `.jscpd.json`) in
baseline mode: the clones recorded in `.jscpd-baseline.json` are accepted, and anything
outside the baseline fails the gate with the new clones printed as `file:line ~ file:line`.
It catches all four clone types: exact (Type-1), renamed (Type-2, `ignoreIdentifiers` +
`ignoreLiterals` + `ignoreAnnotations`), similar (Type-3, `maxGapLines` + `similarity`) and
semantic (Type-4, `semantic`). It is still not exhaustive: a short block whose names all
differ can slip through, and the semantic pass is experimental and pairs related code as
well as copies. The semantic pass needs the local CodeRankEmbed model (548 MB) once per
machine: run `pnpm exec jscpd --semantic-download`; CI restores the model and the embedding
cache from GitHub Actions cache and downloads the model when it is missing.

Known noise: flat data tables (state maps, word lists) match themselves under the renamed
mode, so editing such a table reports a same-file clone. When the new-clone list contains
only same-file table self-matches, fix or refactor first; `pnpm run duplication:accept`
rewrites the baseline and must wait for explicit user approval.

- Remove the duplication, or
- accept it explicitly with `pnpm run duplication:accept` **after the user has approved
  that clone**, then commit the updated `.jscpd-baseline.json`.
- `pnpm run duplication:report` writes the full HTML and JSON reports to `coverage/duplication/`.

Baseline fingerprints describe clone content, not line numbers or file names, so moving code
or renaming files does not invalidate the baseline — editing inside a recorded clone does, since
that is a new fingerprint. Re-run `duplication:accept` — with the user's approval — after
changing the scan surface in `.jscpd.json`, after upgrading jscpd across a major version, or
after editing a recorded clone (renamed wording inside a duplicated block is enough).

## Swallowed errors

`check:swallow` parses every `.ts` / `.tsx` / `.js` / `.mjs` / `.cjs` file under `packages/`
and `scripts/` (tests, declarations and build output excluded) and reports `catch` and
`.catch(...)` handlers that leave no observable outcome: no rethrow, no log or report call, no
findings list push, no `process.exitCode`, and no failure-shaped return such as
`{ ok: false }`. A handler that returns `undefined` / `null` / `[]` / `false` is reported too:
the caller cannot tell it from "nothing there", which is how a real failure turns into an empty
panel.

The accepted sites are recorded in `.swallow-baseline.json`, keyed by file, `catch` / `dotcatch`
and a digest of the handler body, so moving code or shifting line numbers does not invalidate
it — editing the handler does. `pnpm run check:swallow:strict` fails the gate when a site falls
outside the baseline, and prints the totals with the new sites either way.

- Fix the site (log it, rethrow, or return an explicit failure) — preferred.
- Accept it with `pnpm run swallow:accept` and commit the updated `.swallow-baseline.json`
  **after the user has approved that site**. The baseline is meant to shrink: accepting a site
  to keep a red gate green is the failure mode this check exists to prevent.
- `pnpm run swallow:report` prints every accepted site as `file:line  kind/bucket  handler`.
- `pnpm run check:swallow` is the report-only form; use it while cleaning the baseline up.

## CI

GitHub Actions runs four workflows:

- `.github/workflows/docs.yml` (ubuntu, pull requests and pushes to `main`): `pnpm run check:docs:strict`
  — `check:docs` plus every gate tagged `docs` — and `pnpm run lint`.
- `.github/workflows/desktop-smoke.yml` (pushes to `main`, a weekly cron, and manual dispatch; macOS
  plus Windows Server 2022/2025 through `desktop-smoke-windows.yml`): installs the shipped Desktop
  build, installs the workbench from the plugin page, runs preflight, loads the opencli extension,
  installs `module-hello` from the market, restarts once and asserts the card. It also drives the
  workbench's own self-update the way a user meets it: a fixture installs the newest published build,
  keeps an older-labelled copy of that install as the running version, points the profile at it and
  turns `includePrerelease` on, so a newer published release shows up as an update; the probe
  clicks 「更新」 on the workbench row, asserts the interface stays up and the row says the new version
  is ready while the running version is still the old one, then a restarted instance asserts the
  running version is the new one. The self-update legs are hard-gated. The install target and the
  self-update fixture live in `scripts/desktop-smoke/fixture.json`; both OS legs load the same file.
  A failing run publishes the page/log evidence to a `desktop-ui-log-*` branch; a green one only
  uploads the run artifacts.
- `.github/workflows/platform-smoke.yml` (pull requests and pushes to `main` except markdown-only and
  docs-site-only changes, a weekly cron, and manual dispatch; ubuntu, macOS, Windows Server 2022/2025):
  runs `scripts/smoke/index.mjs` — every `scripts/smoke/*.mjs` is discovered by directory, so a new
  smoke script needs no workflow edit — plus `scripts/ci/platform-tests.mjs`, which derives the
  platform-sensitive vitest invocations from the manifest, and the core selfcheck. Windows runs only
  the selfcheck checks tagged `win32`. This is the cross-platform guard for the execution seam: keep
  it green when touching `shell-render`, the seam, or the DIY capture layer.

- `.github/workflows/e2e.yml` (pull requests touching the workbench UI, `dev-plugin`, or the
  E2E suite; a weekly cron; and manual dispatch; macOS plus Windows Server 2025): builds the workbench
  and `dev-plugin`, installs a pinned `dsh` and Chrome for Testing, starts an isolated workbench in a
  temporary profile, and runs the Playwright scene smoke plus the audit flows. It is a separate suite
  from desktop smoke and is not part of the release gate yet; see `tests/e2e/README.md`.

### opencli 常量与兼容脚本

- `scripts/ci/opencli-constants.json` 是入库生成物：由 `node scripts/ci/opencli-constants.mjs` 从 adapter-runtime 的 `OPENCLI_PIN` / `OPENCLI_SUPPORTED_RANGE` 与 vendor 扩展的 `compatRange` 生成；owner 常量或扩展区间变化时重新生成并提交。
- `compat-watch.mjs` 只读这份 JSON，并用 `scripts/ci/opencli-compat.mjs` 做无依赖比较；`assert-plugin.mjs` 与 `prepare-browser.mjs` 在桌面冒烟流程里直接消费 adapter-runtime 的公开导出。
- 兼容性脚本必须能在没有 `node_modules` 的 checkout 上跑，所以 `compat-watch` 工作流不安装依赖。

### Cross-platform call sites

A cross-platform call site is code that reads the host OS directly (`process.platform`, `hostOs`,
an OS literal) or invokes an OS-native command. Platform differences are allowed only in the
registered landings and adapter ports in `packages/core/scripts/selfcheck/platform-landings.json`;
during migration, existing files sit in `allow` with a reason and must shrink. Each landing/port
declares the OSes it branches on and the test that covers it. Tests that are platform-sensitive
without belonging to a single landing are listed under `suites`. `scripts/ci/platform-tests.mjs`
reads that manifest, groups the tests by package and runs them on every leg, so adding a platform
branch or test edits the manifest rather than the workflow.

A test file that reads a host fact directly (`process.platform`, `USERPROFILE`, `ComSpec`,
`taskkill`) must be listed under some landing/port `tests` or `suites`. The judge scans
`packages/**/*.test.*`; an unregistered host-fact test fails it. Passing `'win32'` as an explicit
string argument to a pure renderer is not a host fact and can stay in the normal gate.

The `selfcheck` judge 「跨平台调用点」 checks the manifest against the source, the test files, the
workflow matrix and that the runner runs on every OS leg. It also checks that
`scripts/smoke/index.mjs` is invoked by `platform-smoke`, so a script added to that directory is
picked up without touching CI. Adding a platform branch without a manifest entry, or a test that no
CI leg runs, fails the judge. The scan covers every package's `src`, plus the `scripts` and `bin`
entries that ship through `files`; development-only scripts are out of scope. Run it alone with:

```bash
node packages/core/scripts/selfcheck/index.mjs --only '跨平台调用点'
node packages/core/scripts/selfcheck/index.mjs --tag win32
```

The full `pnpm run check` is still the release gate and is expected before pushing. CI runs the
full gate on linux and macOS (`.github/workflows/gate.yml`). Windows runs the full unit suite and
static checks in `.github/workflows/windows-full.yml` on `main` and the weekly schedule;
`platform-smoke` keeps the manifest tests on PRs and on Windows Server 2022, and desktop smoke
covers install/self-update paths. Run the gate locally (or in a worktree) before pushing.

## Docs site

The user-facing docs site lives in `packages/docs` and is built with
[Pagoda CLI](https://www.npmjs.com/package/@pagoda-cli/core). Pages are Markdown
under `site/desktop/views/`; `views/index.vue` is the landing page; the palette
and body styles are in `site/desktop/style/`. The workspace `build` compiles it,
so a broken page fails the gate too.

```bash
pnpm run dev:docs      # from the repo root
pnpm run build:docs    # → packages/docs/site-dist/
```

Add a page by creating `site/desktop/views/<name>.md` and adding a `nav` entry in
`pagoda.config.mjs`. Link between pages with `<PagodaDocLinkToView view="…">`.
Details in [`packages/docs/README.md`](packages/docs/README.md).

## Reporting bugs

Open a GitHub issue with a minimal reproduction, the workbench version, the dsh
version, the OS and the relevant log lines. For security issues, follow
[`SECURITY.md`](SECURITY.md) instead of opening a public issue.

## License

Contributions are accepted under the MIT License (see [`LICENSE`](LICENSE)).

## 诊断记录（可观测的底座）

失败不再只写日志行，而是落一条**诊断记录**：`code`（来自契约层注册表）、类别（user / env / bug）、区域、主体、关联号、脱敏 detail。

- 记录器：宿主半侧唯一入口，注入时钟 / 关联号 / 容量 / sink；表外码降级为 `DIAG_UNKNOWN_CODE` 并把原码留在 `cause.code`；`once(key, …)` 用于轮询场景去重。
- 落盘：`<数据根>/diagnostics/records/record-<日期>-<pid>.jsonl`，保留 7 天、单日单进程 5 MB；坏行跳过并计数。
- 读口：`GET /api/diag/records`（since / until / area / class / code / limit，默认 100、上限 500）。
- 失败回执：读口与写通道在统一出口记一条，失败响应带 `diag.corrId`；界面「复制给 agent」把它带进提示词，agent 用 `workbench_diag({ corrId })` 精确取回。
- agent：工具包 `diagnose` 里的 `workbench_diag` 返回最近记录、按码计数与启动检查快照（只读）；用前先开包。
- 日志：安装 / 卸载命令的输出落在 `<数据根>/diagnostics/runs/run-*.log`（保留 20 份 / 7 天，单份 512 KB）；agent 用工具包 `diagnose` 里的 `workbench_logs` 读它和 `<dshHome>/logs` 下的启动日志，只按文件名读、不从任意路径读。两份日志都带 `profile`；工具默认只返回当前会话的工作台配置的数据，`profile: "*"` 才看全部。

新增失败点时：码先进注册表（`packages/shared/src/contract/blocker.ts`），再落记录；`check:swallow` 会拦住新出现的静默 catch。
