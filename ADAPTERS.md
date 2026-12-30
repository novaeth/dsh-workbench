# 适配器集合（AdapterSet）

工作台的宿主侧适配器只有一份契约：`AdapterSet`。契约住
`@dsh-workbench/shared/host`，默认实现在 `@dsh-workbench/adapters-default`。
第三方只从 `@dsh-workbench/shared/host` 取宿主 API；它的公开名由 `packages/shared/scripts/host-public.mjs` 显式列出。`@dsh-workbench/shared/host-internal/*` 是仓内实现包的按域内部入口，不属于第三方契约（ADR-0236）。
工作台只在组合根 `dynamic import` 默认集合兜底；默认包是 core 的硬依赖（`dependencies`），
第三方 set 从 profile 解析。

## 契约

<!-- doc-facts:begin adapter-set -->
```ts
interface AdapterSet {
  readonly apiVersion: number;
  readonly id: string;
  readonly version: string;
  readonly data: DataReader;
  readonly supply: SupplyPort;
  readonly runtime: RuntimePort;
  readonly libs?: LibReader | undefined;
  readonly git?: GitReader | undefined;
  readonly commands?: CommandReader | undefined;
  readonly browserBridge?: BrowserBridgePort | undefined;
  readonly profile?: ProfilePort | undefined;
  readonly probe?: ProbePort | undefined;
  readonly plugins?: PluginSurface | undefined;
}
```
<!-- doc-facts:end adapter-set -->

- `SupplyPort` 由 `env`（供给窄口）与 `modules`（模块组）组成：
  - `supply.env`（`EnvSupplyPort`）是第三方可实现的窄口：`resolvePluginSource`、`libInstallCommand`、
    `libUninstallCommand`、`pluginInstallPlan`、`recoveryCommand`、`latestVersion`、
    `missingReleaseParts`、`probeRelease`、`versionManifestOf`、`splitNpmSpec`（10 个方法，参数/返回都有类型）。
    `recoveryCommand` 给的是"装坏了怎么救"那条命令 —— 由适配器按自己这套 CLI 拼（Desktop 上
    是 app 自带那条，PATH 上的 `dsh` 在那儿会被拒）。
    `versionManifestOf` 只读某一版的 `engines` / dsh peers —— 版本表拒答时（如 `link:` 装法）
    界面自己判兼容用。
  - `supply.modules` 是模块/profile/registry/自更新那一组，给探针、市场与工坊 recon 用。可选
    `installedPluginSites` 交出隔离运行时里已装的用户 adapter 站点（站名、版本、命令面），
    工坊 recon 与探针读同一份。
- 核心必需成员是 `data` / `supply` / `runtime`；可选成员是 `libs` / `git` / `commands` /
  `browserBridge` / `profile` / `probe` / `plugins`。`profile` 缺省时 core 用 `profileDirOf` 与空的
  self-update 视图；`probe`、`plugins` 缺省时对应能力必须为假。
- `ProbePort`：`probeUnits` / `registerPreflight`。`runtime.capabilities().console` 为真时必须给
  `probe`，为假时不许给（空桩不算声明）。
- `RuntimePort`：必需 `packageRoot` / `capabilities` / `commands` / `runners` / `health` / `seed`；
  可选 `profile` / `platformName` / `commandSurface` / `check` / `frontApp` / `bringToFront` / `raiseBrowser` /
  `browserExtension`；旧位置 `browserBridge(ctx)` 仍作兼容读取。
  `browserExtension` 给出浏览器扩展副本的目录、版本，以及来源是用户自备还是随包带的那份；
  适配器负责把它写入固定目录（只替换文件、路径不变），启动检查只读取这个值，工作台不自行拼接路径。
  `platformName` 回一个平台名（`darwin` / `win32` / `linux` / `other`），给诊断导出这类只需要
  「哪台系统」的业务用 —— 原始判定留在适配器里，工作台不读 `process.platform`。
  `frontApp` 问"现在前台是哪个应用"，`bringToFront` 把它带回前台 —— 录制结束时把工作台窗口
  拉回来用的就是这一对；平台分支住在适配器里，工作台只问。
  `raiseBrowser` 把浏览器整体抬到系统最前（录制的窗口只在 Chrome 内部置顶，系统级那一步归它）
  —— 录制开窗后立刻调一次，失败就静默跳过。
  实现（前台应用识别、命令与焦点页记忆）归 adapter-runtime 的 front-app module（ADR-0216）。
   `@dsh-workbench/adapter-probe` 根入口不再导出 `frontAppNow` / `bringBackWindow` / `raiseBrowser` /
   `rememberFrontApp` / `restoreFocus`、`FocusedChromeTab` 与 `isBrowserApp` 别名；`isBrowserAppName` 仍在
   shared（ADR-0216）。
  它是**中立**的：端口不点名任何具体运行时，运行时叫什么由模块清单的 `runtime` / `runs` 声明。
  `profile` 可带 `brandIcon`（SVG data URL）：市场行的插件图标由适配器交品牌标，工作台只做通用渲染，
 没给时回落到 dsh 自带插件标；适配器契约要求给出来的值非空。
- 桥事实、release 版本缓存与 release bin 缓存按适配器集合实例持有；默认集合的 runtime port（`RuntimePortWithProbe`）暴露 `probeInstance`，装配时把同一实例交给 `createProbePort` / `createSupplyPort` / `registerPreflight`（`instance`）与 `createPreflight`（`probe`）（ADR-0237）。`resolvePluginSource` 的选项可带 `platform`，并从调用方传入的 `env` 取 `DSH_WB_PNPM` 与 registry；判定路径不读进程环境（ADR-0238）。
- `browserBridge`（顶层可选成员）：交出浏览器桥端口（`tools()` + `run(request)` + 可选
  `capabilities(): { tools, record }`）。工作台只发语义操作（绑定、eval、开关页、标签读写、网络观察与
  14 个浏览器工具），命令动词、旗标、窗口 / tab 语义、卡片作用域注入、截图路径与结果解码都归适配器。
  有效 `browserBridge` 能力由端口在场派生，默认 `tools` / `record` 都为真；`tools` 为真时要求
  `tools()` 覆盖全部 14 种工具且每种都有参数说明。`runtime.capabilities().browserBridge` 不再是开关；
  旧集合仍可把桥放在 `runtime.browserBridge(ctx)`，外壳两处都读、顶层优先。
- `PluginSurface`：`declarationLookup` / `createUnits`，以及可选的 `declaredPluginCommands`；`createUnits` 的注册口
  用工作台单元面类型约束。`runtime.capabilities().pluginMarket` 为真时必须给 plugins 端口，为假时不许给。
  `profile.dshPlugins` 已从端口移除，`dsh-plugins` 路由由 core 固定装 shared 的 handler，不再让适配器改。
- `declaredPluginCommands` 在新的 `plugins` 位置是可选的；旧集合仍可只把它放在 `probe.declaredPluginCommands`，
  工作台先读 `plugins`，没有再退到旧位置（两处都没有时当空表）。
- `HostActions` 不再是 `AdapterSet` 成员：config sync 与 profile create 的 handler/action 由 core
  直接用 `createHostActions()` 组合；类型仍是公开契约，返回值按协议类型化
  （`ConfigSyncSnapshot` / `ConfigSyncApplyReply` / `ProfileCreateSnapshot` / `ProfileCreateApplyReply`）。

## 默认实现

```ts
import { createAdapterSet } from '@dsh-workbench/adapters-default';

const set = createAdapterSet(ctx);
```

`createAdapterSet` 只装配端口、返回完整 `AdapterSet`，不写 root。`runtime.seed` 由宿主 `apply`
无条件调一次（默认集合与第三方完整集合同一条路），所以工厂自己再 seed 只会双写。
它不依赖 `core` 包（方向是 core → adapters-default）。

默认包的公开导出面只有 `createAdapterSet`、`DEFAULT_ADAPTER_SET_ID`、`DEFAULT_ADAPTERS` 与 setup 代际的
`versionProjectFiles` / `versionSelfCheck` / `writeVersionProject`；其余实现包符号直接从各自的包引入
（ADR-0222）。

## 第三方 set

```ts
// @acme/adapters-set
import type { AdapterSet } from '@dsh-workbench/shared/host';

export function createAdapterSet(ctx): AdapterSet {
  return {
    apiVersion: 2,
    id: '@acme/adapters-set',
    version: '1.0.0',
    data: myDataReader,
    supply: { env: myEnvSupply, modules: myModulePort },
    runtime: myRuntime,
    profile: myProfile,
    probe: myProbe,
    plugins: myPlugins,
  };
}
```

`AdapterOverride` 的任意成员都可选；给了的成员按端口逐个校验，没给的成员由默认 set 补齐。
旧的 `CoreAdapterSet`（`apiVersion` / `id` / `version` + `data` / `supply` / `runtime`）仍是简写。
部分覆写会继承默认集合的能力、预检与其余端口，不是只换一个通道；默认集合的 `opencli` 环境也会一起留下。
完整集合不造默认 set。

`DataReader` 必须有 `plan`（多跳读取）与 `submitPlan`（写计划，见 [ARCHITECTURE §4.4.2](ARCHITECTURE.md)）。
只要提供了 `data` 成员，缺这两个方法就会在加载时报 `missing-member`；完全没提供 `data` 则由默认集合补齐。
适配器协议现在是 **v2**；v1 集合要补 `data.plan` 与 `data.submitPlan` 并升 `apiVersion`，加载失败时 `detail` 会点明缺的是哪个。

把默认集合当基座、只覆写自己那部分：

```ts
import { createAdapterSet as defaultSet } from '@dsh-workbench/adapters-default';
import { overlayAdapterSet } from '@dsh-workbench/shared/host';

export function createAdapterSet(ctx) {
  return overlayAdapterSet(defaultSet(ctx), {
    apiVersion: 2,
    id: '@acme/adapters-set',
    version: '1.0.0',
    browserBridge: myBrowserBridge,
  });
}
```

从零拼完整集合时，`@dsh-workbench/shared/host` 提供 `createRuntimePreflight` /
`createHostActions` / `overlayAdapterSet` / `adapterContractGaps` 等检查器与组合工具；
`createSupplyPort` 的完整默认实现在 `@dsh-workbench/adapter-supply`（`adapter-probe` 与
`adapters-chrome-mcp` 只写差异）。最小 runtime 默认无能力、无 CLI，
第三方只需覆写自己真有的能力、命令面与对应端口；能力为假时不要给空桩端口。

安装与配置：

```bash
cd ~/.dsh/profiles/<名字>
pnpm add @acme/adapters-set@1.0.0
```

```yaml
# ~/.dsh/profiles/<名字>/cordis.patch.yml
- id: workbench
  config:
    adapterSet: "@acme/adapters-set"
```

不写 `adapterSet` = 默认 set，行为与以前一致。值只接受包名；
`file:` / `http:` / 绝对路径 / 相对路径都是 `malformed`。

`/health` 的 `adapterSet` 是诊断入口：显示当前 `id@version`、`usesDefaults`、`defaulted`（哪些成员来自
默认集合）、`failure` / `detail` 与 `problems`（语义契约问题）。失败主句可用 `adapterSet.*` 文案键，
技术原文仍进 `detail` / 日志。

## 加载与回退

`loadAdapterSet(ctx, spec)` 在 `shared/host/adapters/adapter-set.ts`：

1. 从 `profileContext.dir` 解析：先读那个包的 `package.json`，按 `exports` 的 `import` 条件 /
   `module` / `main` 定入口（纯 ESM 包、双条件包都拿 `import` 那一份）；
   读不到再 `createRequire(profile/package.json).resolve(spec)` 兜底；
2. `import(url)`；
3. 取 `createAdapterSet`（或 `default`）；
4. 校验 `apiVersion`、`id` / `version`：至少提供一个成员；每个提供了的成员按端口校验关键方法；
   没提供的成员由默认 set 补齐，全部必备成员都在才算完整集合；
5. 失败不抛：`apply` 用默认 set，启动日志与 `/health` 的 `adapterSet` 里可见
   `failure` / `detail`；部分覆写的成员来源在 `usesDefaults` / `defaulted`。

加载不依赖 bundle 顺序：它在 `apply` 里显式发生，晚于 profile 合并、早于
`createHostRoutes` / `mountUnits`。

## 语义契约诊断

装载期只挡结构性问题（身份、方法、版本）；语义问题（能力布尔、`RuntimeProfile` 文案、health / commands
对齐、浏览器桥工具面、品牌标）由 `adapterContractProblems` 在默认集合补齐并 `seed` 之后检查。
它不拒绝加载，只把结果逐条写进启动日志与 `/health` 的 `adapterSet.problems`。检查本身抛错也收成一条 problem。

端口的结构事实（成员名、方法表、必填成员、身份字段、能力键、协议文案键、状态来源、模块文本方法）只在 `shared/src/host/adapters/adapter-shape.ts` 一份，装载校验与 `adapterContractGaps` 都从它派生，并用编译期约束与端口类型对账；给可选模块文本方法（`pluginPackagePrefix` / `pluginManifestFile` 等）返回空串也会被点出（ADR-0245）。

## 测试自己的集合

在自己的包里用 vitest 直接跑同一份判据：

```ts
import { expect, it } from 'vitest';
import { adapterContractGaps } from '@dsh-workbench/shared/host';
import { createAdapterSet } from './index.js';

const ctx = { get: () => undefined } as never;

it('过适配器契约', () => {
  expect(adapterContractGaps(createAdapterSet(ctx), ctx)).toEqual([]);
});
```

仓库里的两份集合另外由 `scripts/check-adapter-contract.mjs` 检查命令面与 CLI 目录的取舍；
第三方至少应过 `adapterContractGaps`，再按自己实际有的能力补断言。

## 兼容策略

- 协议仍为 **v2**，但 `supply` / `modules` 已合并为 `supply: { env, modules }` 且 `actions` 移出
  `AdapterSet`：旧扁平集合需要按新契约改写。其余扩展（新增可选成员、删除适配器定制点、能力由端口派生）
  不要求旧集合改代码；旧集合多给的字段被忽略。
- 新增能力先做成可选成员并提供缺省回落（例如顶层 `browserBridge` 与旧 `runtime.browserBridge` 并存、
  `plugins.declaredPluginCommands` 与旧 `probe` 位置并存）；不往已有端口追加必选方法 —— 那需要升 `apiVersion`。
- 能力开关以端口 / 端口声明的在场为准；`RuntimeCapabilities` 里被派生的那一项只是兼容字段，不再作为开关。
- 删除或移动仍在被工作台消费的端口方法要写进本文件与 ADR，并保留一段兼容读取窗口；
  没有消费者的字段（如 `profile.dshPlugins`）可直接删，旧集合多给会被忽略。
- 以上是运行时兼容口径；类型收窄过的端口（`HostActions` 返回值、`PluginUnitsInput.registry`、`AdapterOverride`）
  在升级共享类型后可能要求更新一次类型标注，旧 JS 集合不受影响。

## 门禁

`pnpm run check:adapter-defaults` 除了包图，还扫 `core/src`、`shared/src`、`module-tools/src`：
生产源码（测试除外）里任何具体适配器的字面量 import / require——含裸副作用 import、`export … from`、
字面量动态 `import('…')`、`require('…')`、TS `import x = require('…')`、`adapter-*` 与子路径——都判红。
判定由 `scripts/arch/adapter-imports.mjs` 的同一份 TS AST 扫描给出，`WB-A1` 也消费它；
`core` 的 `app/host.ts` 是唯一按文件例外。门禁只认字面量：模板串与字符串拼接不在这条范围内，
那类写法靠 review。

目标门禁里的 `WB-A3` 钉住另一条边界：`shared` 与 `core` 的非测试源码不出现适配器知识
（适配器名 / 包名 / 环境变量、npm scope、清单文件名、浏览器命令旗标与 `['browser', …]` 字面量）。
适配器的名字、包名、版本、清单与浏览器命令机制经 `RuntimeProfile`、浏览器桥与命令面契约交给工作台。

## 判定归属

- 安装失败事实与恢复策略归 `packages/adapter-probe/src/runtime/install-attempt.ts`；preflight、install-retry、toolchain 与 self-update-run 交出输出文本，恢复次数与触发条件留在调用点（ADR-0263）。
- opencli 的「pin 且在支持区间内」由 `packages/adapter-runtime/src/cli/opencli-version.ts` 的 `opencliUsableVerdictOf` / `opencliUsableOf` 判定；status、install-smoke 与 version-probe 共用（ADR-0278）。
- 通道读的资格、状态、按需安装、执行、解码与回落到页面脚本归 `packages/adapter-runtime/src/data/channel.ts`；DataReader 只接线（ADR-0279）。
- 启动体检的步骤身份、出现条件、顺序与 only / skip / patchStep 派生归 `packages/adapter-probe/src/preflight/preflight-step-registry.ts` 的一张有序登记表（ADR-0280）。
- 探针 NeedState 的严重度排序与最差汇总归 `packages/adapter-probe/src/probe/probe-verdict.ts` 的 `rankOf` / `worstOf` / `aggregate`（ADR-0296）。
