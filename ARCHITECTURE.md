# 架构

> 本文只讲当前落地的形状：包怎么分、层怎么走、适配器怎么接、模块怎么进来、数据怎么流、门禁判什么。
> 模块作者看 [`packages/core/skills/workbench-module-diy/`](packages/core/skills/workbench-module-diy/SKILL.md)；
> 术语查 [`CONTEXT.md`](CONTEXT.md)；装机与排障看 [`packages/core/README.md`](packages/core/README.md)。

## 0. 一句话

**一个 dsh 插件包，两个运行时，一条 HTTP 投影；业务模块是可插拔单元，供应商能力是可替换适配器。**

## 0.1 四层关系

先看 DSH、工作台、适配器、模块四者的位置。模块不是挂在图外面的“另一个东西”，它通过两次握手接进 core。

```text
                            dsh 本体
                               │
                 ┌─────────────┴─────────────┐
                 │                           │
          @dsh-workbench/core          @acme/module-x
          （工作台插件）                   （模块插件）
                 │                           │
          ┌──────┴──────┐             dsh.workbench 清单
          │             │                    │
     app/host.ts    client.tsx          host apply(ctx)
     组合根          浏览器入口                │
          │             │                    │
          │             │        ctx.get('workbenchUnits')
          │             │                    │
          │             │              register(face) ──────┐
          │             │                                    │
          │             │        ctx.get('workbenchUnits')   │
          │             │              registerUnit(face) ───┤
          │             │                                    │
          ▼             ▼                                    ▼
   AdapterSet          kit                         core 的单元注册表
   data/supply/modules/...                        kernel/host + kernel/client
          │
          ▼
   adapters-default
     ├── adapter-runtime
     ├── adapter-supply
     └── adapter-probe
          │
          ▼
   @dsh-workbench/shared
   （契约 / 纯逻辑 / 宿主工具）
```

默认装哪份集合由 `packages/core/package.json` 的 `workbench.adapterSet` 决定 —— 工作台按这个 spec 动态装载，
`packages/core/src` 里不出现任何适配器包名（S69 钉着）。协议只有三样东西：`AdapterSet`（成员与版本）、
`RuntimeCapabilities`（三个 boolean：`console` / `pluginMarket` / `browserBridge`）、`RuntimeProfile`（叫法、术语、
品牌标与排障话术）。界面按能力渲染入口，不按适配器 id 分支（S72）；浏览器桥是顶层可选成员，
有效 `browserBridge` 能力由端口在场派生。

第二份实现是同仓的 `@dsh-workbench/adapters-chrome-mcp`（实验包，`private: true`，stdio + 仓内 stub MCP server）。
它跟默认集合跑**同一份** `node scripts/check-adapter-contract.mjs` 契约检查；要切它，只改 profile 里的一行 `adapterSet`，
`packages/core/src` 一行都不用动 —— 工具在 `scripts/dev/adapter-set-switch.mjs`（带 `--restore`）。

### 测试的边界：按协议写，不按实现写

两侧各自对着协议，互不认识：

- **工作台侧**：协议说适配器会这样表现，工作台就按这个预期调它。测试给一份“符合协议预期”的适配器
  （`@dsh-workbench/shared/testing` 的 `fakeAdapterSet()`，或按端口写的 double），看工作台的行为对不对。
- **适配器侧**：协议是这样写的，实现符不符合 —— `adapterContractGaps` 逐项判契约，自己的单测判行为。

所以工作台里**不许 import 任何 `adapter-*` 包**（S70，error，零例外），适配器也不认识工作台的测试。

适配器内部逻辑的测试归它自己的包：怎么解析 `git+https` 源、怎么生成隔离壳脚本、怎么比版本，
住在 `adapter-supply` / `adapter-probe` 的 `src/**` 里，工作台不重复测 —— 否则换一份适配器，
工作台的测试就在测一份不存在的实现。

`shared/testing` 是协议侧的夹具层；`vitest.setup.ts` 的中央 mock 也只用 `fakeAdapterSet()` 的假集合，
不再引用 `adapters-default`（ADR-0092 的债已还清，见 ADR-0235 补记）。

模块和 core 的关系有六个实际接触点：

| 接触点 | 谁发起 | 发生什么 |
|---|---|---|
| 安装 | 用户 / profile | 模块进 profile，core 从模块 `package.json` 读 `dsh.workbench`，生成 `UnitManifest` |
| 宿主注册 | 模块 | `host apply(ctx)` 拿 `workbenchUnits`，调 `register(face)` |
| 宿主挂载 | core | `mountUnits` 把模块的 `face.mount({ data, ctx, manifest, ... })` 调起来，`data` 来自 `AdapterSet` |
| 浏览器注册 | 模块 | `client` 面拿 `workbenchUnits`，调 `registerUnit({ card, messages, ... })` |
| 浏览器清单 | core | `GET /workbench/api/unit-manifests` 把清单交给浏览器，没清单的卡片不挂 |
| HTTP 读 | 模块 | 模块路由 `/workbench/api/<unit>` 返回数据，卡片只消费路由结果 |

模块运行时实际调用 core 的四个口，另加一个注册口：

```text
module host
  mount({ data }) ── data.read({kind:'browser'|'http'}) ──► AdapterSet.data
  ctx.get('tools') ── 注册工具 ──────────────────────────► core 工具面

module client
  card / steps ── kit.components / kit.lib ──────────────► @dsh-workbench/core/client
  card ── GET /workbench/api/<unit> ─────────────────────► core 路由
```

也就是说，模块**调用**的是：

| 模块拿到的 | 来自 core 的哪里 | 用途 |
|---|---|---|
| `mount({ data })` | `AdapterSet.data` | `data.read` 读 HTTP / 浏览器 |
| `mount({ surface })` | `HostKit.surface`（宿主 platform 层） | 宿主平台事实与能力（deployment / hostOs / pageDebug …），工具里按它分叉 |
| `ctx.get('tools')` | 宿主工具面 | 注册模块工具、审批 |
| `kit` | `@dsh-workbench/core/client` | 卡片、表单、加载 / 空 / 错三态；`kit.hooks.usePlatform()` 给浏览器 / 宿主两端的平台事实 |
| `/workbench/api/<unit>` | 宿主路由表 | 卡片读模块自己的路由 |
| `workbenchUnits` | 宿主 / 浏览器注册表 | 注册两个面 |

模块**不调用** adapter 包；adapter 只服务于 core 的 `AdapterSet`。

关系一句话：

| 关系 | 方向 | 含义 |
|---|---|---|
| DSH → core | DSH 加载 core | DSH 只认插件入口 `apply(ctx)` 和它 provide 的服务 |
| DSH → module | DSH 加载模块 | 模块是普通 dsh 插件包，DSH 不知道“面板 / 单元” |
| core → module | core 提供注册表与端口 | `workbenchUnits`、工具面、kit、`data`；模块不 import adapter |
| module → core | 模块注册两个面 | host `register(face)`，client `registerUnit(face)` |
| core → adapters | core 只在组合根兜底 | `app/host.ts` dynamic import 默认 set；第三方 set 从 profile 解析 |
| module → adapters | **没有** | 模块不 import adapter，也不拿 adapter 实现 |
| adapter → shared | 适配器依赖契约 | adapter 不 import core 内部 |
| core / module → shared | 共同依赖 | 两侧共用契约类型，不共享运行时状态 |

**关键点：**

- `DSH` 不知道有 adapter；它只加载 `core` 和模块。
- `core` 只在组合根里知道默认包名（dynamic import 兜底）；业务模块不知道任何 adapter 实现。
- 模块通过 `register(face)` / `registerUnit(face)` 接进 core；通过 `mount({ data })` 拿端口。
- 模块**不直接依赖** adapter；换一套适配器，模块不改。
- 模块的宿主路由与浏览器卡片是同一个 `<unit>` 的两半，清单与路由名必须对齐。

## 0.2 维度地图

| 维度 | 图在哪 | 看什么 |
|---|---|---|
| DSH / core / adapter / module | 0.1 | 谁加载谁、谁调用谁 |
| 包与依赖 | 1.1 | core → default → 四个 adapter |
| 两个运行时 | 2 | 宿主 / 浏览器、各自入口 |
| 源码分层 | 3.2 | 层号与依赖方向 |
| 适配器端口 | 4.2 | `AdapterSet` 契约与组合根如何注入 |
| 单元生命周期 | 5.7 | 装、注册、挂载、上板、卸 |
| 读 / 推 / 写 | 6 | HTTP、SSE、审批写 |
| 状态与配置 | 5.8 | 卡片显示、panel state、prefs/actions |
| 失败与降级 | 5.9 | 清单缺失、依赖缺失、mount 回滚、审批拒绝 |
| 依赖闭环 | 5.10 | 谁声明、谁判、判成什么、怎么修 |
| 界面槽位与 kit | 7 | 左栏、右栏、卡片、kit |
| 安装与 profile | 9 | core / default / adapter / module 在 profile 里的位置 |
| 门禁链 | 10 | check 的顺序与两套入口 |
| skills | 8.2 | 随包出货的模块指引：入口、流程、文档索引 |

```text
┌──────────────── dsh 进程（宿主） ────────────────┐
│ app/host.ts            组合根                    │
│  ├ kernel/host         注册表、挂载、就绪、工具面  │
│  ├ modules/*/model     工作台自己的域（panels/sessions）│
│  ├ shared/api/host     宿主路由与宿主工具          │
│  └ shared/host/adapters AdapterSet 端口            │
└──────────────────┬───────────────────────────────┘
                   │ GET /workbench/api/<route>
                   │ SSE /workbench/events
                   │ POST prefs / actions / provision
┌──────────────────┴───────────────────────────────┐
│ 浏览器（页面 / Electron）                         │
│ app/client.tsx        客户端入口                  │
│  ├ app/layouts         左栏、右侧面板列、市场      │
│  ├ app/units           单元清单与装配             │
│  └ kernel/client       单元注册表、槽位、board     │
└───────────────────────────────────────────────────┘
```

两个运行时各只有一个接缝：

```text
宿主：packages/core/src/app/host.ts
浏览器：packages/core/src/app/client.tsx
```

工作台只提供机制：面板列、单元注册、路由、工具面、审批、市场、启动体检。
工作台自己不带业务模块；业务模块是独立 dsh 插件包，装进 profile 才出现。

## 1. 包

| 包 | 是什么 | 发布名 |
|---|---|---|
| `packages/core/` | 工作台：宿主、浏览器、单元协议、面板、市场、启动器、门禁 | `@dsh-workbench/core` |
| `packages/shared/` | 契约类型、纯 lib、i18n、哑组件、宿主纯工具 | `@dsh-workbench/shared` |
| `packages/module-tools/` | 模块 `build` / `check` / `lint` / `init` | `@dsh-workbench/module-tools` |
| `packages/module-hello/` | 最小可安装模块样本 | `@dsh-workbench/module-hello` |
| `packages/project-overview/` | 工作台里跑通的模块样本：项目概览卡片、笔记写入、示例长任务 | 私有，不发布 |
| `packages/adapter-runtime/` | opencli、浏览器读、DataReader | `@dsh-workbench/adapter-runtime` |
| `packages/adapter-supply/` | 供给、已安装模块、插件来源、registry | `@dsh-workbench/adapter-supply` |
| `packages/adapter-probe/` | preflight、探测、工具链、self-update | `@dsh-workbench/adapter-probe` |
| `packages/adapter-profile/` | 已弃用的兼容占位包；旧版本更新检测仍会探测它，新代码的路径不依赖它 | `@dsh-workbench/adapter-profile` |
| `packages/adapters-default/` | 默认适配器集合 | `@dsh-workbench/adapters-default` |
| `packages/adapters-chrome-mcp/` | 实验的第二份适配器集合（stdio + 仓内 stub MCP server） | 私有，不发布 |
| `packages/adapter-fixture/` | 最小 `AdapterSet` 夹具，只给集成测试与 selfcheck | 私有，不发布 |
| `packages/testkit/` | 测试工具包：World、投影、不变量、契约 golden、真实宿主 parity 捕获 | 私有，不发布 |
| `packages/dev-plugin/` | dev 期 dsh 夹具插件：精确路由接管、控制面、changes、浮条 | 私有，不发布 |
| `packages/module-fixture/` | 真实模块包样本（parity 用） | 私有，不发布 |
| `packages/docs/` | 文档站，私有构建，不出货 | — |

### 1.1 依赖图

```text
@dsh-workbench/core
  └── (dynamic fallback) @dsh-workbench/adapters-default
        ├── @dsh-workbench/adapter-runtime
        ├── @dsh-workbench/adapter-supply  → runtime
        └── @dsh-workbench/adapter-probe   → runtime / supply
```

规则：

- `core` 只在组合根动态 import 默认集合兜底，不 import 任何具体 adapter 包；第三方 set 从 profile 解析。
- adapter 包之间可以互相依赖，也可以独立；依赖图不能有环。
- adapter 包不 import `core` 内部，只 import `@dsh-workbench/shared`。
- `adapters-default` 是默认集合，不是业务包；它实现的契约在 `shared/host`，第三方 set 可以实现同一份契约。

### 1.2 shared 的入口

| 入口 | 给谁 | 放什么 |
|---|---|---|
| `@dsh-workbench/shared` | 浏览器侧、模块、契约 | 契约类型、纯 lib、i18n、哑组件 |
| `@dsh-workbench/shared/lib/time` | 浏览器侧与宿主共用 | `epochOf`（时间值 → 毫秒） |
| `@dsh-workbench/shared/host` | 模块 / 适配器作者（宿主侧） | 显式公开名单（`scripts/host-public.mjs`）：宿主运行值与契约类型 |
| `@dsh-workbench/shared/host-internal/*` | 仓内实现包（core / adapters / 工具链 / 测试） | 按概念分的 19 个具名内部子入口（`dsh` / `data` / `guards` / `plugin` / `unit` / `flow` / `runtime` / `supply` / `workspace` 等，无兜底桶）；只有该域实现，不面向外部（ADR-0462） |
| `@dsh-workbench/shared/testing` | 测试 | 夹具与断言（假集合只收差异、假端口基础、挂载探针、模块两面假宿主探针） |
| `@dsh-workbench/shared/contract/*` | 插件 / 适配器（仅类型） | 契约子路径；`export` 里的 `./contract/*`，只给类型用 |

浏览器侧不能从 `/host` 或 `/host-internal/*` 取运行值；模块与适配器作者从 `/host` 取宿主运行值，仓内实现包按域从 `/host-internal/<域>` 取。`/host` 只导出公开名单里的名字；未列入的名字不再公开（breaking，ADR-0236）。

## 2. 两个运行时

| | 宿主 | 浏览器 |
|---|---|---|
| 入口 | `src/app/host.ts` | `src/app/client.tsx` |
| 运行在 | dsh 进程（Node） | 页面 / Electron |
| 产物 | `dist/host/index.js` | `client.js` |
| 外部依赖 | Node 内置 | React + dsh UI 原语 |

三条硬边界：

1. 两侧不互相 import。
2. 宿主侧文件只住在 `src/shared/api/host/**`、`src/modules/*/model/**`、`src/kernel/host/**`；浏览器侧不进这些前缀。
3. dsh 的 UI 原语直接经模块表 `require('@deepseek-ai/dsh-client-ui-primitives')` 使用，不手搓 DOM/CSS。

## 3. 源码布局与层

### 3.1 目录

```text
packages/core/src/
  app/
    host.ts            宿主组合根
    client.tsx         浏览器入口
    layouts/           左栏、右侧面板列、市场、启动体检 UI
    units/             单元清单加载与浏览器座位装配
  kernel/
    host/              宿主注册表、挂载、就绪、工具面
    client/            浏览器注册表、槽位、board
    contract/          对外协议的类型 re-export
  modules/
    panels/            面板、市场、DIY、插件页
    sessions/          会话域
  shared/
    api/host/          宿主路由、宿主工具、宿主查询
    api/               浏览器侧 API 缝
    hooks/             浏览器 hooks
    components/        哑组件
    styles/            令牌与全局样式
```

**开发夹具不在这个树里**：它住在独立包 `packages/dev-plugin/`（private），是一个 dsh 插件。
宿主侧用精确路由盖住要假的端点，浏览器侧只挂浮条；产品源码与构建配置都不认识它，发布产物也不含它。

`packages/core/src/adapters/` 和 `packages/core/src/units/` 不存在。
适配器实现住 `packages/adapter-*`；`app/units` 是装配层，不是内核。

### 3.2 层号

层号就是依赖方向：一个文件只许依赖层号 ≤ 自己的文件。

<!-- arch-guard:begin roles -->
| 角色 | 路径 glob | 层号 | 槽位 | 组 | 公开面 |
| --- | --- | --- | --- | --- | --- |
| `test` | `**/*.test.{ts,tsx,mts,cts,js,mjs,cjs}` | 99 | — | — | — |
| `test` | `**/*.spec.{ts,tsx,mts,cts,js,mjs,cjs}` | 99 | — | — | — |
| `lib:entry` | `src/app/host.ts` | 10 | `entry` | — | — |
| `lib:entry` | `src/app/client.tsx` | 10 | `entry` | — | — |
| `lib:kernel/host` | `src/kernel/host/**` | 2 | — | — | — |
| `lib:kernel/client` | `src/kernel/client/**` | 2 | — | — | — |
| `lib:kernel/contract` | `src/kernel/contract/**` | 2 | — | — | — |
| `lib:shared/styles` | `src/shared/styles/**` | 0 | — | — | — |
| `lib:shared/api` | `src/shared/api/**` | 4 | — | — | — |
| `lib:shared/hooks` | `src/shared/hooks/**` | 4 | — | — | — |
| `lib:shared/components` | `src/shared/components/**` | 4 | — | — | — |
| `lib:modules/sessions` | `src/modules/sessions/**` | 5 | — | — | — |
| `lib:modules/panels` | `src/modules/panels/**` | 5 | — | — | — |
| `lib:app/layouts` | `src/app/layouts/**` | 6 | — | — | — |
| `lib:app/units` | `src/app/units/**` | 7 | — | — | — |
| `lib:app/host` | `src/app/host/**` | 7 | — | — | — |
| `core:test-setup` | `vitest.setup.ts` | 99 | — | — | — |
<!-- arch-guard:end roles -->

### 3.2.1 层栈

```text
层 10  app/host.ts · app/client.tsx          入口 / 组合根
层  7  app/units/                            清单装配
层  6  app/layouts/                          左栏 / 右栏 / 市场 / 环境门
层  5  modules/panels · modules/sessions     工作台自己的域
层  4  shared/api · shared/hooks · shared/components
层  3  （没有源码角色；具体适配器住 packages/adapter-*）
层  2  kernel/host · kernel/client · kernel/contract
层  0  shared/styles                         令牌
         │
         ▼  依赖方向只向下
```

### 3.3 层号表达不了的规则

<!-- doc-facts:begin arch-rules -->
| 规则 | 判什么 |
|---|---|
| S60 | 外壳只许使用套件的公开面 |
| S62 | 套件之间不许互相 import |
| S63 | 套件清单只依赖纯类型契约 |
| S64 | 套件必须在两端都登记 |
| S65 | 外壳层不得出现平台知识 |
| S66 | 外壳层不得出现套件 id |
| S67 | 套件只能通过外壳给的专属文件夹读写 |
| S68 | 外壳编排面不得出现运行时实现名 |
| S69 | 外壳不许点名具体适配器包 |
| S70 | 外壳的测试（含测试基建）也不许 import 适配器包 |
| S71 | 内核两侧（host / client）不互相 import |
| S72 | 外壳不许按适配器 id 分支 |
| S73 | 测试文件住在 __tests__ 目录里 |
| S74 | 外壳的文案里不点名运行时（话与命令面都跟着适配器走） |
| S75 | 工作台家目录只有一处解析 |
| S77 | dsh 原语包名与版本只有一处 |
| S78 | 工作台工具名只在 unit.ts 清单里 |
| S79 | 工作台插件包名用 PLUGIN_ID |
<!-- doc-facts:end arch-rules -->

模块包不在 core 层表里；它们由模块工具链的十七条判据与各自 `check` 守。
模块包方言使用独立号段 **S81–S84**（model / components / protocol / tests），不与上表 core 的 S71–S74 重号；shared 的服务名规则（S80）与工具链包自身的单源规则（S85–S87）也在同号段，`ARCH-IDs` 目标判据会检查跨方言的 ID 唯一。

### 3.4 脚本与 bin 也进 arch

`src/` 由各包自己的 `arch.config.mjs` 管；仓库根还有一份
[`arch.config.mjs`](arch.config.mjs)，把 `scripts/**`、`packages/*/scripts/**`、
`packages/*/bin/**`、`packages/*/arch/**` 收进同一条门禁：

- 它只启用 `P06`（能力必须用登记方案），能力表只保留 `process-spawn`（execa）与
  `cli-locate`（which）——脚本不是产品界面，不套组件 / i18n / 设计令牌那套。
- `**/selfcheck/**` 是检查基建（与测试同档，层号 95），仍被扫描，但不按产品规则判。
- 于是 `build-types.mjs` 里 `execFileSync('npx')` 这类绕过 execa 的写法会在 `pnpm run arch`
  处直接红；包的 `arch.config.mjs` 仍只负责 `src/**`，两者合起来覆盖全仓 JS/TS。

## 4. 适配器与端口

### 4.1 端口

| 端口 | 位置 | 管什么 |
|---|---|---|
| `DataReader` | `shared/contract/readers/data.ts` | 统一传输：`http` / `browser` / `command`，配方 `request` / `submit`，多跳读取计划 `plan` |
| `ProfilePort` | `shared/host/adapters/port-types.ts` | profile 目录、自更新视图 |
| `EnvSupplyPort` | `shared/host/adapters/port-types.ts` | 供给窄口：插件来源、安装/卸载命令、救法命令、release（10 个方法）；挂在 `AdapterSet.supply.env` |
| `ModulePort` | `shared/host/adapters/port-types.ts` | 已安装模块、registry、bundle、profile 包、自更新；挂在 `AdapterSet.supply.modules` |
| `SupplyPort` | `shared/host/adapters/port-types.ts` | `{ env: EnvSupplyPort, modules: ModulePort }`，`AdapterSet.supply` 的合并形态 |
| `ProbePort` | `shared/host/adapters/port-types.ts` | `probeUnits` / `registerPreflight`；旧位置 `declaredPluginCommands` 仅兼容读取；与 `console` 能力双向门控 |
| `RuntimePort` | `shared/host/adapters/port-types.ts` | 包根、能力、运行时命令/执行器/状态（按名字给）、自举、运行时根；旧位置 `browserBridge(ctx)` 仅兼容读取 |
| `PluginSurface` | `shared/host/adapters/port-types.ts` | 插件清单、已装插件合成单元、已声明插件命令（可选，旧 `probe` 位置兼容）；注册口用 `UnitOwnedFace` 类型化；与 `pluginMarket` 能力双向门控 |
| `HostActions` | `shared/host/adapters/port-types.ts` | config sync / profile create 的 handler 与写动作，响应按协议类型化；由 core 直接 `createHostActions()` 组合，不是 `AdapterSet` 成员 |
| `BrowserBridgePort` | `shared/host/adapters/browser-bridge.ts` | 顶层可选 `browserBridge` 成员：语义操作、14 个浏览器工具、可选 `capabilities`（`tools` / `record`） |
| `LibReader` | `shared/contract/readers/lib.ts` | 可选读端口：本机库；挂在 `AdapterSet.libs`，经 `libs.load` 取已装依赖并注入执行器 |
| `AdapterSet` | `shared/host/adapters/adapters.ts` | 上面这些端口的聚合，外加 `apiVersion` / `id` / `version`；核心必需 `data` / `supply` / `runtime`，可选 `libs` / `browserBridge` / `profile` / `probe` / `plugins`；`AdapterOverride` 允许只给部分成员 |

`AdapterSet` 是组合根交给业务的唯一适配器对象；`WorkbenchAdapters` 是保留的别名。
`DataReader` 是模块作者最常用的端口；模块不 import adapter 包。
`CliPort` 仍存在，但它由 `runtime.commands(ctx)` 派生，不再是 `AdapterSet` 的成员。
`profile.dshPlugins` 不再是适配器端口；`dsh-plugins` 路由由 core 直接装 shared 的 handler。
**供给端口默认（supply port default）** module（`adapter-supply/src/supply-port.ts`）给出 `SupplyPort` 的完整默认实现与 `createSupplyPort(overrides)`：默认只做固定拒绝 / no-op，`adapter-probe` 与 `adapters-chrome-mcp` 只写差异（ADR-0177）。`profile` / `probe` / `plugins` 等可选端口缺省时由 core 回落或要求对应能力为假；能力为真必须提供端口，为假时不许用空桩占用端口。

**适配器形状事实（adapter shape facts）** module（`shared/src/host/adapters/adapter-shape.ts`）拥有每个端口成员的成员名、方法表、必填成员、身份字段、能力键、协议文案键、状态来源与模块文本方法；用编译期约束与 `port-types.ts` / `AdapterSet` 类型同构，`validateAdapterSet` 与 `adapterContractGaps` 只消费它，不再各自维护 `DATA_METHODS` / `CLI_DIR_METHODS` / `CAPABILITY_KEYS` 副本（ADR-0245）。

### 4.2 组合根

只有 [`packages/core/src/app/host.ts`](packages/core/src/app/host.ts) 是组合根。它不静态 import 任何具体适配器：

```ts
const spec = shippedAdapterSetSpec(import.meta.url);
const mod = await import(spec);
const resolved = await resolveAdapterSet(ctx, config?.adapterSet, () => mod.createAdapterSet(ctx));
const adapters = resolved.set;
adapters.runtime.seed(ctx, { corePackageUrl: import.meta.url, log: (message) => warn(ctx, message) });
ctx.provide(WORKBENCH_ADAPTERS, adapters);
```

- 不写 `config.adapterSet`：`loadAdapterSet` 返回 `not-configured`，默认 set 生效。
- 写了合法包名：从 profile 解析并 `import()`；给了的成员按成员覆盖默认 set，没给的成员由默认 set 补齐。
- 坏 set：不抛；默认 set 生效，日志与 `/health` 的 `adapterSet` 带 `failure` / `detail`、`defaulted` 与 `problems`。
- 完整第三方 set 不建默认 set；`runtime.seed` 由 `apply` 无条件调一次（默认集合与第三方集合同一条路，工厂自己不 seed）。
- 语义契约问题由 `adapterContractProblems` 在补齐并 `seed` 后跑一次，不拒绝加载，只进日志与 `/health`。
- 适配器没注册 `preflight` 路由时，`ensurePreflightRoute` 用 `runtime.check` 兜一个最小预检；注册抛错也只降级到兜底。
- 浏览器桥从顶层 `AdapterSet.browserBridge` 或旧的 `runtime.browserBridge` 读；有效 `browserBridge` 能力由端口在场
  与端口的 `capabilities().tools` 派生，`record` 同理。

业务模块通过 `adaptersOf(ctx)` 拿 `data` / `supply` / `runtime` 与可选端口，不取具体实现；
`supply.env` 是供给窄口，`supply.modules` 是模块 / registry / 自更新那一组，不再经过扁平 facade。
 有效安装源（effective registry）由 `shared/api/host/market/effective-registry.ts` 一处给出：显式 → profile 记下的该包来源 → 已装模块 registry → manager 默认；`market` 的 install/replace/updateWorkbench、`bundle-preflight`、`module-version-facts` 与 `market-discover` 共用（ADR-0239）。

### 4.2.1 端口流

```text
业务模块 / 工作台单元
     │ adaptersOf(ctx)
     ▼
AdapterSet
  ├── data     ──► adapter-runtime.data ──► http / browser / command
  ├── browserBridge ──► 浏览器桥（可选；旧 runtime 位置兼容）
  ├── supply   ──► { env: EnvSupplyPort, modules: ModulePort }（探针 / 市场 / 自更新）
  ├── profile  ──► profile / self-update 视图（可选）
  ├── probe    ──► 探针与启动体检（可选，与 console 能力门控）
  ├── runtime  ──► 自举 / opencli / 包根
  └── plugins  ──► 插件清单与合成单元（可选，与 pluginMarket 能力门控）
        │
        ▼
  adapters-default.createAdapterSet(ctx)（默认实现）
  或 profile 里第三方包导出的 createAdapterSet(ctx)
```

### 4.3 adapter-runtime 内部

```text
adapter-runtime/src/
  cli/        opencli 命令、隔离运行时、窗口参数、安装命令
  browser/    页面读、DOM 查找、浏览器桥（语义操作与结果解码）、浏览器命令行（argv / 方言 / env / 14 个工具的动作面）、浏览器扩展副本写入固定目录（vendor → 稳定目录）
  data/       DataReader 的 http / browser / command 实现
```

内部方向：

```text
cli ← browser ← data
```

`browser` 不依赖 `data`；`data` 不反向依赖 cli 之外的业务。

opencli 的运行时路径、`cli-manifest.json` catalog 与用户 site 命令面由 adapter-runtime 的 **opencli 命令面（opencli-command-face）** module（`foundation/opencli-command-face.ts`）拥有；adapter-supply 与 adapter-probe 经 adapter-runtime 的公开导出消费；module-tools 的判据保留自己的开发期静态读取（ADR-0207）。`opencliRuntimePathsOf()` 是 opencli 运行时目录的唯一 owner：在 `runtimeLayoutAtOf(root)` 之上返回 root / home / pluginsDir / libs / bin / binDir / toolchainDir / toolchainNodeModules / toolchainPackageDir / catalogPath / sitesDir / siteDirOf / sessionStateDir / gitPluginsDir，`foundation/paths.ts` 的 getter 只转发，`runtime-seed`、`probe-units`、`opencli-status`、`libs` 不再各自 `join` opencli 子目录；`runtimeSeedPaths` 的 workshop 目录改问 `workshopPathsOf`（ADR-0336）。

**opencli 版本判定（opencli version）** module（`adapter-runtime/src/cli/opencli-version.ts`）拥有 `--version` 文本解析与版本 + pin + 支持区间的判定（`pin | in-range | out-of-range | unknown`）；`opencli-status`、version-probe 与安装后自检共用这一份，probe 对 `unknown` 的放行与自检要求 pin 仍是两条显式规则（ADR-0253）。

**浏览器桥（browser bridge）** module（`browser/browser-bridge.ts`）拥有浏览器操作的适配器机制：语义操作的执行与结果解码、窗口环境变量与结果回传；命令行语法（动词、旗标位置、卡片作用域注入、截图路径注入、窗口 / tab / 方言 / env）归浏览器命令行 module（ADR-0228）。工作台只提交语义请求并读 `BrowserBridgeResult`，不再持有命令行方言（ADR-0211）。

**浏览器命令行（browser command line）** module（`browser/browser-command-line.ts`）拥有 opencli `browser` 命令的 argv 与整条命令行：语义操作（bind / eval / open / url / tabs / close-tab / close / network-watch / network-read）与会话读命令（eval / find / open / get url）、14 个工具的动词与 argsHelp、`--window` / `--tab` 位置、卡片作用域与截图路径注入、eval 脚本参数编码、方言改写与 `OPENCLI_WINDOW` / 连接 env；浏览器桥与浏览器命令会话只交语义请求 / 读命令（ADR-0228）。

**前台应用（front-app）** module（`browser/front-app.ts`）拥有前台应用识别、浏览器抬起、窗口带回与焦点页记忆；`RuntimePort.frontApp` / `bringToFront` / `raiseBrowser` 只做端口接线，焦点记忆按运行时实例持有（ADR-0211、ADR-0216）。

### 4.4 DataReader

<!-- doc-facts:begin data-contract -->
```ts
type DataRequest =
  | { readonly kind: 'http'; readonly url: string; readonly headers?: Readonly<Record<string, string>>; readonly timeoutMs?: number }
  | { readonly kind: 'browser'; readonly script: string; readonly url?: string; readonly loginUrl?: string; readonly session?: string; readonly open?: boolean; readonly timeoutMs?: number }
  | { readonly kind: 'command'; readonly adapter: string; readonly argv: readonly string[]; readonly timeoutMs?: number };

type DataResult<T = unknown> =
  | { readonly ok: true; readonly data: T }
  | { readonly ok: false; readonly error: DataError };

interface DataError {
  readonly code: DataErrorCode;
  readonly message: string;
  readonly status?: number;
  readonly detail?: string;
  readonly hint?: string;
  readonly helpUrl?: string;
  readonly pageCode?: string;
}
```
<!-- doc-facts:end data-contract -->

- `http`：**只做 GET**；写走模块工具与审批。统一超时、状态码、401 → `auth` / 403 → `permission-denied`、非 JSON → `parse`。
- `browser`：复用浏览器适配器，读会话默认与屏会话分开。
- **浏览器命令会话（browser command）** module（`adapter-runtime/src/browser/browser-command.ts`）拥有浏览器命令的 env / 后台行 / 方言 / 超时 / seam 执行 / 取消 / 一次重试；`browserRead` 保留高层打开策略，失败码与提示统一；DOM 查找由 `browser-bridge → browser-command-line` 的 `find` 承担，孤立原语 `browserFind` 与会话 `find` 方法已删除（ADR-0327）；`opencli.ts` 的插件命令面不并入（ADR-0154）。
- **浏览器命令尝试（browser command attempt）** module（`adapter-runtime/src/browser/browser-command-attempt.ts`）拥有一次命令尝试的结果形状与 `ShellOutcome → 成功 / 失败` 映射（aborted、timeout、exit 69、权限页、坏输出、启动失败）；各命令只交 argv 与文案，浏览器命令会话只做执行与重试（ADR-0194）。
- **失败事实（failure facts）** module（`adapter-runtime/src/foundation/failure-facts.ts`）拥有阻断码 → 阻断类别（委托 shared 的 `pageBlockerOf`）、阻断类别 → 固定提示文案与命令失败码 → DataError 码；opencli 命令路径、浏览器读 / 查找与命令读共用它，不再各自保留码表与提示（ADR-0252）。
 - **数据准备（data prepare）** module（`adapter-runtime/src/data/data-prepare.ts`）拥有内部 `RuntimeDataReader` 配方 / 写入口（`request` / `submit` / `requestMany` / `plan` / `submitPlan`）的校验与准备：配方 / calls / 计划校验、origin 检查、只读 GET 限制、执行缝可用性、脚本生成（`scriptOf` / `scriptOfMany` / `scriptOfPlan`）与失败映射、写计划的幂等键 / 分页 / 每步限制，以及 `invalid-request` 错误码 / 消息 / 信封（单条 `DataFailure`、批量 `allFailure`、计划 `allSame`）；传输、通道与执行差异留在实现里（ADR-0247）。
- **浏览器会话租约（browser session lease）** module（`adapter-runtime/src/data/session-lease.ts`）拥有按会话排队、在飞引用计数、LRU / 空闲过期、写后关闭、进程登记与 dispose；排队超时 / 取消也收尾，会话在最后一个在飞调用结束且发生过写时关闭（ADR-0165）。
- `command`：宿主执行命令，JSON 解析失败归 `parse`。
- 未知 `kind` → `invalid-request`。
- **宿主数据接缝 `DataReader`**（`shared/src/contract/readers/data.ts`）只要求 `read` 与 `plan`（可选 `dispose`）；宿主生产消费只走这两个方法（`extension.ts` 的 `read` 与 `flow/data.ts` 的 `plan`）。配方 / 写方法归 `adapter-runtime` 的 `RuntimeDataReader` 扩展与模块数据端口 `UnitDataReader`（`shared/src/host/unit/face/unit-data.ts`）：`deps.data` 仍是六法端口，默认适配器与 v2 集合完整支持，v3 集合可只给 `read` + `plan`，缺的配方 / 写方法经 `scopedDataReader` 统一回 `invalid-request`（ADR-0461）。

### 4.4.1 配方（recipe）

模块可以不走自由脚本，而是给一份**配方**：

```ts
type RequestRecipe = {
  origin; loginUrl?; session?;
  auth?: { source: cookie | cookieValue | endpoint | meta | global | storage
           place: cookie | header | query | body };
  request: { method; path; query?; headers?; body?; contentType? };
  response?: { kind: 'json' | 'text'; path?; maxBytes? };
};

data.request(recipe, overrides?)          // 只许 GET（模块数据端口 UnitDataReader）
data.requestMany(recipe, calls)           // 一次换登录态、并发打 N 条（只许 GET）
data.submit(recipe, overrides?)           // 写工具里调
```

- **两个执行体**，同一份配方：
  1. **页面脚本**（默认，也是兜底）：壳把配方编译成页面脚本
     （[`shared/src/host/data/recipe.ts`](packages/shared/src/host/data/recipe.ts)），底层是 `browserRead`
     （opencli `browser --session <name> eval`）；凭据只在页面里取用、不回流宿主。
  2. **公共通道**（可选加速器）：`auth.source` 是 `cookie` / `cookieValue` 时，先试随壳出货的
     opencli 插件 [`adapter-runtime/channel`](packages/adapter-runtime/channel) —— 浏览器只当 cookie jar
     （`page.getCookies`，HttpOnly 也读得到），请求在宿主进程里发。命令跑不起来就回落 1，且只回落一次。
     `endpoint` / `meta` / `global` / `storage` / `custom` 不走它。
  通道是**传输换了个位置**，不是新能力：`cookie` 来源页面脚本本来就全对；它换来的是可单测的宿主侧传输
  与少数「会话 cookie 要抄进自定义头」的站点。凭据值永不进 argv（argv 只说「取哪一格、放哪」）。
- 配方可以生成：`design.json` 的 `key + recipe` 由 `dsh-wb-module sync` 写进
  `src/datasource.ts`，模块代码只调 `data.request(DATASOURCE.<key>)`；带 `calls` 的读另生成
  `DATASOURCE_CALLS.<key>`，代码调 `data.requestMany(DATASOURCE.<key>, DATASOURCE_CALLS.<key>)`。
  写同理：`writes[].key + recipe` 进同一个 `DATASOURCE`，工具里调 `data.submit(DATASOURCE.<key>, …)`。
- `requestMany` 只编译一次脚本：`calls` 的键就是结果名，每格的 `path` / `query` / `headers` / `response`
  覆盖配方的同名默认值；一条失败不连累其余（逐格映射页面码）。
- 页面码 → `DataError` 的映射带 `pageCode`：`auth` / `permission-denied` / `http` / `timeout` / `parse` / `browser`。
- **页面侧取数内核（page probe runtime）** module（`shared/src/host/data/page-probe-runtime.ts`）拥有生成页面脚本共用的请求校验与页面运行时错误协议；recipe / many / plan 只交请求描述与循环 / 输出描述，各自的返回 envelope 与独有能力保持（ADR-0160）。
- **页面探针响应（page probe response）** module（`shared/src/host/data/page-probe-response.ts`）拥有四类响应（json / text / bytes / html）在各模式下的规则、`responseProblemsOf` 校验与脚本 literal（含 `selector` / `fields`）；三个生成器与请求校验只消费它；页面 `readResponse` 行留在 `page-probe-auth.ts`（ADR-0197）。
- **页面结果信封（page-answer）** module（`shared/src/host/data/page-answer.ts`）拥有页面脚本 / 通道回来的 `ok` / `data` / `text` / `value` / `code` / `message` / `hint` 信封读取与 `DataError` 组装；通道、配方、many 与读取计划只交成功字段、默认码与默认消息，通道与 many 保持不透传 hint（ADR-0208）。
- **配方线上请求（recipe wire）** module（`shared/src/host/data/recipe-wire.ts`）先校验配方再推导一次线上请求（origin / method / url / headers / body / contentType / auth / response / authLoss）；页面脚本、描述与公共通道都从同一份推导读取（ADR-0175）。
 - 四个 DataReader 入口的校验与脚本准备由 **数据准备（data prepare）** module（`adapter-runtime/src/data/data-prepare.ts`）统一拥有；配方到线上请求的推导仍归 recipe-wire（ADR-0175），页面脚本生成仍归 shared 的 `scriptOf` / `scriptOfMany` / `scriptOfPlan`（ADR-0247）。
- 模块宿主 `mount({ data })` 的 `data` 是 `UnitDataReader`：`DataReader`（read + plan）+ 配方 / 写四法；卡片只消费模块路由，不直接读。

### 4.4.2 读取计划（plan）

`plan` 是 `DataReader` 与 `UnitDataReader` 的**必备成员**，服务「后一跳要用前一跳结果」的多跳读；配方只覆盖单跳。

```ts
const out = await data.plan(
  {
    origin: 'https://oa.example.com',
    loginUrl: 'https://oa.example.com/',
    authLoss: { path: 'errorCode', equals: '002', messagePath: 'msg' },
    steps: [
      { name: 'key',
        request: { method: 'POST', path: '/api/split', contentType: 'form', body: { a: '1' } },
        response: { kind: 'json', path: 'sessionkey' } },
      { name: 'rows',
        request: { method: 'POST', path: '/api/rows', contentType: 'form',
                   body: { dataKey: '{{key}}', pageSize: '100' } },
        response: { kind: 'json', path: 'datas' } },
    ],
  },
  { signal },
);
// out.key / out.rows：每步 { ok, data | error, elapsedMs }；失败后后面的步标 skipped
```

读会话按**站点**分：配方没写 `session` 时，`origin` 的主机名决定会话（`workbench-read-<host>`），
同一站点共用一个标签、排一次队；不同站点各用各的，并行读互不导航。池子上限 8 个
（`BROWSER_READ_SESSIONS` / `readSessions`），超了按最久未用关掉，正在读的不动；另外闲置超过
10 分钟（`BROWSER_SESSION_IDLE_MS`）的也收掉，常驻应用不会把标签越攒越多。

写会话再分一层（`workbench-write-<host>`）：同一站点的读与写各用一个标签，读的导航不会把写到一半的
页面顶掉；同站点的两次写仍在同一个会话里排队，服务端不会被并发打。录制固定 `workbench-rec`。

会话名登记在运行时根下的 `state/sessions/<pid>.json`；启动时清掉已经不在的进程留下的会话（它们
在浏览器里不会自己消失）。

运行时的标签落在它自己的**容器窗口**里（Chrome 里那个名为 `OpenCLI Browser` 的标签组），不占用用户的
窗口；容器窗口不随会话关闭而消失，用户关掉它，运行时下次自己再建一个。

- 仍然是**一次 eval、多次 fetch**：凭据只在页面里，宿主不碰 cookie/token。
- 每步 `response.kind` 是 `json`（可带 `path`）/ `text` / `bytes`（`{ base64, size, contentType }`）/
  `html`（`selector` + `fields`，用 `DOMParser` 解析 fetch 回来的文本）。
- 错误码 `DataErrorCode` 含 `invalid-request` / `http` / `auth` / `timeout` / `aborted` / `skipped` /
  `parse` / `command` / `browser` / `permission-denied`；`skipped` 出现在失败计划的后继步与写计划里没确认的步。
- 引用 `{{步骤名}}` / `{{步骤名.路径}}`，只许向前引用；构建期用 `planProblemOf` 自检；
  一次最多 32 步，页面里有 deadline 与每跳超时。
- 每步一支结果，`plan` **不抛错**：调用方判 `.ok`。flow 的 `{ data }` 步骤会包成
  `DataStepError` 再抛；直接调用的模块要自己判 `.ok`。
- `signal` 走调用级 options，不在 `RequestPlan` 里；同 `session` 的浏览器读串行，不同 `session` 并行；
  `plan` 默认不自动导航，要打开页面传 `{ open: true }`。
- 分页用 `repeat`（数字区间）或 `while`（原始 JSON 的某条路径等于目标值），最多 50 轮；
  HTML 用 `response.kind: 'html'` + `selector` / `fields`。
- `bytes` 可加 `saveAs: 'attachment'`：宿主把 base64 交给附件服务，结果换成附件引用，不再把大块二进制塞进卡片。
- 写计划用 `UnitDataReader` 的 `submitPlan(plan, { idempotencyKey, confirm })`（v2 适配器六法都必备；v3 适配器可省略，模块调用回 `invalid-request`）：每步先问 `confirm` 再写，GET / 分页
  直接拒；写失败不重试，后续步骤标 `skipped`；`onStep` 给长任务行推步骤。长任务启动本身已过用户确认，
  里面直接传 `confirm: () => true`，不逐步弹审批。
- 每步失败信封的读取与 `DataError` 组装走 **页面结果信封（page-answer）** module；plan 传入 `shape` 默认码与 `这一步没读成` 默认消息，并保留原来的 hint / pageCode 行为（ADR-0208）。
 - 写计划的准备（幂等键非空、每步 GET / 自带 Idempotency-Key / 分页限制、计划校验与脚本失败映射）归 **数据准备（data prepare）** module（`adapter-runtime/src/data/data-prepare.ts`）；确认、执行、前一步结果字节上限、附件保存与 skipped 仍归 `submit-plan.ts`（ADR-0247）。
- `authLoss` 命中整支失败并回 `auth` + `helpUrl`；flow 的 data 步骤会把它翻成 `needs-human`。
- `DataReader` 契约必备 `read` + `plan`；`AdapterSet` 协议是 v3（`ADAPTER_SET_API_VERSION = 3`，`SUPPORTED_ADAPTER_API_VERSIONS = [2, 3]`）。v3 集合校验 `data.read` + `data.plan`，旧四法忽略；v2 兼容窗仍校验旧六法并保留给模块数据端口。缺成员会在加载时报 `missing-member` 并回退默认集合。v2 兼容窗关闭计划见 ADR-0461（目标 1.9.0 发布后移除，跟踪工单 `private-docs/.scratch/adapter-reader-v2-removal/`）。

### 4.5 第三方适配器集合

第三方发布一个普通 ESM 包，实现 `AdapterSet`，或只交部分成员（`AdapterOverride`）：

```ts
// @acme/adapters-set
import type { AdapterOverride } from '@dsh-workbench/shared/host';

export function createAdapterSet(ctx): AdapterOverride {
  return { apiVersion: 3, id: '@acme/adapters-set', version: '1.0.0', data: myDataReader };
}
```

```text
@acme/adapters-set
  ├── acme-http
  ├── acme-browser
  └── acme-db
```

安装到 profile 后，用 config 选它：

```yaml
# ~/.dsh/profiles/<名字>/cordis.patch.yml
- id: workbench
  config:
    adapterSet: "@acme/adapters-set"
```

- 值只接受包名；`file:` / `http:` / 绝对路径 / 相对路径都是 `malformed`。
- 不需要给 set 单独加 `dsh.profile.bundles`，也不依赖 patch 行顺序：`apply` 显式加载。
- 任意提供的成员都按端口逐个校验；没提供的成员由默认 set 补齐（`CoreAdapterSet` 是只交核心三件 `data` / `supply` / `runtime` 的简写）；全部必备成员都在才算完整集合，不再触发默认 set。
- 失败不抛：默认 set 生效，启动日志与 `/health` 的 `adapterSet` 里能看到原因；部分覆写在 `defaulted` 里点名默认成员，语义问题在 `problems` 里。

完整契约、包形状与回退表见 [`ADAPTERS.md`](ADAPTERS.md)。

### 4.6 运行时状态与站点命令面

- **opencli 运行时状态（opencli runtime status）** module（`adapter-runtime/src/cli/opencli-status.ts`）拥有命令解析、隔离副本的版本 / 入口 / 支持区间与通道握手；preflight 安装守卫、health、版本报告、方言、后台命令与浏览器读取都读同一份解析（方言取 `opencliRuntimeOf(ctx).report.cli`）。状态查询只从这里导出，转发模块与没有消费者的谓词已删除；安装命令 helpers 留在 `opencli-runtime.ts`。pin 命中、入口存在、版本在支持区间才算已安装。
- **opencli 站点命令面（opencli site command surface）** module（`adapter-supply/src/plugin-sites.ts`）拥有站点清单、按平台转义读取 CLI 命令面、站点↔命令归属与失败回退快照（失败时 `sites` 已带 `declared`）；probe、供给端口与插件工具合成都消费这一份，供给端口不再直接读站点文件。插件工具只合成站点声明且命令面里存在的命令。本地命令面文件读取走 adapter-runtime 的 opencli-command-face（ADR-0207）。
- **自更新 marker（self-update marker）** module（`shared/src/host/supply/release/self-update-marker.ts`）拥有 `self-update.json` 的规范化、状态转移、字段保留写入、busy / runnerGone / confirmed 谓词与视图 state 归一；启动、runner、进度、journal、settle、resume 与视图都只经它读写，lease 只当互斥锁（ADR-0155）。
 - **自更新起始状态（self-update start）** module（`adapter-probe/src/self-update/self-update-start.ts`）拥有一次自更新的起始事实（起始 marker 事件及 `migration`、救法命令、路径、版本、安装集）；计划、步骤与 runner 读回的计划 marker 共用同一份起始状态（ADR-0229）。
 - **自更新步骤执行（self-update step runners）** module（`adapter-probe/src/self-update/self-update-step-runners.ts` + `self-update-switch.ts`）按 `step.kind` 查表分派 8 种步骤（version / install / verify / switch / expect-boot / prune / bundles / marker），switch 一支与恢复路径、`waitOutInUse` 独居 `self-update-switch.ts`；`self-update-run.ts` 只留循环、抛错兜底与失败收尾（ADR-0303）。
 - **启动体检步骤执行（preflight step runners）** module（`adapter-probe/src/preflight/preflight-step-runners.ts`）按 `preflightStepOrder()` 逐一走查 7 步（toolchain / runtime / host / cli / bridge / diy / warm），每步一条 runner 管起跑（`open`）与落座（`settle` → continue / halt / deferred）；diy 声明在 cli 门前起跑，bridge 可预热自愈时把复检挂进延迟表、diy 结论排在 warm 之后；`preflight.ts` 只留状态、`exec` / `probeVersion` / `probeBridge` / `installOpencli`、上下文装配与走查循环（ADR-0305）。
 - **探针实例状态（probe instance state）** module（`adapter-probe/src/probe/probe-instance.ts`）拥有桥事实 `BridgeFacts`、release 版本缓存与 release bin 缓存；`adapters-default` 的 runtime port 创建一个实例，health / preflight / probe / supply 共用，模块级 `let` 与全局 reset 已删除（ADR-0237）。

## 5. 单元协议

### 5.1 模块与单元

- **模块**：有 npm 包名、`package.json`、构建产物的工作台包；**不是** dsh 插件页里的组合包。
  它装成 profile 的普通依赖，并在 profile 的 `cordis.patch.yml` 里占一行（`wb-<unit>`）被装载；
  包里不声明 `dsh.bundle`，因此 dsh 的插件页不出现它。`dsh.bundle` 只作为**老包兼容**保留：
  仍声明它的包按组合包装载（进 `dsh.profile.bundles`、不写行）；启动日志会点名，请在重新发布时去掉。
- **单元**：模块在工作台里的那一格：id、卡片（可选）、工具、挂载面。

一个包 = 一个单元；一个单元在宿主与浏览器各有一半。安装后即启用，不提供启用/停用，只能卸载
（删行 + `pnpm remove`）。

### 5.2 静态清单

```jsonc
"dsh": {
  "client": {
    "platform": "web",
    "inject": ["@dsh-workbench/core"],
    "external": ["@dsh-workbench/core/client"]
  },
  "workbench": {
    "apiVersion": 3,
    "unit": "my-thing",
    "title": { "zh": "我的东西", "en": "My thing" },
    "card": { "order": 90 },
    "tools": [{ "name": "my_thing_read", "writes": false }],
    "host": { "inject": [], "writes": [] },
    "needs": [
      {
        "kind": "extension",
        "runtime": "opencli",
        "name": "acme-workflow",
        "commands": ["acme-read"],
        "purpose": "读写工单",
        "sources": [{ "kind": "npm", "package": "opencli-plugin-acme", "registryEnv": "ACME_REGISTRY" }]
      },
      { "kind": "bin", "name": "acme", "purpose": "平台命令" },
      { "kind": "env", "name": "ACME_TOKEN", "purpose": "访问令牌", "secret": true }
    ]
  },
  "workbenchFaces": { "host": "src/host.ts", "client": "src/client.tsx" }
}
```

- 只有**组合包**（含还没重新发布的老模块）才声明 `dsh.bundle.patch`；工作台模块不声明它，
  靠市场写入的那一行装载。**新模块不要再声明 `dsh.bundle`**：装载方式以「在不在
  `dsh.profile.bundles` 里」为准，两种声明同时出现在一个包里只会让插件页多一行。
- `apiVersion` 管形状；不认就不装、不挂。v3 把卡片标题挪成顶层的 `title`（`{ zh, en }` 字面量，`card` 只剩 `order`），v2 声明会被拒收并给迁移提示；v2 起 `env` 换成 `needs`。
- `apiVersion` 与 core peer 是两把尺子：前者管清单形状，后者管服务面。dsh 自己的兼容预检只认 `engines.dsh` 与 `@deepseek-ai/dsh*`，**不认 `@dsh-workbench/core`**；core peer 由工作台自己判：发现页按运行版本判兼容，已装行与源上最新版不满足时标「要求工作台 X，当前 Y」，更新前直接拒，加载时只记 warn、不拒挂。
- `needs` 只有四种 `kind`：`bin`（机器上的命令）/ `extension`（运行时插件）/ `lib`（共用 npm 依赖）/ `env`（环境变量）。
  未知 `kind` / `source.kind` 判红；need 内未知字段降为警告，`x-` 前缀忽略；`purpose` 必填。
- `lib` 自己会起运行时的命令（发布编排库自己 `execFile('opencli')` 就是这种）就写 `runs: ["opencli"]`：
  工作台在 `libs.load` 之后把「跑这个运行时」的执行器注入库的 `setOpencliRunner` —— 执行器走模块读缝，
  与面板同一份 opencli。库版本旧、没有这个接缝时退回它自己按 PATH 找，只记一条 warn。
- `sources` 按顺序试（本地 → 私有 → 公共），没写就只探不代装。
- 这些依赖怎么被判、怎么修，见 §5.10。
- `peerDependencies['@dsh-workbench/core']` 管服务面；判它的四处是发现页、已装行、更新前检查与加载日志（细节见上一条）。
- `host.writes` 声明模块会写哪一档：`unit`（运行时根下自己的数据目录，常开）或 `workspace`（当前会话工作区）；
  没声明就不给执行缝门面。模块起命令走 `deps.seam`，不直接拿 dsh 的 shell 服务（模块判据会拦）。
  Windows 上这个门面起的命令按平台例外用 `danger-full-access`（只读不覆盖），详见 [PLATFORM-BOUNDARIES.md](PLATFORM-BOUNDARIES.md) §8。
  工作台自己的执行缝：`run` 走 dsh 的 `ctx.shell` + `ctx.sandboxPolicy`，不另写 shell；`spawn` / `open` / 宿主后台命令走工作台自己的 process host（detached、双向管道、完整 env）。宿主侧不 require dsh 包，dsh 类型只经 `@dsh-workbench/shared` 的别名层；bash / pwsh 由组合层按 `process.platform` 选，执行缝不翻译方言。
  子进程句柄的生命周期（settled 锁存、`exit()` 一次性 promise、`onExit` / `onError`、`kill`、`errorOf`）由 `seam/handles.ts` 的 `childLifecycleOf` 唯一拥有，`spawnHost` / `openHost` 只填参数与 warn 文案；host 的 `spawn` / `open` fact 由 `seam/facts.ts` 的 `hostFactOf` 生成（ADR-0304）。
  它不是进程隔离：模块宿主代码与宿主同进程，安全边界仍是「装不装模块 + 审批」。
- `workbenchFaces` 只给门禁算可达性，运行期不读。
- 不认识的键会让清单被拒；拼错由 `protocol` 判据与运行时同一套拦下。

### 5.3 宿主面

```ts
const face = {
  unit: 'my-thing',
  mount({ data, ctx, manifest, seam, store }) {
    return {
      routes: { 'my-thing': readRoute, 'my-thing/detail': detailRoute },
      registerTools: () => [],
      factsOf: () => ['my-thing'],
      needsApproval: {},
      prefs: { resource: 'my-thing', handle },
      actions: [{ resource: 'my-thing/act', handle }],
      provision: { handle },
      context: { kinds: ['my-thing'], render },
      warmReads: () => [['my-thing']],
      longTasks: registry,
      gate: { deniedTools, denyReason, subscribe },
    };
  },
};
ctx.get('workbenchUnits').register(face);
```

`mount()` 的返回值就是工作台与单元的契约；工作台不认业务、不认工具名。

挂载面拿到的 `HostKit` 有两把会话读法：`sessionWorkspace(exec)` 是原始 cwd；`workspaceRootOf(exec)` 是**工作台目录根**（按 ADR-0134 解析）。模块与宿主插件工具写目录级状态、读看板配置时统一用 `workspaceRootOf`，不自己判断 cwd 归属。
- **工具执行会话读取（tool exec session）** module（`shared/src/host/unit/tool/tool-kit.ts`）拥有工具执行上下文到会话 id / 工作区 cwd 的字段读取：`sessionIdOfAgent` 只读契约里的 `agent.session.id`，`sessionIdOf` 委托它，`sessionWorkspace` 读 `header.cwd`；spill owner 与审批 gate 都经 shared 入口，不再各自读 `header.id`（ADR-0255）。
- 面板套件自己的工具由**工具描述表（panels tool descriptor）** module（`modules/panels/model/tools/tool-descriptor.ts` 定义描述符与编译；`panels-tool-descriptors.ts` 汇总各家族）按工具声明 parameters / output / parse / precheck / approval / execute；工具注册、ParseTable 与审批策略从同一份列表编译，`unit.ts` 的 manifest `writes` 与 pack 归属仍单独声明（ADR-0158）。
 - **面板工具面（panels tool surface）** module（`modules/panels/model/tools/tool-surface.ts`）拥有唯一有序家族表 `PANELS_TOOL_SURFACE`（每项带 family id、成员描述符、运行装配、启用条件与注册顺序；diy 家族保持原三段穿插）；`PANELS_TOOL_FAMILIES` / `PANELS_TOOL_FAMILY_IDS` 与 parse / 审批视图从该表派生，生产注册入口为 `registerPanelsToolSurface`，旧的逐家族 `registerX` 与 `compilePanelsToolSurface` 的 `register` 分支已删除；`panels/index.ts` 只交出运行依赖（ADR-0173、ADR-0210、ADR-0230）。
- **长任务停止（long-task-stop）** module（`shared/src/host/unit/long-task-stop.ts`）拥有一次停止的查找、stopping、工作区围栏、`stoppable` 与 `stop(id, by)` 判定；`<unit>/runs/stop` 动作路由与 `workbench_long_tasks_stop` 工具只做各自的 envelope / 文案适配（ADR-0199）。
- **长任务等待动作（long-task-actions）** module（`shared/src/host/unit/long-task-actions.ts`）拥有回执 / 复查 / 确认 / 已查看的等待判定与结果形状；`<unit>/runs` 路由与工具只做 envelope / 文案适配（ADR-0217）。
- **长任务注册表（long-task-host）** module（`shared/src/host/unit/long-task-host.ts`）提供 `createLongTaskHost` 与 `createLongTaskRegistryPort`：按 `(unit, key)` 持有树注册表，经 `LongTaskRegistryPort` 注入长任务宿主，同 key 复用 / `rebind` / 清表都在这里；`app/host/seat.ts` 在插件 apply 时建表并在卸载时 `dispose()`，`kernel/host/mount-units.ts` 只转手，shared 不触 `globalThis`，长任务不再跨插件重载存活（ADR-0018、ADR-0133、ADR-0218）。
- **调试 / 录制拒绝（hold-refusal）** module（`shared/src/host/diy/hold-refusal.ts`）拥有 Hold / 调试 / 录制的拒绝判定与拒绝码；store、precheck 与动作路由共用同一判定，文案仍留在调用点（ADR-0215）。
- **表面查询（diy surface）** module（`core/src/shared/api/host/diy-recon/diy-surface.ts` 的 `surfaceAnswerOf` / `surfaceCallOf`）拥有一次表面查询的答案：scope 分派、工具链调用与两面清单查询、按名字找文件 / 摘录 / 近似名 / 类型提示、清单与名字文本渲染与平台文本；工具链定位与 argv / stamp 收在 `core/src/shared/api/host/diy/diy-toolchain.ts`，`skillDirOf` 并在 `diy-deps.ts`；`core/src/modules/panels/model/diy/diy-surface.ts` 只留工具描述符壳（参数表 / 描述 / plainJson 包装与多名字循环）。
- **模块版本事实（module-version-facts）** module（`shared/api/host/release/module-version-facts.ts`）拥有已装模块版本 payload 的领域推进（名册、拒因、探测、可见版本、阻断、读进度与工作台版本）；HTTP handler 只做 query 适配，`modules_list` 直接调用它，读取失败时保留市场清单并在文本与 `versionsProblem` 报告原因（ADR-0206）。

### 5.4 浏览器面

```ts
ctx.get('workbenchUnits').registerUnit({
  unit: 'my-thing',
  messages: {
    zh: { 'myThing.cardTitle': '我的模块' },
    en: { 'myThing.cardTitle': 'My module' },
  },
  card: (props) => <Card {...props} />,
  steps: { detail: { titleKey: 'myThing.detail', View: Detail } },
  approval: {
    tools: ['my_thing_write'],
    plan: (input, t) => ({
      object: t('myThing.approval.object'),
      change: t('myThing.approval.change'),
      target: t('myThing.approval.target'),
      impact: t('myThing.approval.impact'),
    }),
    render,
  },
});
```

卡片从 kit 取组件；不手搓 dsh 原语。写工具的宿主 `needsApproval` 另交 `headline`（动作 + 对象的陈述句）；`plan` 是四行下限，`render` 可选。

### 5.5 清单单一真相

```text
已装模块 package.json
  → 宿主 UnitManifest（名字：title 来自声明，titleKey 是工作台合成的那个键）
  → GET /workbench/api/unit-manifests
  → 浏览器 setManifests()
  → 无清单的卡片不挂
```

浏览器不读模块 `package.json`，不在浏览器再写一份清单。
`titleKey` 恒等于 `unitTitleKey(id)`：有没有卡片都指向同一个词表键，展示方一律 `t(titleKey)`，
不再写「没卡片就退回单元 id」的兜底。

### 5.6 装配期

- `host.inject` 缺一个就挂不上；`host.optional` 缺了降级。
- `host.origins` 声明模块会读的站点根；声明后 `deps.data` 的 HTTP / 配方 / 计划只放行这些 origin；
  无 URL 的 browser 脚本与 command 读不在校验范围；path / registry 安装预检会展示。
- 路由名必须是 `<unit>` 或 `<unit>/…`。
- 路由 / 偏好资源 / 动作资源 / 上下文 kind 重名只废后来那个单元。
- `gate` 与 `provision` 全壳只能有一个提供者。
- `gate.denyReason(name, context)` 可选：模型调了当前被收起的名字时，工作台拿它当拒绝理由（给 agent：
  发生了什么 + 下一步），替掉 dsh 自己的 `unknown tool`。它与 `deniedTools` 必须是同一份真相 ——
  能给出理由的名字，必须在 `deniedTools` 里。
- `mount()` 失败要撤回已注册工具（路由在 mount 成功后才收）。
- 清单 `tools[].name` 与 `registerTools()` 实际名字对账；`writes: true` 必须有审批。
 - **宿主面挂载探针（mount probe）** module（`shared/src/testing/mount-probe.ts`）按完整的 `UnitMountDeps` 装配门禁用宿主、工具注册 / 注销、effect 释放与 dispose 幂等，并把实际构造的依赖键集与 `UNIT_MOUNT_DEP_NAMES` 对账；假 DataReader 来自 `testing/data.ts` 的 `createFailingDataReader`，ctx / logger 与另外两个探针共用 `testing/module-face-probe.ts` 的 `createFakeHostContext`；真实单元的挂载与释放仍归 `mount-units` / `unit-lifecycle`（ADR-0186、ADR-0233、ADR-0235）。
 - **模块面假宿主探针（module-face probe）** module（`shared/src/testing/module-face-probe.ts`）拥有模块产物（host / client）的假宿主载入、apply 与登记收集：`probeHostApply` 调 `dist/host.js` 的 `apply` 收宿主面，`probeClientApply` 按 `window.__ModuleLoader__.load` 取 factory、配假 require 并收浏览器登记对象，问题以 `{ kind, message }` 返回；`createFakeHostContext` 与 `fakeReact` / `fakeKit` / `fakeDshPackage` 由宿主 apply / 浏览器 apply / 挂载探针共用；module-tools 的 `contracts` / `cards` / `wording` 只消费结果并格式化既有文案（ADR-0233）。
 - **假端口基础（fake ports）** module（`shared/src/testing/fake-ports.ts`）拥有 `AdapterSet` 的空端口与默认假行为，`fakeAdapterSet(overrides?)` 只收差异（端口对象可只给要改的成员），`mount-probe` 的假 DataReader / 上下文不再另写一份；`vitest.setup.ts` 的中央 mock 保留并填缺省端口，原因见 ADR-0235。
 - DIY 流程的步骤字段 / schema / 下一步 / 错工具提示由**流程定义** module（`modules/panels/model/flow/definitions.ts`）拥有；**方案调用（plan call）** module（`modules/panels/model/flow/plan.ts`）的唯一入口组装会话与流程状态，一次返回判定、方案草稿与推进 / 重启结果；审批、工具 `execute` 与 `planStep` 只做适配，`execute` 只判一次，`planStep` 不再自行重判（ADR-0157、ADR-0240）。
- **计划审批字段（plan approval fields）** module（`shared/src/lib/plan-approval.ts`）拥有写工具审批四格的唯一字段表 `PLAN_APPROVAL_FIELDS`（字段名 / 标签键 / description / 必填）与统一判法 `planApprovalOf` / `planApprovalMissingOf`；`definitions.ts` 的 `PlanApproval` 类型与 `PLAN_DRAFT_PROPERTIES.approval` schema、`plan.ts` 的 `validatedApproval`、`approval-rows.ts` 的 `planApprovalRows` 都从它派生（ADR-0331）。
- DIY 页面工具的共同闸门由 **DIY 页面闸门（diy page gate）** module（`modules/panels/model/diy-browser/diy-page-gate.ts`）的 `pageGateOf(facts)` 拥有：单元 / 桥 / 约定与桌面 / 占用 / 暂停、握手后的连不上 / 不是工作台、离板与板闸按一条顺序裁决并给出 code 与文案；`pageAt` 只取数据、bind 与组装句柄。
- **DIY 单元清册（diy units）** module（`modules/panels/model/diy/diy-units.ts`）拥有会话登记工作区解析、工作区模块与已安装单元清单、按名取单个单元的 `unitAmong` / `unitOf`、未给标识时的自动选单 `unitPickOf` 与缺失文案 `missingUnitText` / `unitRequiredText`；DIY 工具、调试工具与页面闸门共用同一份。工具结果形状归 **工具输出（tool output）** module（`modules/panels/model/tools/tool-output.ts`）的 `DIY_OUTPUT` / `plainJson`，入参数字解析 `asNumber` 归 `modules/panels/model/tools/tool-params.ts`。
- **流程游标（flow-cursor）** module（`shared/src/host/flow/cursor.ts`）拥有步骤形状、`flow.target` 回落与每步 `stopWhen` 先于 `when` 的 `run` / `skip` / `stop` 判定；`run` / `open` / `check` / `task` 共用，`targetOf` 保留公开别名（ADR-0225）。
- **流程步骤引导（step-guidance）** module（`modules/panels/model/flow/step-guidance.ts`）拥有步骤 → 工具 / pack / 下一步动作；`STEP_SPECS.tool` 与 `flowPacksOf` 归它，流程提示词迁到 `modules/panels/model/flow/diy-flow-prompt.ts`，整句文案仍归流程定义（ADR-0219）。
- **JSON Schema 子集（json-schema）** module（`shared/src/host/schema/json-schema.ts`，shared 内部，不经 public barrel 导出）拥有类型（含 `integer` 与 `type` 数组）、枚举、必填、属性 / 数组递归与问题顺序；AI 结构化输出与流程步骤校验只映射各自的中文句子，流程侧不检查未知关键字（ADR-0201）。

### 5.6.1 工具包（按需加载）

默认工具面只有三把控制工具（`workbench_toolbox_list` / `_open` / `_close`），其余工作台工具收在
工具包里按会话打开：

- 三类包：`manage`（面板 · 安装 / 卸载 / 更新模块 · 模块市场 · 长任务）、DIY 子包（`diy-flow` 默认；
  `diy-probe` / `diy-build` / `diy-page` / `diy-debug` / `diy-record` 按需）、以及每个挂在板子上的
  模块 / 插件各一个 `unit:<id>`；dsh 的 MCP server 另外各收一个 `mcp:<server>`（工具面第一次装配时
  从 `mcp__<server>__*` 认出来；它们自己的审批仍走 dsh，不归工作台）。MCP 这一条**默认不启用**：
  工作台设置里的「MCP 按需加载」打开后才走包（本机 `$DSH_HOME/workbench/settings.json`），关着时 MCP 工具照旧全量。
- 包不是新注册的工具 —— 注册照旧，包只决定"进不进上下文、能不能调"。模块可以在清单里给工具写
  `onDemand: false`，表示它不随包收（常驻）。
- 状态按会话（宿主内存）；DIY 模式默认只开 `diy-flow`（`manage` 不提供，管理工具分布在 `diy-flow` / `diy-build` 中），其余会话从空开始；
  显式 open/close 覆盖默认。
  preset 一律读会话投影（`presetOfSession`，控制工具与收窄同一份）：工坊首会话由宿主在工坊工作区为空时按 DIY preset 建，
  其余 dsh 自己建的会话仍可能先落到默认模式，再由客户端补选（失败可见、可重试）。
- 开启工具包不审批：它只是把工具解锁到本次会话，包里的写工具仍逐条问；非法 / 没在板子上的单元
  照样被拒；关闭不审批。
- **发现性**（ADR-0108）：默认面就是模型能读到的全部索引，所以三把控制工具的文案里带一张最小能力地图
  （能力 → 包的字面量，含 `mcp:<server>`），且不抬 `tool-surface.test.ts` 的字数棘轮；
  「这台机器上具体有哪几个 `unit:<id>` / 哪台 `mcp:<server>`」不常驻，按需交给 `workbench_toolbox_list`，
  猜错的名字由下面那条「失败转发现」接住。**优先级那句不进工具面**：它以系统提示词段注册
  （`workbench:tool-priority`，order 700，`shared/api/host/workbench/workbench-priority.ts`；每个会话注入一次，
  flow 子 agent 由动态文本给空），工具面只留「是什么 + 什么时候调用」——策略走权限最高的通道，
  目录留在按需的地方。
  运行环境同理：`workbench:environment`（order 702，`shared/api/host/workbench/workbench-environment.ts`）在注册时按
  宿主 surface 写定 Desktop / web 与页面调试有没有，agent 不用撞上报错才知道这台机器是哪一种。
  运行期 skill（`workbench-capabilities`）那条已撤：它只省一次
  `list`，却要按 agent 重复注册、失败只留一行日志，包一多描述还会被 skill 目录的 500 字上限截断。
- **失败转发现**：模型调一个当前被收起的工具时，`gate.denyReason` 把 `unknown tool` 换成"它属于哪个包、
  下一步调 `workbench_toolbox_open`"；同一道判断也让被收起的写工具不再弹一张点了也白点的审批屏
  （`shared/api/host/tool/approval-gate.ts` 的 `deniedReasonOf`；从 agent 与挂载面取理由的是
  `shared/api/host/tool/closed-tool-gate.ts`，`app/host.ts` 只留一行接线）。
- 工具面的收窄只在注册期 `restrict`：dsh 的 `system-prompt/assemble` 瀑布传入的 assembly 不带 `tools`（ADR-0108 §4），
  装配期改清单那条 `narrow` 已删除；装配期那条监听只刷新插件命令面（返回原样）。
  MCP 的 deny 与其它门一起进注册期同一份 `deniedNow`（`mcpScope.denied`）。
  板子隐藏的单元与今天一样始终收着，开启工具包也绕不过去。
- 装配期、工具面、审批的实现落在 `modules/panels/model/tools/toolbox*.ts` 与 `modules/panels/unit.ts`。

### 5.7 生命周期

```text
市场安装（pnpm add --dir <profile> + 写一行 wb-<unit>）
        │
        ▼
profile/package.json（普通依赖） + profile/cordis.patch.yml（wb-<unit> 行）
        │
        ▼
core 读清单（bundles ∪ dependencies） ──► UnitManifest
        │
        ├── host: 模块 apply(ctx) → workbenchUnits.register(face)
        │        └── mountUnits(face.mount({data,...}))
        │              ├── routes
        │              ├── tools + approval
        │              ├── prefs / actions
        │              └── facts / long tasks
        │
        └── client: registerUnit({card,messages})
                 └── GET unit-manifests
                       └── 卡片上板

市场卸载（删行 + pnpm remove）
        │
        ▼
行撤下 → 宿主撤路由 / 工具 / 写通道 → 浏览器撤卡片
```

装载器只认 profile 的 patch 行；模块的 id 必须等于包名（`dsh.workbench.unit` 决定
`workbenchUnits` 里的那一格，行 id 用 `wb-<unit>` 只是工作台的命名空间）。

宿主侧的增删由 **单元生命周期（unit lifecycle）** 一个 module 拥有（`kernel/host/unit-lifecycle.ts`）：
它持有 `mounted` / `mountFailures` / `longTaskRuns` / `factsOf` / `routesOfUnit` / `owners` 这些表，
以及挂载、卸载、失败回滚、`sync` 与路由 / renderer 的增删；`mount-units` 只构建来源数据，`app/host.ts` 只交依赖并接注册表与工具面回调。
生命周期持有每份挂载的注册 / 释放句柄，统一做冲突拒绝、表写入、写通道重绑与唯一释放路径；冲突拒绝对所有已挂单元生效，
第二个占用同名路由 / 偏好 / 动作 / 对话引用 kind、启停闸门或机器供给的单元会被拒绝。失败回滚与卸载共用同一份清理，新增一类资源只改这一处。
资源冲突判定与占用表归 **单元认领表（unit claims）** module（`kernel/host/unit-claims.ts`）：`claimsOf(item)` 把一台单元的路由 / 偏好 / 动作 / 对话 kind / 启停闸门 / 机器供给各变成一条认领（`{ kind, key, reject?, conflict? }` 与 `apply` / `undo`），`createClaimTable()` 持一张 `kind + key → unit` 占用表、`ownerOf(resource)` 兼容读面（只认路由 / 偏好 / 动作）与逆序 `release()`；七句冲突文案、路由命名空间拒绝与 `ownerOf` 的覆盖 / 只删自己语义不变（ADR-0306）。

长任务注册表同样按插件 apply 建一份：`app/host/seat.ts` 在 apply 时经
`createLongTaskRegistryPort` 建表、交给长任务宿主，并在 `ctx.effect` 的卸载回调里 `dispose()`。表不再住在
`globalThis`，也不随插件热重载存活；`dispose()` 只清表，不停止在跑的任务。重载后新实例从空表开始，
同一目标可以再起一趟（ADR-0018、ADR-0133、ADR-0218）。

**已经在 profile 里的模块怎么迁过来**：从 `dsh.profile.bundles` 里去掉这个包（插件页取消启用即可），
再在模块自己的仓库去掉 `dsh.bundle`，重新发布一版。规则按「在不在名单里」判，不看声明：

| 在 `dsh.profile.bundles` 里 | 声明了 `dsh.bundle` | 装载方式 |
|---|---|---|
| 是 | 是 | 按组合包装载，不写行；启动日志点名，请在重新发布时去掉该字段 |
| 是 | 否 | 组合包（不是工作台模块） |
| 否 | 是 | 写 `wb-<unit>` 行（只装一份），启动日志点名 |
| 否 | 否 | 写 `wb-<unit>` 行（正常路径） |

也就是说：**先把它从名单里去掉，下一次启动 `syncModuleRows` 就会补上 `wb-<unit>`**；不会出现「组合包 + 行」
两份装载。市场装模块时把包名一起发给宿主（`install-bundle` 请求的 `pkg`），宿主按它核对名单，
不再从 git 路径末段推包名。

### 5.8 状态与配置

```text
卡片显示 / 隐藏
      │
      ▼
panel-state 资源（machine / 工作台目录根）
      │
      ▼
WorkspaceStore ──► POST /workbench/api/prefs
      │
      ▼
浏览器 hook / refreshToken ──► 卡片重绘

单元自己的配置
  unit prefs / actions
      │
      ▼
资源 handler ──► WorkspaceStore / 外部副作用
```

- 显示状态按**工作台目录根**（`HostKit.workspaceRootOf`，按 ADR-0134 解析）存：同一工作区的不同目录会话互不覆盖，换项目也不会串。
- **工作台目录根**的唯一解析是 shared 的 `workspace-folders.ts`（`workspaceDirectoryRootOf` / `workspaceRootOf`）：宿主的 `workspace-root.ts` 对会话 cwd 与工作区文件夹都做 realpath 规范化，经新增的 `workspace-folders` 路由给出规范化后的文件夹；浏览器的 `shared/api/workspace-snapshot.ts` 把它们合入工作区 / environment 快照。官方 dsh UI 仍读官方 `workspaces`，工作台组件读 `workbenchWorkspaces`（官方 `workspaces` root hook 不允许覆盖），符号链接、尾斜杠与次要文件夹得到同一个根（ADR-0183）。
- **工作区显示名（workspace name）** module（`shared/src/lib/workspace/workspace-name.ts`）拥有默认工作区判定 `isDefaultWorkspace`、目录名 `workspaceDirOf`、两行显示 `displayNameOf`、单行标签 `workspaceLabelOf` 与默认工作区哨兵翻译 `workspaceLabelTextOf`；左栏切换器 / 行标签 / 菜单 / 删除对话框、会话归属与最近分组、宿主最近座位快照都投影同一结果，只有宿主仍负责取 environment 主目录与失败日志。
- 单元只通过工作台给的专属目录读写状态；不自己找全局文件。
- **工作区模块存储（workspace store）** module（`shared/src/host/runtime/fs/workspace-store.ts`）拥有模块按工作区 / 机器隔离的读写目录与损坏配置保护的唯一实现：读不出记 `CONFIG_CORRUPT` 并 warn 一次，写前把坏文件备份到 `.corrupt/<扁平名>.<stamp>`，备份失败拒绝覆盖并保留原文件；零调用的 `unit-config` 读写器与内部导出已删除（ADR-0332）。
- profile 的 `cordis.patch.yml` 由**patch 文档（patch document）** module（`shared/src/host/patch/patch-document.ts`）用 YAML AST 读块与元数据，并在上面提供模块行同步与 config-sync 合并；两种写法的字节与错误出口保持（ADR-0164）。
- 左栏档位的块停用 / 启用并回 patch 文档：`sidebar-edition.ts` 只经 `readPatchDocument` 的 `blockById` / `blockDisabled` / `withBlockDisabled` 读写 `ui-sidebar` 块，保留现有 disabled 语义（含注释 / CRLF 容忍与 `!!js` 守卫行不改写）（ADR-0168）。
- 卡片不直接写，写入走 prefs / actions / agent 工具。
- 市场各显示面的行状态只由 **市场显示（market display）** 一个 module 算：行来源只交领域事实（市场行先由市场行投影组装，见下），checking / terminal / pending / pinned / removed 在同一次推导里合并，最终显示行（self / catalog / installed / plugin）也只在 `deriveMarketDisplay` 里拼装一次；徽标、详情、看板与 `useMarketViewState` 都读它给出的 `MarketDisplayState`，不在界面里再覆盖。
- **市场来源解析（market sources）** 的纯选择 helper（`shared/src/lib/market-index.ts`）提供 `currentMarketSourceOf` 与 `marketSourceOf(payload, askedId?)` 的「显式 id 否则当前来源」，浏览器与宿主共用；`shared/src/host/supply/market/market-sources.ts` 持有 `sources.json` 解析、来源 store 与发布目的地选择并重导出这两个 helper；发布预览、工具、审批与 module-tools 索引计划共用它。
- **索引源地址（market source address）** module（`shared/src/lib/market-source-address.ts`）拥有索引源地址的全部规则：合法形态（`http://` / `https://` / `ssh://` / `git+ssh://` / scp `user@host:path`；拒 `git://`、拒 `?` 与 `#`）、凭据判定（`urlCarriesCredential`：http(s) 带 user / password 算、`user:pass@` 一律算、ssh / scp 的 `git@` 不算）、kind 归类与默认 label、同源比较（git 形态按 `gitAddressOf` 的 host + 非默认端口 + path 比，其余按归一 URL 比）与拒绝文案（`GIT_URL_PROBLEM`、`httpUrlProblem`）；`discover-view.ts` 的添加来源对话框、`market-index-parse.ts`（重导出 `gitUrlOk` / `httpUrlProblem`）与 `market-index-fetch.ts`、`build-approval.ts` 的凭据判定、`git-address.ts` 的 `gitTransportCandidates(url, preferred)` 都消费它（ADR-0323）。
- **发现页 git peer 同源判定**：`market-discover.ts` 的 `gitPeer` 删掉本地 `normalizedRepo`，改问 `sameSourceUrl(source.url, git.url)`（经 `host-internal/supply` 转出）；`sourceKeyOf` 先剥 `git+` 再判 `isGitForm`，补上 `git+https://` ↔ `https://` 与 scp / ssh / git+ssh ↔ https 同一张矩阵；`adapter-supply/src/plugin-source.ts` 的 `gitSiteNameOf` 从 `gitAddressOf` 的 path 末段起名，不再字符切片（ADR-0335）。
- **发现条目筛选（market entry filter）** module（`shared/src/lib/market-entry-filter.ts`）拥有发现条目的命中规则：命中文本（name、双语 title / description、author、labels、keywords）、query 归一（trim + toLowerCase，空串不过滤）、分类严格相等（`null` 不筛）、标签多选 `every`；宿主 `filterMarketIndex`（`DiscoverFilter` 折成 `{ query, category, labels }` 单值）与浏览器 `discover-view.ts` 的 `filterEntries` 薄委托共用它，`DiscoverEntry` 契约透出 `metadata.keywords`（ADR-0324）。
- **桥问题排序（bridge issue order）** module（`shared/src/lib/bridge/bridge-issue-order.ts`）拥有桥问题的唯一全序（`daemon-stale` → `daemon` → `extension-incompatible` → `extension` → `profile` → `profile-stale` → `unknown`）、`bridgeIssuesInOrder(issues)` 与 `primaryBridgeIssueOf(issues)`；`adapter-probe` 的 `readBridgeReport` 排序、`shared` 的 `bridgeFixOf` 命令选择与 `gate-view.ts` 的桥详情 / 修复卡主诉都读它（ADR-0328）。
- **安装 spec 来源归类（install spec source）** module（`shared/src/lib/install-spec-source.ts`）拥有安装 spec 的唯一归类：`installSpecSourceOf(spec)` 一次给出 `kind`（`local` / `packed` / `git` / `registry` / `other`）、`localPath`、`direct`、`registry`、`updatable`，`localSpecPathOf(spec)` 只给本地目录路径；`installed-module.ts` 的四个来源谓词、`data/spec.ts` 的 `localDirOf`（绝对目录读法）、`package-route` / `package-content` / `pluginInstallPlan` / `bundle-preflight` / `market-route` 的本地分支与 `market-detail-facts` 的安装源都读它；`git-address.ts` 的 scp 认法加协议词闸（ADR-0329）。
- **市场来源配置读取（market-sources-config）** module（`shared/api/host/market/market-sources-config.ts`）拥有 `sources.json` 的路径、文件读取、解析与 problems / readable；来源 store 与发布预览消费同一份结论，损坏时的静默空 / warn 与 unreadable 语义各自保留（ADR-0227）。
- **市场来源缓存（market source cache）** module（`shared/api/host/market/market-source-cache.ts`）拥有缓存目录路径、git show 命令、git 失败分类、陈旧锁清理与切换来源时的缓存处理；索引读取、来源初始化与发现只交来源事实（ADR-0169）。
- **当前模块来源**在发现页由**发现页会话（discover session）** module（`app/layouts/market/discover/discover-session.ts`）统一：显示与来源动作共用 knownSources 优先的唯一来源，乐观选中，写入失败回到切换前来源并重读，仅来源实际变化才清空查询 / 分类 / 标签 / 排序 / 详情（ADR-0188）。
- **市场检查状态（market check state）** module（`app/layouts/market/market-check/`）拥有 checking / settled / busy / progress 与 journal 读取；界面不设客户端超时计时器，真实超时只来自宿主探针或写通道（ADR-0128 §4）。
- **模块版本读票本（read tickets）** module（`app/layouts/market/market/module-versions-tickets.ts`）拥有模块版本 / 插件 / 工作台检查的先后裁决：`seq` / `checkSeq` / `newestForceSeq` / `newestDataSeq` / `epoch` / `checkAllSeq` / `workbenchCheckSeq` 七个计数器与两张检查座位、`allChecking` 都由 `createReadTickets()` 持有，`module-versions-store.ts` 只做读取、合并与发布（ADR-0302）。
- **市场行投影（market row projection）** module（`app/layouts/market/market-rows/market-row-projection.ts`）拥有从来源事实到 `MarketRow` 的字段推导：`marketRows`（模块清单来源）与 `installedRows`（已安装来源）只交各自的事实，投影内的两个来源分支共用决策字段映射；已发布行按来源过滤——模块清单来源在 `capability.released === true` 且存在 `entry` 时返回 `undefined`，已安装来源在 `capability.released === true` 时一律返回 `undefined`；`dependencyIds` 两边统一按 `command !== undefined || release === true` 收集，`requirementsText` 统一用 shared 的短格式 helper（ADR-0145）。两源共有的行规则（漂移四件套、`moduleUpdate` 原料、`canUpdate` 公式）归 `market-row-rules.ts` 的 `rowRulesOf(facts)`（ADR-0301，部分修订 ADR-0145）；其余行结论（`state` / `stateKey` / `level` / `note` / `hint` / `rowHint` / `problem`、`onMachine` 与装 / 卸 / 更按钮资格）归 **市场行裁决（market row verdict）** module（`app/layouts/market/market-rows/market-row-verdict.ts`）的 `rowVerdictOf(facts)`：两个投影只拼与来源无关的事实与行级字段，裁决内只有一条能力优先链，`onMachine` 由事实直接给出（不再从状态集反推）。
- 市场行变换（`checkingRow` / `restartRequiredRow` / `removedRow` / `unconfirmedRow`）的种子由 `market-row-finalize.ts` 的私有 WeakMap 拥有并沿变换链传递，不从不完整的行字段反向推导；缺失种子的克隆行 / 外来行明确抛错（ADR-0203）。

### 5.9 失败与降级

```text
模块清单缺失 / apiVersion 不认
      └── 不挂载，卡片不出现（no-manifest / withdrawn）

host.inject 缺硬依赖
      └── 单元跳过，其它单元照常

已装模块 core peer 不满足
      └── 照常挂载，市场行标「要求工作台 X，当前 Y」；加载日志一条 warn

源上新版 core peer 不满足
      └── 更新前拒，不卸载、不替换

host.optional 缺
      └── 单元挂载，相关能力降级

mount() 抛错 / 工具注册到一半失败
      └── 撤回已注册路由 / 工具，记入 failures

写工具没认领审批
      └── 运行时拒绝（fail closed）

适配器缺失 / 不可用
      └── 对应能力返回 unavailable；不拖垮整个工作台
```

写工具的**参数判定与审批口径写在同一处**（`writeTool({ approval, parse, run })`）：`parse` 失败即拒绝、
不弹卡；`run` 只拿解析后的值。旧声明形式的写工具运行时仍能装上、仍能跑，但
`@dsh-workbench/module-tools@1.7.0` 起模块判据判红——旧模块发不了新版本，按 `writeTool` 重写后才能发。
门禁凭据只作提示；本机设 `DSH_WB_GATE_CREDENTIAL=0` 会把「先跑一次自动检查」这一步退回成询问
（卡上说明原因，发布时会再跑门禁），它不影响最终门禁，也不是给模块用的开关。

### 5.10 依赖与运行时：四段闭环

一条依赖要有检测，四段都得在：**声明 → 判定 → 可见 → 可修**。少一段就是断线。

#### 关系

三方靠**命令名**对齐，不靠版本号：模块说要哪几条命令，插件提供命令，运行时报告「现在有哪些」。

```text
适配器集合（AdapterSet）
  └─ runtime：拥有运行时，报三样东西
       commands()   哪个命令        health()   版本 / 就绪        profile()   名字 / 词
            │
            │ 只装一份，版本钉死
            ▼
      运行时  toolchain/node_modules/@jackwener/opencli
            │
            ├── 软链 ① ──► plugins-npm/   插件 A · 插件 B · 通道插件（各自写 peer 范围）
            │
            │  随包副本写入固定目录（只替换文件、路径不变）
            ├── extension/  ◄── adapter-runtime/vendor/browser-extension
            │
             ├── 用户 adapter 模型
             │      home/.opencli/clis/<site>（链回 plugins-npm / plugins-git / 本地根目录）
            │                  │ opencli list --catalog -f json → { site, name, ... }
            │                  ▼
            │      命令面：站点真有的那几条命令名
            │                  ▲
            │                  │ 模块要的命令名
            └── 软链 ② ──► libs/  ── lib X（runs: [运行时]）
                               ▲
                               │ 模块声明
  模块 unit.json ──────────────┘
    needs
     extension { runtime, name, commands, version }   哪个运行时的哪个插件、要哪几条命令
     lib       { name, version, runs }                共用依赖；runs 说它会起哪个运行时
     bin       { name }                               机器上的可执行文件
     env       { name }                               环境变量
```

`peer 范围` 今天写的是 `>=2.2.0 <3.0.0`（通道插件）：通道声明「我只适配这一段运行时」。它是三方里唯一由通道主动写的版本约束。
壳这边认哪一段写在 `OPENCLI_SUPPORTED_RANGE`（`>=2.2.0 <3.0.0`）；装哪一份写在 `OPENCLI_PIN`（2.2.0）——**装的支持范围与装哪一份是两件事**：盘上已经是范围内别的版本就照用，出了范围才按未就绪重装。扩展包里的旧 peer 声明不再参与整机握手；扩展能不能用由命令探测给出事实。
换大版本时这条约束就会跳出来：插件没跟着改范围，模块立刻显示「版本不一致」。

#### 判定

```text
模块清单 needs
      │
      ▼
工作台探针  probe.probeUnits({ units, runtimeCommands, runtimes })
  ├─ needs[].runtime 决定问哪个运行时
  ├─ 命令面：读 clis/ 站点并跑 <运行时> list --catalog -f json
  ├─ needs[].commands × 实际命令面                   → 缺命令 = outdated
  ├─ needs[].version × 已装版本                      → 低于下限 = unsatisfied
  └─ needs[].kind = bin / env                       → command -v / 环境 = missing
      │
      ▼
NeedState / UnitCapability
      │
      ▼
市场那一行 · 模块详情 · 运行环境那一行
```

`runtimeCommands` 已经喂进探针：探针不自己去读运行时的文件（见「现状」那一节）。扩展是否可用由
命令面给出事实；通道自身声明的范围与版本仍由握手校验，判定权在探针与握手，模块与界面都不自己算。

**依赖判定（dependency probe）** module（`adapter-probe/src/probe/dependency-probe.ts`）由每次
`createProbePort()` 独立创建，拥有 TTL 缓存、在飞去重与缓存写回顺序；freshness 比较声明内容、
运行时命令、平台与影响判定的环境输入。普通调用共享在飞结果，较旧 `force` 不覆盖较新请求已写入的
缓存；`ProbePort` 调用形状、30 秒 TTL 与 `unchecked` 不缓存不变（ADR-0180）。

依赖判定只读显式上下文 `ProbeContext = { env, platform }`：`probe-units` / `probe-verdict` / `probe-libs` / `dependency-probe` / `plugin-source` 的来源解析、registry 查找与安装命令构造都消费同一份上下文；`process.env` / `currentHostOs()` 只在入口缺省值读取一次，判定分支不再读进程状态（ADR-0238）。

版本要求是否满足只由 shared 的 **版本要求策略（version range policy）** module（`shared/src/host/runtime/version/version-range.ts`）判：`checkVersionRange` 是固定 `release` policy 的包装，dsh 兼容（`dshCompatibilityOf` / `dshUnsatisfiedOf`）走 `runtime` policy，两者都经 `satisfiesVersionRequirement`；预发布策略不再由调用方猜，dsh 兼容 / 已装检查与发布 / 自更新门同口径（ADR-0250）。

运行时版本本身不是模块的判断依据：模块只说「我要哪个运行时的哪几条命令」，版本由适配器报，名字由
适配器的 profile 给。

#### 现状

现状那一列的意思：**有** = 四段都在；**一半** = 判得出来，但没接进状态、或没有修复入口；**待补** = 声明在，还没有判定。

| 依赖 | 声明在哪 | 谁判 | 判成 | 怎么修 | 现状 |
|---|---|---|---|---|---|
| lib 版本 | `needs[].version`（`lib`） | 探针 `checkVersionRange` | `unsatisfied` → 缺依赖 | 安装 / 更新依赖 | 有 |
| 插件命令 | `needs[].commands`（`extension`） | 读 `clis/<site>` 与 `<运行时> list --catalog -f json` | 缺命令 → `outdated` | 更新插件 | 有 |
| 插件版本下限 | `needs[].version`（`extension`） | 与 lib 同一套比较 | 低于下限 → `unsatisfied` | 更新插件 | 有 |
| 通道与运行时 | 通道清单的 `opencli` 范围 | 握手 | 不满足 → 握手提示 | 重装 / 换兼容通道 | 有 |
| 运行时与应用 | 适配器钉的版本 + `runtime.health()` | 握手 | 不一致 → 运行时那一行 | 重启 / 重装 | 一半 |
| 命令 / 环境变量 | `needs[].kind = bin / env` | `command -v` / 环境 | `missing` | 给一条可复制的命令 | 有 |

判成之后要能变成用户看得懂的话 —— 这是「可见」那一段：

| 状态 | 用户看到 |
|---|---|
| `missing` | 缺依赖 / 未安装 |
| `unsatisfied` | 缺依赖（版本不对） |
| `outdated` | 有新版本 + 更新 / 更新依赖 |
| `unsupported` | 需要更新工作台 |
| `unchecked` | 状态未知 |

依赖的名字只出现在模块详情里；市场那一行只说「有没有新版本、能不能更新」，不列内部包名。

更新失败不摘行：profile 名册读的是 `dsh.profile.bundles`，所以更新跑完要核对那一行还在不在，被摘掉就按
`setEnabled` 放回去。否则「装着但关着」的模块会从市场里凭空消失——界面里既没有行，也没有失败入口。
store 与当前 pnpm 对不上（`ERR_PNPM_UNEXPECTED_STORE` 等）导致的失败，补救命令要先把 `node_modules` 清掉再装，
不能让用户照着一条注定再失败的命令重试。

#### 换运行时是一等事件

版本一换，下面这件必须跟着做，否则会静默失效：

```text
换代时   重写 plugins-npm / libs 的运行时软链；插件站点链接指向包目录或本地根目录，不随版本变
         └── 软链由自举重指；旧 ~/.opencli/plugins 布局在升级时一次性接成 clis/<site>，随后清理旧目录
```

软链是这套设计的支点：所有插件共用一份运行时，只装一份。代价是**包管理器的 peer 检查只在安装那一刻有效**——
装完之后版本被软链带过去，之后换代不再有人校验。所以换代时必须由工作台重校验，这不是包管理器的责任。

**不做换代前后的快照比对**。想做的是「这次更新才失效的」这种归因，但它只影响解释，不影响动作：
更新完之后市场本来就按每个模块当下的状态给下一步（更新插件 / 等插件更新），多一句归因不改变用户点什么。
换来的是要存历史快照、要比对、要处理版本回退，代价与收益不成比例。要解释「昨天还好好的」，看更新日志。

#### 边界

- **命令还在、语义变了**（参数改名、返回形状变了）静态判不了，只能靠调用失败的错误码归纳。不承诺提前发现所有故障。
- **共享依赖不进入这张表**（`execa`、`dayjs` 这类）：它们由包管理器负责，出问题属于工作台自身的构建问题，不进用户视野。
- **模块不感知运行时版本**：它只声明要哪个运行时的哪几条命令。这条是端口的边界，也是文案的边界（`C75` / `S76`）。
- **每个状态都要给出下一步，且只给真能做的**：不匹配时，用户能做的是更新插件、等插件更新、
  或先卸载这个模块（这几条都在界面上）。运行时不作为可管理的对象出现，所以不摆「修复运行时」这类按钮 ——
  宁可说清「等插件更新」，也不给一颗点了没用的钮。文案里不写做不到的动作。

## 6. 数据与写

### 6.1 读

```text
卡片 / 面板
  → GET /workbench/api/<unit>/…
  → 单元 routes
  → deps.data.read(...)
  → adapter-runtime data
```

读只走 `GET` 投影；写见 §6.3。

```text
卡片 ──GET /workbench/api/<unit>──► 单元 route ──data.read──► DataReader
                                                       ├─ http
                                                       ├─ browser
                                                       └─ command
```

### 6.2 推

事实变化经 `/workbench/events` SSE 推给浏览器；卡片用 `useApiResource` / `refreshToken` 拉新。

```text
宿主事实变化 ──► /workbench/events (SSE) ──► 浏览器 hook ──► 卡片刷新
```

### 6.3 写

```text
POST /workbench/api/prefs
POST /workbench/api/actions
POST /workbench/api/provision
```

写入只走宿主写通道或 agent 工具；界面不直接写平台。
用户直接发起的单步业务动作走 `actions`（点击即确认，不审批，记一次 run），且必须与一把 agent 工具
共用同一实现；其余业务写入走 agent 工具与审批。会写的工具必须有审批策略；没认领 = fail closed
（ADR-0090）。

- 市场写入的 target / kind / landing 由写入口携带的**市场写入意图（market write intent）**声明一次；
  dispatch 或 agent 工具把同一份意图交给市场模型，journal 与 landing 只消费它，不再从方法名与参数位置反推。
- 市场写动作的描述表分两层：shared `provision.ts` 的规格表拥有请求目标字段、动作 meta 与 journal target 规则；core `market-write/actions.ts` 的绑定表拥有 writer 方法、journal 形态与 dispatch。dispatch、写入意图、journal 代理与 agent 工具都从这两张表派生（ADR-0149）。
- **市场目标身份（market target）** module（`app/layouts/market/market-state/market-target.ts`）拥有动作目标 id 与界面行 id 互转、`origin` 指向的原发起行解析；市场显示、动作接管与失败列表都只用这一份，不再各自保留转换规则。
- **市场写失败座（market write seat）** module（`app/layouts/market/market-write-seat.ts`）拥有失败 `WriteOutcome` 翻成失败座：`failedSeatOf` 先判 `origin === 'transport'`，再套 `panels.market.failed` 文案并带上 `detail` / `failure` / `pendingBuilds`；`reasonSeatOf` / `networkSeatOf` / `failedMessageOf` 管嵌套原因与网络失败文案；`addTaskFailureOf` 与 `marketFailureOf` 两份座位 adapter（`failure → installFailure`，id / action / retry 由调用方补）；`secondaryWriteOf` 收拢向导三笔收尾写（retryDeps / cancelInstall / removeIt）的置旗 → 清 actionFailure → publish → 写 → 复位旗 + publish 骨架（ADR-0308）。

```text
agent 工具 / 卡片动作
        │
        ▼
POST /workbench/api/prefs|actions|provision
        │
        ▼
宿主写通道 ──► 单元 handle ──► WorkspaceStore / 外部副作用
        │
        └── 写工具：审批策略（没有认领 → 拒）
```

## 7. 界面与 kit

- 布局：左栏 `app/layouts/sidebar`，右侧面板列 `app/layouts/rightbar`，市场 `app/layouts/market`，启动体检 `app/layouts/env-gate`。
- 槽位与 board 在 `kernel/client`。
- 卡片从 `@dsh-workbench/core/client` 的 kit 取组件、hooks 与 lib；kit 没有的标准控件（如 `Button` / `Modal` / `Switch` / `StateDot`）从 `@deepseek-ai/dsh-client-ui-primitives` 取，并在 `dsh.client.external` 声明。
- 令牌用 `--dsw-*`；颜色、圆角、字号、间距不写字面值。
- 组件样式跟随组件，`.module.css`；不手写全局样式。
- 三态用 kit：加载 / 空 / 错误；`idle` 是独立态。

### 7.1 界面装配

```text
app/client.tsx
  ├── app/layouts/sidebar ──► 左栏
  ├── app/layouts/rightbar ──► 面板列
  │      └── 卡片槽 ──► registerUnit().card
  ├── app/layouts/market ──► 市场页
  └── app/layouts/env-gate ──► 启动体检

卡片 ──► @dsh-workbench/core/client kit
            ├── components
            ├── hooks
            └── lib
```

- 左栏工作区菜单由 **工作区菜单（workspace menu）** module 拥有（`app/layouts/sidebar/workspace-menu/`）：
  菜单仍由官方 `contextMenus.open` 打开与渲染，module 另用 `contextMenus.resolve` 读同一 target 的动作视图，
  按动作 id、标签与主菜单序号识别删除项，并拥有 document 捕获点击拦截；点击删除后关闭官方菜单并升起删除请求，
  界面只订阅并显示工作台自己的确认对话框，其余动作仍由官方菜单调用原回调。菜单开关与指针是否在 picker 内的时间序也由这个 module 判定：
  菜单由开转关且最近一次按下不在 picker 内时，控制器给出一次 picker 关闭信号；picker 只消费信号，不再自己监听 document。
- **会话搜索（session search）** module（`app/layouts/sidebar/search/session-search-session.ts`）拥有搜索防抖、重试退避、自动翻页、在飞去重与取消；`useSessionSearch` 只按上下文与范围订阅，并在现有钩子时机调用（ADR-0166）。
- **左栏档位启停（sidebar edition boot）** module（`app/layouts/sidebar/sidebar-edition-boot.ts`）拥有槽位认领、官方 / 自有等待、失败回退、重试计数与重载预算；`client.tsx` 只启动一次尝试（ADR-0174）。
- **面板列运行（panel column runtime）** module（`app/layouts/rightbar/runtime/panel-column-runtime.ts`）按实例拥有列选择、dsh 借道 / 回收、轨道呈现、长任务详情、宽度播种与启动清理；`client.tsx` 只交依赖，临时详情不跨实例，持久化的展开状态与当前列仍恢复（ADR-0179）。
- **右栏控制器（rightbar controller）** module（`app/layouts/rightbar/rightbar-controller.ts`）拥有面板列的注入面（挂载动作、`units` / `manifestReads` 与两只 selector hook）与 wiring 推导（清单读失败 / 状态、标题键、面板刷新与重读、看板工作区）；`panel-column-runtime.ts` 的 slot `inject` 只交 `{ rightbar: controller }`，`Rightbar.tsx` 从 controller 取接线与动作，面板槽位固定 props 仍在组件上。
- **Workspace 添加与打开（workspace intake）** module（`app/layouts/sidebar/workspace-state/workspace-intake.ts`）拥有目录选择、创建、忙碌 / 失败、重复触发与晚到结果，以及已有 / 新 Workspace 的会话打开时序；React 只订阅快照。长任务按路径打开 Workspace 的唯一规则收在 `workspace-state/long-task-workspace.ts`，不再共享 `session-pick` 转发文件。
 - **审批画面（approval screens）** module（`app/layouts/approval-screens.ts`）以一张表拥有每种审批画面的匹配、行、提示与加载声明（ADR-0172）。
- **审批加载（approval load）** module（`app/layouts/approval-load.ts`）拥有需加载审批画面的加载输入、reload key、失败兜底、过期结果取消与按 key 的 React 适配（key 变化当次渲染清空已加载值）；审批画面表只声明哪些画面要加载，`approval-detail` 只渲染结果（ADR-0185、ADR-0196）。
 - **审批座位（approval seat）** module（`app/layouts/approval-seat.tsx`）拥有画面到座位（publish / market / plan / rows）的映射与加载结果消费；`approval-detail.tsx` 只做入口接线；`shellApprovalPlan` 与 `ApprovalPlanView` 归 `approval-screens.ts`，行构造器归 `approval-rows.ts`（ADR-0249）。
 - **发布预览字段（publish preview fields）** module（`shared/hooks/data/publish-preview-fields.ts`）拥有发布预览请求的字段声明、query 编码与加载 key；`readPublishPreview` 吃一份输入对象，`approval-load` / `approval-screens` 只读这份声明（ADR-0243）。
 - **浏览器座位装配（browser seam slots）** module（`app/units/slots.ts` + `app/units/seat-table.ts`）拥有 `CLIENT_SEATS` 座位表（槽名 / 顺序 / priority）与唯一装配入口 `assembleClientSlots`；座位一律经 `mountSeat` 登记并包进以槽名为标签的错误边界，清理与失败上报同在一处（ADR-0244）；面板列经 `mountColumn` 走同一层 `seatSlotsOf` 槽位 adapter，`as never` 只在 `seat-table.ts` 这一层（ADR-0386）。
- **启动体检视图（gate view）** module（`app/layouts/env-gate/gate-view.ts`）拥有启动体检的动作、提示、步骤、修复卡顺序与重试目标投影；修复卡顺序为唯一准绳，`boot-gate` / `gate-dom` 只接线（ADR-0167）。
- 市场显示（market display）module 给出唯一结果，界面组件只渲染它。
- **市场落地判定（market landed）** module（`modules/panels/model/market-transaction/market-verify.ts`）拥有 shared / dependency 目标「装着」的判定 `sharedTargetLandedOf`：`capabilities === null`、同名 need 非 ok、插件 broken 或 installed 追不上 latest 都算未落地；landing 与 `market-snapshot-source` 的 verify 共用它（ADR-0251，修正 ADR-0152 在能力不可得边角的结果）。
- **市场服务域工厂（market service domains）** module（`modules/panels/model/market-transaction/market-service-*.ts`）把市场写入口按域拆成三个内部 factory：`market-service-core.ts` 建共享核心（entry 目录、install runner、`needsRun`、`envDropper`、`supplyAfter`、`requireBundles` 与依赖声明），`market-service-bundles.ts` 拥有 `installBundle` / `replaceBundle` / `removeBundle` / `cancelInstall` / `updateBundle`，`market-service-domains.ts` 拥有 units（`list` / `install` / `update` / `uninstall` / `updateDependency`）、workbench（`updateWorkbench` / `migrateWorkbench` / `dismissFollowUp`）与 plugins（`updatePlugin` / `uninstallPlugin` 与 `sweep`）三组域工厂；每域只声明自己用到的窄依赖，`uninstall` 与 `updateBundle` 的跨域调用经注入回调，`market-routes/market.ts` 的 `createMarketService` 只做装配，`MarketService` 契约与既有测试 seam 不变（ADR-0316、ADR-0458）。
- **市场写入结果类别（bundle application）** module（`shared/src/contract/protocol/bundle-install.ts`）拥有 `isShippedApplication` / `isEffectiveApplication` / `isFailedApplication` 三个谓词；`overridden` 属于已写入但不生效、不算失败，宿主文案按「被覆盖、本次未生效」说（ADR-0254）。
- **最新活动条目（newest activity entry）** module（`app/layouts/market/market-rows/market-latest-activity.ts`）拥有「一组活动条目按某键分组挑最新」的 tie-break：`newestActivityOf(entries, keyOf)` 取 `startedAt` 大者、同刻取 `requestId` 大者；市场显示（`market-display.ts`）与失败列表（`failure/market-failure-latest.ts` 的 `failureEntriesOf`）共用它（ADR-0318）。
- **市场失败与问题卡座位（market-failure-seat）** module（`app/layouts/market/failure/market-failure-seat.ts`）拥有 failure 压过 problem、self / snapshot 卡合成与抑制、场景级 list / plugins / capability 问题卡、重试目标优先级与 `BuildApproval` 的 `action` / `approvedBuilds`；各显示面只渲染座位（ADR-0204）。
- **长任务停止（long-task-stop）** module（`shared/src/host/unit/long-task-stop.ts`）拥有停止判定与回执结果形状；面板停止钮走的动作路由 payload 带行上的 `workspace`，与 agent 工具共用同一份判定（ADR-0199）。
- **长任务等待动作（long-task-actions）** module（`shared/src/host/unit/long-task-actions.ts`）拥有回执 / 复查 / 确认 / 已查看的等待判定与结果形状；面板动作路由与 agent 工具只做各自的 envelope / 文案适配（ADR-0217）。
- 市场行的字段推导由**市场行投影（market row projection）** module 拥有（ADR-0145），两源共有的状态 / 字段结论归 **市场行裁决（market row verdict）** module 的 `rowVerdictOf(facts)`；模块清单来源与已安装来源只交事实，最终显示行的合并 / 排序仍归市场显示（market display）module。
- 市场校验（`market-snapshot-source` 的 `verify`）只报告目标是否装着；可用性仍由市场显示（market display）module 的能力推导给出，校验结果不再携带一个没人读的 `usable`。
- **市场快照客户端 store（market snapshot client store）** module（`app/layouts/market/hooks/market-snapshot-store.ts`）拥有读取、重试、排队与超时；epoch / revision 守护与首次 `serverNow` 会话起点由 **快照守护（market-snapshot-guard）** module（`app/layouts/market/hooks/market-snapshot-guard.ts`）拥有，store 注入使用；`useMarketSnapshot` 只订阅 store 并在刷新标记变化时请求刷新，不再在 React effect 里实现状态机（ADR-0224）。
 - **市场行动描述表（market action spec）** module（`app/layouts/market/market-state/market-action-spec.ts`）拥有每个 `MarketRowAction` 的 verb、完整交互形态（确认方式 `none` / `page` / `risk` 与风险确认文案键、按钮形态 / 复制给 agent、高危与高亮标记）、移除 / 读回、假定生效、稳态 pending、标签 / 进度 / toast 与 journal 接管身份；`CONFIRM_ACTIONS` 已删除，列表与详情都按 `actionSpecOf` 渲染；活动 kind → toast key 也在表内，`toastTextOf` 只按传入的 key 取词；各消费者只查表（ADR-0156、ADR-0202、ADR-0242）。
- **能力 store（capability store）** module（`shared/hooks/runtime/capability-store.ts`）拥有能力表、探针、去重、重试、epoch、静默与复探调度，对外只暴露意图操作；hook 只订阅并在现有时机调用意图（ADR-0159）。
- **能力读票本（capability read book）** module（`shared/hooks/runtime/capability-read-book.ts`）拥有 `epoch`、`readSeq`、`newestForceSeq`、`lastForceDone` 与在飞共享 `shared`：开票、落地裁决（epoch 变 / 非强制且早于最新强票 / 非强制且不晚于强读水印 → 作废）、强读落地把水印推到当下总序号、同 force 同 epoch 共享一趟与 `reset()` 的归零；能力 store 只留探针、重试、重试表、结论保留与落定副作用（ADR-0307）。
- **单元设置状态机（unit setup machine）** module（`shared/hooks/unit/unit-setup-machine.ts`）拥有相位、读取 ticket、步骤提交 / 后退与整份保存；`useUnitSetup` 只按组件实例创建并订阅，行为与时机不变（ADR-0162）。
- 事实驱动的浏览器侧 store 共用 `shared/hooks/data/fact-store.ts` 的订阅生命周期；市场快照 store 与最近分组成员的 store 只在读取、重试与状态投影上各自不同。
- **当前上下文（current context）** module（`app/layouts/current-context.ts`）统一解析当前会话、所属工作区与工作台目录根：当前会话（子代理与旁会话按父会话归属）属于某工作区时以它为准；没有当前会话时取最近活动的工作区（按会话更新时间，空工作区按创建时间）。面板在前台只取消行高亮，不改变这份结果。左栏、看板、审批与工坊都读它，不再另存上次的工作区；最近活动的工作区选择由**工作区活动（workspace activity）** module（`modules/sessions/model/workspace-activity.ts`）的 `recentlyActiveWorkspaceOf` 拥有。快照读法 `currentContextViewOf` / `useCurrentContext` 统一给出 `{ sessionId, workspace, root, noProject, pending }`：左栏（含底部调试格）、右栏接线与 `createSuiteWorld` 读同一份，上下文不再挂在右栏的 `use-panels` 上。
- **工作区活动（workspace activity）** module 还拥有切换器排序时间 `workspaceSortRecencyOf`（排除归档 / 子代理 / 空白，无可用会话用工作区 `updatedAt`）；它与**最近活动的工作区**是两个命名规则，共用时间解析。
- **会话分组（session group）** module（`modules/sessions/model/session-groups.ts`）拥有未分组身份、显示标签键、成员判定、当前会话所属分组与未分组可见性；浏览器侧的显示用 workspace 形态与未分组会话目录根在 `modules/sessions/model/session-group-paths.ts`（使用 shared 浏览器入口的纯路径规则，不把宿主入口带进浏览器图）；`Sidebar`、`ProjectSwitcher`、`SessionList`、`RecentGroup`、`suite-world` 与 `current-context` 消费同一份结果，不再各自合成假的 `WorkspaceView`。
 - **最近分组成员（recent seats）** 由宿主 `modules/sessions/model/recent-seat-host.ts` 一个 module 拥有（准入 / 活动折叠 / 顺序 / 快照 / 事件订阅）；`recent-seats.ts` 只留浏览器共用的纯比较规则，sessions barrel 只导出 `sameSeatOrder` / `sameSeatRows`。快照的 `order` 是宿主接纳的有序成员，`rows` 给每行最小归属元数据（工作区标签或未分组）；客户端在加载后只按 `order` + `rows` 投影，不再自己判准入或分类，加载前用本地候选兜底；本地缺少会话摘要的行仍跳过（ADR-0141、ADR-0232）。
- **任务光效几何（glow geometry）** module（`app/layouts/market/market/market-task-glow-geometry.ts`）拥有 `GLOW` 设计常量、尾珠排布与不透明度拟合、圆角周长与圆弧 keyframes 与 8 段距离重映射；DOM 控制器（`market-task-glow.ts` 的 `createBorderGlowController`）只做 ResizeObserver / Animation / 淡出接线，`MarketTaskPill` 调用不变（ADR-0319）。
- **市场场景装配（market scene）** module（`app/layouts/market/market/market-scene.ts`）统一市场读入与行装配，市场页、看板与徽标各取所需视图，不再各起一遍；显示结果仍由市场显示（market display）module 给出。
- **加模块流程（add-module flow）** module（`app/layouts/market/add/add-module-flow.ts`）拥有加模块的结果 / 失败 / 非模块判定、待构建并集与结果动作矩阵；输入只剩任务相位（`taskPhase`）、outcome、失败文案与待构建并集，向导与任务视图共用同一视图与结果按钮组件（ADR-0171、ADR-0300）。
- **加模块会话（add-module session）** module（`app/layouts/market/add/add-module-session.ts`）拥有向导生命周期、预检（超时与网络失败归为检查失败）、认领指针 `requestId`、动作进行中标志与动作本身（安装 / 取消 / 重试依赖 / 移除）、动作失败写回台账、预检读取、registry 偏好与注入回调；安装期事实（相位、outcome、failure、actionFailure 与 builds）都归加任务台账，会话快照只挂 `task: MarketAddTask | null`，`useAddModule` 只经 `useSyncExternalStore` 订阅会话快照（ADR-0187、ADR-0300）。
- **发现页会话（discover session）** module（`app/layouts/market/discover/discover-session.ts`）拥有当前模块来源、读取竞态、来源写入后的失效 / 重读 / 刷新、乐观选中与失败回滚、筛选投影；显示与来源动作共用同一当前来源，`useDiscover` 只订阅快照（ADR-0188）。
- 来源事实的标签 key 与行投影由 `discover-view.ts` 的 `sourceFactRowsOf` / `SOURCE_FACT_LABEL_KEYS` 给出；行渲染、值形态与行样式归 **事实行（fact-rows）** module（`app/layouts/market/fact-rows.tsx`），发现页、详情与确认弹窗只交数据与 `omit` 规则（ADR-0209、ADR-0223）。
- **发现页版本 offer（version offer）** module（`app/layouts/market/discover/discover-view.ts`）拥有「这一版能不能装、为什么不能、按钮去哪」的唯一判定：`offerOf(entry, version, latest)` 一次给出 flags / current / offered / blocked（`'incompatible'` 或 null）与 action（installed / update / blocked / install），`latestOfferOf(entry)` 给出最新一版与它的 offer；版本行、卡片按钮与详情的不兼容提示都消费它（ADR-0314）。
- **浏览器 store 骨架（store-kit）** module（`kernel/client/store-kit.ts`）拥有监听器集合、`createStore`、定时器槽、快照比较与 intent 绑定；22 个浏览器 store 共用它（宿主侧 4 个 store 不在范围）；落在 kernel/client 以满足层序与 lint 约束（ADR-0195）。
- **Workspace 选择器（workspace picker）** module（`app/layouts/sidebar/workspace-state/workspace-picker.ts`）拥有选择器状态 reducer 与场景（分区、排序、打开时冻结顺序、reveal、搜索匹配、trigger 与未分组行）；React hook 只做接线，显示名 helper 仍留在 `workspace-name.ts`（ADR-0192）。

## 8. 模块工具与 skills

### 8.1 module-tools

```text
dsh-wb-module build     构建宿主面 / 浏览器面
dsh-wb-module check     十七条判据
dsh-wb-module lint      lint
dsh-wb-module init      从模板建模块
```

只有一个模板：`template-diy`（`--template diy`，也是默认）；模块默认 `private: true`。

- 判据的 only / flags 走 **判据调用上下文（check invocation context）** module（`src/support/check-context.mjs`）；runner 构造上下文传给每个判据的 `run({ scope, context })`，`scope` 只由 runner 参数传入、不在 context 里重复保存；判据不读 `DSH_WB_ONLY` / `DSH_WB_ONLY_ARGS`。
- 文案校验规则由 shared 的 **文案校验（i18n validation）** module（`i18n/validate.ts`）拥有；运行时词表合并与 module-tools 的文案判据共用同一份问题列表。
- 工作区包与模块清单的发现由 shared 的 **工作区清单（workspace roster）** module（`shared/src/host/workspace/roster.ts`）拥有；check 侧与 DIY 侧各自保留根查找模式、`dsh.workbench` 谓词与 scope 语义，只共用底层展开与清单读取（ADR-0161）。
- **设计记录（design record）** module（`module-tools/src/contract/design-record.mjs`）拥有 `design.json` 的读取、`reads` / `writes` 归一、配方解析与响应路径校验；`design` 命令与 `contracts` 判据共用同一规则（ADR-0176）。
- **发布计划（release plan）** module（`module-tools/src/release/release-plan.mjs`）拥有发布模式 / 出口 / 版本 / manifest 变更集与有序步骤；`runRelease` 只按计划执行落盘，所有闸先于任何 `package.json` 或市场索引写入，失败闸不改变盘上字节（ADR-0190）。
- **发布步骤执行（release step runners）** module（`module-tools/src/release/release-step-runners.mjs` + `release-gate.mjs`）按 `step.kind` 查表分派 16 种发布步骤（claim / changelogGate / journal / acceptanceGate / licenseGate / loginGate / preflight / writeChangelog / gate / checks / writeManifest / publish / verify / index / refresh / finish），每步一条 runner 读写同一条 flat `context`，只有 `publish` 另带 `rollback`；门禁命令归 `release-gate.mjs`，`--gate` 与 gate / checks runner 共用；`release.mjs` 只留选项解析、`runRelease` 与 `release()`（ADR-0309）。
- **已发布市场索引读取（read-market-worktree）** module（`shared/src/host/supply/market/read-market-worktree.ts`）拥有 `source.path` 归一、entry 目录 / legacy 的选择、条目组装与 problems；发布预览与 release CLI 读同一份已发布索引，版本决策仍归 publish-version（ADR-0200）。
- **源码事实（source facts）** module（`module-tools/src/support/source-facts.mjs`）用 TypeScript AST 给工具字面量、imports 与声明里查得到的站点事实；工具名只认 StringLiteral，prefs 以挂载结果的 `prefs` 为准，注释、正则与字符串里的伪引用不触发判据（ADR-0191）。
- **注释策略（comment-policy）** module（`module-tools/src/support/comments.mjs`）拥有 TS / CSS 注释范围、directive 例外、JSDoc 贴靠位置与违规行号；core selfcheck 与 module-tools 的注释判据只交公开面成员名单与文件枚举（ADR-0220）。
- **模块契约判据（contracts runners）** module（`module-tools/src/checks/contracts-runners.mjs`）按规则族持有 8 个 runner：`unitIdsOf`（单元 id 重复与 unitOwners）、`declarationContractOf`（清单声明：bundle / client / unit / messages / 声明工具 / faces / 发布目标 / peer / 脚本）、`mountContractOf`（挂载、stamp 与能力对账 / needs）、`sitesContractOf`（配方 / 源码扫描 / 未用站点 / origins）、`designContractOf`（design.json、config/prefs、capabilities、longTasks 与 mounted facts）、`writeToolContractOf`（写工具探针）、`shellIsolationOf`（工作台不得点名模块包）、`supplyIndexOf`（供应索引冲突）；`checks/contracts.mjs` 的 `run()` 只发现包、按原顺序调 runner 并汇总 notes 与 problems，文案与顺序逐字照旧（ADR-0312）。
- **样式归属判据（style runners）** module（`module-tools/src/checks/style-runners.mjs`）按规则族持有 5 个 runner：`tokensOf`（令牌名对当前读取的清单校验）、`shellFormOf`（wb-* 规则与手写裸标签 / 行 / 操作区 / 表单，各持自己的命中集合）、`borrowOf`（借用的 wb-* 契约类与样式绑定）、`exemptRatchetOf`（四张豁免表的过期行）、`fontAuditOf`（字号标尺）；`contractsOf` 建契约类名集合，`checks/style.mjs` 的 `run()` 只发现包、逐族调用并汇总，文案与顺序逐字照旧（ADR-0315）。
- **卡片渲染判据（cards runners）** module（`module-tools/src/checks/cards-runners.mjs`）持有逐模块探针 `cardModuleOf` 与三段规则：`renderStatesOf`（逐态 × zh/en 渲染与禁止文案）、`missingKeysOf`（裸键名归并）、`frameProblemOf`（卡片外框），以及降级路径的 `stubRenderOf`、`schemaProbeOf`、`shellNotesOf` 与 `dictionariesOf`；`checks/cards.mjs` 的 `run()` 只发现包、逐模块取结果并汇总，文案与顺序逐字照旧（ADR-0315）。
- **平台差异判据规则（platform ci rules）** module（`scripts/selfcheck/platform-ci-rules.mjs`）拥有平台调用点 AST 扫描、测试文本扫描、workflow 迷你解析、登记表核对与冒烟核对的全部纯规则；`checks/platform-ci.mjs` 只留 fs 读取、清单读失败文案与 `report`（内联负例搬进单测），`testsOfManifest` 仍从 check 透传（ADR-0321）。
- **样式卫生判据规则（css hygiene rules）** module（`scripts/selfcheck/css-hygiene-rules.mjs`、`shell-conventions-rules.mjs`、`dsh-primitives-rules.mjs`）拥有 css-hygiene 的 22 条纯规则与常量名单：注入样式语法与 `--wb-*` 变量、外壳类归属与样式表块数上限、CSS Modules / 全局类名 / 动画名、选源排版、会话行、令牌账、写通道 / seed / 卡片词汇 / `data-wb-*` 钩子、手搓按钮 / 图标 / StateDot / 面板关闭时机；`checks/css-hygiene.mjs` 只留 24 条 check 对象、fs 收集与 `report`，注释判据 18 例与 `data-wb-*` 钩子两条内联负例搬进单测（ADR-0326）。
- **吞错门禁规则（swallow rules）** module（`scripts/swallow-rules.mjs`）拥有吞错判定的全部纯规则：可观察调用词表（`OBSERVABLE_CALLS` / `LOGGING_CALL` / `FINDING_RECEIVERS`）、`observableIn` / `literalLike` / `failureShape` / `bucketOf`（六桶与 `failure-return` 排除）、`swallowSiteOf` / `keyOf` / `surplus` 的站点摘要与基线比对；`scripts/check-swallow.mjs` 只留源码遍历、`.swallow-baseline.json` 读写与 CLI，规则由 `packages/core/scripts/__tests__/swallow-rules.test.mjs` 合成 AST 单测钉住（ADR-0333）。
- **平台扫描判据规则（platform scan rules）** module（`packages/core/scripts/selfcheck/platform-scan-rules.mjs`）拥有 platform 判据的 11 条纯扫描规则：`argsOf` 括号配平拆参、`symlinkCalls` / `linkTypeProblems`、`pathRefs` / `pathSplitProblems` / `pathWriteProblems`、Electron / 宿主 OS / HOME / env 前缀 / shell 启动参数 / DIY POSIX 壳 / 安装计划 / POSIX 探针各自的 findings 与白名单跳过；`checks/platform.mjs` 只留 fs 收集、四张白名单表与 `report`，三处内联负例搬进 `platform-scan-rules.test.mjs`（ADR-0334）。
 - 挂载探针由 shared 的 `testing/mount-probe` 提供；宿主面 / 浏览器面 / 挂载三个探针共用 `testing/module-face-probe` 的假宿主上下文与桩，`contracts` / `cards` 判据只消费结果（ADR-0186、ADR-0233）。

### 8.2 skills

工作台 DIY skill 随 `@dsh-workbench/core` 出货，是一层平面文档：

```text
packages/core/skills/workbench-module-diy/
  SKILL.md        入口：分诊、流程选择、跨入口规则与索引
  FLOW.md         建看板 / 无看板、改模块、录制的节点接口约定
  SYMPTOM.md      按症状查面板、数据源、联动与流程
  LIFECYCLE.md    安装、构建、生效、重启与取消
  DESIGN.md       三张表、ASCII、design.json、readme.json
  STEPS.md        确认方案的问法
  DATASOURCE.md   探数据源、站点表、固化读
  SITES.md        站点事实与放行条件
  WRITES.md       写通道
  WORKFLOW.md     模块内 workflow（固化）
  PANEL.md        面板、状态矩阵、界面规则
  KIT.md          组件与表单
  TOOLS.md        agent 能力、审批、长任务
  AI.md           模型与 agent 节点
  COPY.md         文案
  FAMILY.md       工具族：怎么选、怎么串
  LINKAGE.md      刷新与事实
  BUILD.md        落点、模板、两个面
  WIRING.md       依赖、禁区、安装、热换、发布
  REVIEW.md       门禁与修法
```

规则：

- `SKILL.md` 只做分诊、流程选择、跨入口规则与索引；节点接口约定进 `FLOW.md`，其余文档按需读。
- 默认读者在 DSH 的 DIY 会话里；不再按 core / dsh / agent-tools 分层，也不为非 dsh 或无工具环境单独写 fallback。
- 数据源文档教 `data.read`，不教直接 import adapter。

另外有一条运行期 skill（`modules/panels/model/unit/unit-skills.ts`，只给人用、模型看不到）：
`/workbench-<unit>` 列当前项目里启用且有工具的模块/插件单元，`/workbench` 是工作台自己那一套
（`manage` / `diy-*`）。两者都只表达「用哪个工具包」的意图，不开包；开包仍由 agent 自己做。

目录是活的：面板显示/隐藏、卸载、单元花名册变化都会让宿主的 skill 目录失效。dsh 的 `/workbench-*`
候选在浏览器里按会话只拉一次，而 `skills/change` 还没进 dsh 的转发白名单，所以失效时工作台宿主
再补广播一次 `plugin-manager/changed`（dsh 已转发、ui-skill 收到就清全部会话缓存）。dsh 补上
`skills/change` 的转发后，这条补广播应当删掉。

仓库根 `.agents/skills/` 是给在本仓写代码的 agent 用的工程 skill，和上面这套出货 skill 不是一层。

## 9. 安装与发布

默认安装：

```text
@dsh-workbench/core
  └── (dynamic fallback) @dsh-workbench/adapters-default
        └── runtime / supply / profile / probe
```

```text
profile
  └── @dsh-workbench/core
        └── @dsh-workbench/adapters-default
              ├── adapter-runtime
              ├── adapter-supply
                       └── adapter-probe

module 包 ──市场安装──► profile（普通依赖 + wb-<unit> 行）
  └── dsh.workbench 清单 + 两个面
```

- profile 的 `dsh.profile.bundles` 只需要 `@dsh-workbench/core`；适配器是它的依赖，不需要额外 enable。
- 模块装成 profile 的普通依赖，不进 `dsh.profile.bundles`，也不出现在 dsh 插件页；卸载只能从工作台市场。
- 模块清单（`dsh.workbench.unit`）决定挂不挂；行只是装载指令。
- **版本事实（version facts）** module（`shared/src/host/runtime/version/version-facts.ts`）决定在选中的预发布通道下哪些版本可见、哪一个是可见最新版：稳定版始终参与，通道只放行对应预发布并归一大小写；通道设置只经 core 的 `prerelease-channels.ts` 实时读取，市场发现、已装检查、工作台更新、registry 探头与 agent 市场清单共用这份答案（ADR-0181）。
- **模块版本事实（module-version-facts）** module（`shared/api/host/release/module-version-facts.ts`）拥有模块版本读取的领域推进与读进度收尾；`bundle-routes.ts` 的 `moduleVersionsHandler` 只把 query 译成 `force` / `check` / `scope` 并包 envelope，agent 的 `modules_list` 与 HTTP 路由读同一份结果（ADR-0206）。
- **可更新版本探测（update-candidate）** module（`shared/api/host/release/update-candidate.ts`）收拢「可更新版本」的公共五步：按 `check` / `probe` 门探 registry 最新版、按 `check` / `list` 门列版本、用可见版本原语取 `newest` 与两者较大者 `candidate`，再按注入的 `latestOf` / `blockedOf` 策略产出 `latest` 与 `latestBlocked`；已装模块（module-version-facts）与工作台自身（bundle-workbench-version）共用这一段，各自的版本口径与拦阻策略留在原文件（ADR-0310）。
- **发布版本决策（publish version）** module（`shared/src/host/runtime/version/publish-version.ts`）以 `max(本地版本, 市场最高已发布版本)` 为基线算目标版本；`patch` / `minor` / `major` 从基线升一档，绝对版本要严格高于已发布最高且不低于本地。预览、审批、执行后校验、状态报告与 release CLI 读同一结果，CLI 也读取所选市场条目的已发布版本；市场事实不可得时按没有已发布约束处理（ADR-0182）。
- **已发布市场索引读取（read-market-worktree）** module（`shared/src/host/supply/market/read-market-worktree.ts`）把 `source.path` 归一、entry 目录（含空目录）优先于 legacy、坏条目 problems 收在一处；发布预览、审批与 release CLI 读同一份索引，预览遇 problems 按没有已发布事实处理，CLI 仍报错 / warn（ADR-0200）。
- **市场条目元数据（market-entry-meta）** module（`shared/src/host/supply/market/market-entry-meta.ts`）拥有 manifest 的市场元数据读法：作者三口径（`authorPartsOf` / `authorTextOf` / `authorNameOf`）、`labelsOfManifest` / `categoryOfManifest`、索引条目组装 `marketEntryMetaOf` 与 `acceptanceOfDesign`；`market-index.mjs` 与 core 的 `publish-readiness.ts` 共用，`design.mjs` 的 `acceptanceOf` 只留读盘后调它（ADR-0311）。
- **registry 读取（registry-view）** module（`shared/src/host/supply/npm/registry-view.ts`，shared 内部）拥有一次 registry view 的命令字节、npm → pnpm 回退、失败三态与 TTL 缓存；release-probe、registry-declaration 与 package-route 共用，TTL 与 `force` 仍归调用点（ADR-0226）。
- **发布请求（publish request）** module（`modules/panels/model/publish/publish-request.ts`）拥有字段读取、请求级规则、标签 / 分类校验与 `publishCoordinateOf` 的默认坐标；审批、预检、执行与 status 报告共用同一份结果，换行 / 空串标签与换行分类在审批阶段即拒（ADR-0205）。
 - **发布就绪（publish readiness）** module（`shared/api/host/publish/publish-readiness.ts`）拥有一次发布的就绪事实：解析后的署名（显式 / 清单声明 / 市场来源 / 同工坊 / git 身份）、目标版本（调用 `publish-version`）、验收 / 更新日志 / 分类 / 门禁缺口与市场来源事实；预览、审批、预检、状态报告与执行后校验都取它的子集，不再各自重算（ADR-0231）。
 - **有效安装源（effective registry）** module（`shared/api/host/market/effective-registry.ts`）拥有唯一优先级：显式 → profile 记下的该包来源 → 已装模块 registry → manager 默认；install、替换、更新工作台、预检、版本检查与发现页都调它（ADR-0239）。
 - **bundle 预检（bundle preflight）** module（`shared/api/host/release/bundle-preflight.ts`）拥有 bundle 预检判定（按内容覆盖、拒因、声明 origins、builtin 缺失），`bundleInspectHandler` 只做 query 适配、取依赖与 envelope；本地路径统一用 `localDirOf`，`file:` / `link:` 前缀与首尾空白归 `path`（ADR-0241）。
 - **release CLI 结果（release CLI result）** module（`modules/panels/model/publish/release-cli-result.ts`）拥有 `dsh-wb-module release --json` 的退出码 0 / 3 / 4 与 JSON 解码（成功 / 待用户 / 可续 / 失败及 needsUser / resume / 载荷）；预检与执行只取各自字段与失败尾行（ADR-0248）。
- **git 安装 spec（git install spec）** module（`shared/src/lib/git-install-spec.ts`）拥有 `git+<url>#<ref>&path:/<dir>` 的构造与解析、ref / path / 包名提取与地址规范化（`git@host:path` → https）；市场条目（`lib/market-index.ts` / host supply market-index）与 module-tools 的 `release-report.mjs` 共用，ref 形式由调用方决定（ADR-0246）。
- **包名与安装 spec（package name spec）** module（`shared/src/host/data/spec.ts`）是 npm 包名与安装 spec 语法的唯一 owner：`isPackageName` 判小写、≤214 字符、允许 `~` 与 scope 形态，`splitNpmSpec` 拆包名与版本；市场条目解析（`market-index-parse.ts` 的 `entryOf` / `marketEntryPath`）、module-tools 的 `copyArtifacts` 与 core 已装包读取（`installed-package.ts` 的 `safeName`）都消费它，`pnpm-lock.ts` 的锁文件 key 解析不并（ADR-0317）。
- **启动器层对账规则（profile layer rules）** module（`scripts/profile-dsh-layer-rules.mjs`）拥有启动器层三档裁决（`verdictOf`：同版通过、mismatch、unavailable 带 `runtime`、foreign；runtime 未知整体跳过）、`summaryOf` 汇总（前 5 样本、去重排序的 mismatchVersions）与 `exitCodeOf`；`scripts/profile-dsh-layer.mjs` 只留 fs 读取、参数解析与 CLI 接线，被 import 时不执行 main（ADR-0320）。
- **共用数据根迁移规则（data-root rules）** module（`scripts/data-root-rules.mjs`）拥有 `share-data-root.mjs` 的全部纯裁决：`inspectionOf`（旧根 / 自定义根 / 过期 sandbox 块与坏 patch 归类）、`stripIsolationHeader`、`withoutBlocksOf`、`repairOrderOf`（workspace 顺序修复与 pendingMutation / initialized 规则）、`mergeWorkspaceDecisionOf`（同 path 复用 id、并 sessions、updatedAt、archived / pinned、默认项回退，新 id 由 `newIdOf` 注入）、`dataRootActionOf`（profile 缺失 / migrate / configure 各出口）；`scripts/share-data-root.mjs` 只留 env / argv、文件读写、say / warn 与 exit；selfcheck 的「patch 解析只有一份」允许脚本经本地 rules 模块转引 shared patch 文档（ADR-0337）。
- **panels 领域装配（panels wiring）** module（`panels/model/market-wiring.ts` · `diy-wiring.ts` · `tools-wiring.ts`）把 `panelsHost.mount()` 的三块装配各自收成 `assembleMarket` / `assembleDiy` / `assembleTools`：市场装配在 `sources` / `index` 之后构造 `snapshotSource`、返回市场路由与工具面三件（`market` / `marketSourceGateway` / `categories`）；DIY 装配返回 `diyState` / `toolbox` / `diyRuns` / `installRuns` / `debug` / `record`；工具装配返回 `registerTools`。`panels/index.ts` 只做 compose 与面展开，对外路由、工具、文案与端口提供顺序不变；selfcheck 的 DIY 接线三条静态判据同步读 `index.ts` + `diy-wiring.ts` + `tools-wiring.ts`（ADR-0338）。
- **selfcheck 判据依赖与现场装卸（selfcheck plan）** module（`scripts/selfcheck/plan.mjs` · `checks/client-scene.mjs`）管 `ctx` 现场契约：每条判据声明 `needs` / `provides`，`planChecks` 稳定拓扑排序；选中的集合里缺前置直接报 ❌「缺前置：…」不交给 `run`，前置提供方缺前置会向下游传递；`index.mjs` 在 `finally` 里逆序调用判据 `teardown` 拆桩。`client-scene.mjs` 用属性描述符装卸 `window` / `document` / `fetch` 桩，`client.mjs` 自行拆桩，缺 `unitsApi` 的判据不再静默跳过（ADR-0339）。
- **换版现场还原（snapshot restore）** module（`shared/src/host/supply/release/snapshot-restore.ts`）拥有换版现场（pointer / link / carry）的 kind 规则表：`symlink` / `missing` / `dir` / `other` / `carry` 的还原、完好判定与换新版前置由同一张表给出；`restoreEntry(entry, { link, onError })` 同时承严格（逐条收错）与尽力（吞错）两个 adapter，`entryIntact` 与 `rollForward` 前置读同一张表；`update-journal.ts` / `update-journal-manifest.ts` / `generation-pointer.ts` 共用同一分派，`carry` 只搬回不复制，`other` 统一报「现场那条既不是链接也不是目录」，`restoreManifest` 仍留原处（ADR-0340）。
- **发布尝试（release attempt）** module（`scripts/release-attempt.mjs`）拥有工作台发布 CLI 的一次发布尝试现场：8 个 stage（preflight / sync / build / rehearsal / publish / docs / git / done）、from / target / resumed 与发布产物旗标；`needsRegistryProbeOf` 判是否查 registry，`failureOutcomeOf` 把失败收成 untouched / unverified / rollback / finish-only / partial 五种去向与要写的现场，`scripts/release.mjs` 只做打印与 IO（ADR-0313）。
- **发布序列（release run）** module（`scripts/release-run.mjs`）拥有工作台发布 CLI 的整条序列与环境 seam：`releaseRun({ options, env })` 消费一次发布尝试（state 文件 / 确认 prompt / start / resume / 失败落回五种 outcome），环境（run / fetch / prompt / sleep / env vars / 输出）经 `env` adapter 注入；`scripts/release.mjs` 只留 argv 解析、真 adapter、exit 重建与信号 / 退出码（ADR-0330）。
- `pnpm release` 前必须过完整 `pnpm run check`。
- 发版另有强制更新日志闸（只对正式版本，`-beta` / `-rc` 预发布跳过）：目标版本必须已在
  `packages/docs/site/desktop/views/changelog.md` 里有一节，
  随 `@dsh-workbench/core` 发布的 `packages/core/CHANGELOG.md` 也要含当前版本；`--skip-gate` 无法跳过。
- 正式版本发布成功后自动部署文档站（`pnpm run deploy:docs` → `gh-pages`），预发布版跳过；
  部署失败不回滚已发布的包，`pnpm run release:resume` 重试文档部署与 git 收尾。
- 发布产物零夹具：`check:release-artifacts` 扫 `WB_RELEASE=1` 的临时产物。
- 开发夹具是**dev 期 dsh 插件**：独立包 `packages/dev-plugin/`（private）用 webServer 的精确路由接管读/写/控制端点，
  按 World 回宿主信封；产品源码与构建配置零引用，发布产物不含它。侧栏面板列表里的「调试场景」浮层面板按落点分组选场景，也可用 `?wbScene=…` 直接进某屏（应用后地址栏清掉，状态在服务端），默认仍是真宿主；
  选「真实」把接管全部摘掉。

### 9.1 随包出货清单

`packages/core/package.json` 的 `files` 是白名单：漏一项时，仓库内的检查全部通过，安装后的包却不生效。
新增随包文件时对照下表，并跑 `pnpm -w run check:release-packages` 与
`pnpm --filter @dsh-workbench/core run check:release-artifacts`。

| 路径 | 是什么 |
|---|---|
| `dist/host/**` | 宿主侧入口（`exports["."]`）；构建产物，不进 git |
| `dist/types/**` | 类型声明（`exports` 的 `types` 指向这里）；构建产物，不进 git |
| `client.js` | 浏览器侧 bundle，dsh 客户端按 `dsh.client` 加载 |
| `cordis.patch.yml` | 把 core 插进 profile 组合图的补丁（装载） |
| `skills/` | 模块 DIY 指引，安装完成后提供给 agent；漏掉也不会报错，只是 agent 不知道如何创建模块 |
| `bin/` | `dsh-workbench` 启动器、隔离 opencli 的入口 |
| `scripts/` 里逐个列出的脚本 | 随包出货的 setup / seed / 版本目录与配置同步脚本。白名单逐项列出，不是整个目录，以 `files` 为准 |
| `icon.svg` | 插件图标（dsh 插件页用） |
| `README.md` / `CHANGELOG.md` | npm 包页与更新日志 |

「工作台 DIY 模式」没有生成物：启动时按 dsh 当前的模式声明派生。`packages/core/src/shared/api/host/diy-preset/diy-preset.ts`
从用户选中的模式（默认标准模式 `standard`，在「工作台设置 → DIY 模式继承自」里改）克隆插件表、叠加三处差分并注册；
纯规则在 `packages/shared/src/host/diy/diy-preset.ts`。dsh 增加工具或调整 preset 行时，派生结果随之更新。

工坊播种 / 同步的世代规则（路径、代际判定、退避、锁与骨架）由 shared 的 **工坊世代（workshop generation）** module（`shared/src/host/workshop/workshop-generation.ts`）拥有；`scripts/seed-workshop.sh` 与 `bin/seed-workshop-windows.mjs` 都只做平台入口，调用同一个 `scripts/seed-workshop-runner.mjs`（ADR-0184）。

## 10. 门禁

根命令：

```bash
pnpm run check
```

顺序：

<!-- doc-facts:begin gate-chain -->
```text
lint:commit → build → check:deps → typecheck → lint → check:duplication →
check:swallow:strict → coverage → check:gates:target --fail-on-red → arch → check:docs →
check:copy:strict → check:runtimes → selfcheck → check:modules → check:adapter-defaults →
scripts/check-adapter-contract.mjs → scripts/check-opencli-wire.mjs → check:release-packages →
check:release-artifacts
```
<!-- doc-facts:end gate-chain -->

顺序的唯一定义在 `scripts/gate/steps.mjs`，文档里的链由它渲染。默认不在第一个失败处停：互不依赖的步骤
都执行完再汇总失败清单（每项附输出末尾）；依赖 `build` 的步骤在 `build` 失败时标为未运行。
`node scripts/gate.mjs --fail-fast` 恢复第一个失败就停，`--only <名字,名字>` 只跑指定步骤。

重复代码是基线门禁：存量克隆记在 `.jscpd-baseline.json`，`check:duplication` 只红在基线之外的
新克隆；`pnpm run duplication:accept` 重写基线（**必须经用户明确同意**，和代码一起提交），`pnpm run duplication:report`
出 `coverage/duplication/` 下的 HTML / JSON 全量报告。扫描面（`packages/` 与 `scripts/` 的
TS / JS，不含测试、构建产物与词典）在 `.jscpd.json` —— 词典是逐条平铺的键值表，同名同形的行
在 Type-2 下会被当成克隆，那里没有可抽的逻辑。纯 re-export 的 barrel（整份文件只有 `export` / `import`）
由 `scripts/check-duplication.mjs` 在比对前滤掉；整段只有 `import` / `export` 的命中区（import 块）同样滤掉。
这两类看着像克隆，实则没有可抽的东西。

覆盖四档克隆：**完全相同**（Type-1）、**改了名**（Type-2，`ignoreIdentifiers` + `ignoreLiterals` +
`ignoreAnnotations`）、**结构相似**（Type-3，`maxGapLines` 合并断档 + `similarity` 函数级 AST）与
**语义**（Type-4，`semantic`，实验性 CodeRankEmbed 模型，本机先跑一次 `pnpm exec jscpd --semantic-download`，
CI 恢复模型与向量缓存）。Type-2 不是全能的：一段整体改名、结构又短的代码可能漏过；Type-3 / Type-4
会报出相关但并非复制的配对，存量靠基线冻结，新增照常红。

目标门禁：

```bash
pnpm run check:gates:target
```

当前目标报告是 **36 绿 / 0 红**。重点判据：

| 判据 | 判什么 |
|---|---|
| `WB-A1` | 只有组合根可以 import `adapters-default` / 具体 adapter；与 `check:adapter-defaults` 共用 `scripts/arch/adapter-imports.mjs` 的同一份 TS AST 扫描结论 |
| `WB-A3` | `shared` / `core` 的非测试源码不出现适配器知识（适配器名、包名、环境变量、清单名、浏览器命令旗标与命令字面量）；浏览器桥、`RuntimeProfile` 与命令面契约承接这些知识 |
| `SH-A1` | shared 不依赖、不 import adapter / core；`shared/src/adapters` 为空（例外只有三个统一入口模块：`src/host/seam/process.ts` 可用 execa、`src/host/runtime/fs/fs-write.ts` 可用 write-file-atomic、`src/host/runtime/lease.ts` 可用 proper-lockfile —— 它们是统一入口的机制，不是适配器实现） |
| `TEST-1` | 全仓测试文件都在同目录的 `__tests__/` 下（模板 `.tpl` 也算）；`app/layouts/<域>/__tests__/` 的测试只要引用相对路径，就必须至少有一处落在父目录 `<域>/` 下，只 import 别的域的测试算寄居 |
| `SK-2 / SK-3` | skill 链接与 SKILL.md 索引 |
| `CHAIN-1/2` | 目标报告入口与并入时机 |
| `COV-1` | 关键文件覆盖率与棘轮（低于 `packages/core/arch.coverage.json` 即红；基线取 macOS / Linux 的公共下界，向下取整到 0.1，避免 v8 平台差异假红） |
| `ARCH-IDs` | 自定义规则 ID 跨方言唯一 |
| `DOC-1..3` | ARCHITECTURE roles、CHECKS 元数据、文档链接 |

根门禁（target）的规则判定住在 `scripts/gates/rules/` 的 7 个 rules module：`common.mjs`（finding / pass / fail / verdictOf / inProbe / tempImportTest / graphProbeOf / isSharedHostSpec / withGate）、`rule-ids.mjs`（`ARCH-IDs`）、`workbench-graph.mjs`（层序、kernel、组合根、shared 与 adapter 边界的 15 条 `WB-*` / `SH-*`）、`module-gates.mjs`（`MOD-*` 与 `TEST-1`）、`doc-checks.mjs`（`SK-2` / `SK-3` / `DOC-1..3` / `CHAIN-1` 与并入策略）、`adapter-knowledge.mjs`（`WB-A2` / `WB-A3`）、`coverage.mjs`（`COV-1`），单测住 `scripts/gates/__tests__/`；`scripts/gates/target.mjs` 只留 36 条 gate 的编排表、`selfTest()` 冒烟与 `main()` CLI，rules module 之间只允许 `workbench-graph.mjs → module-gates.mjs` 一条单向依赖（ADR-0325）。

同一棵树不许有别的进程同时读 `packages/core/src`：`check:standalone` 会把它改名成 `src.hidden`，`pnpm run dev` 的 watcher 会同时写产物；`coverage` 会重写 `packages/core/coverage/`。发版前先停 dev。

## 11. 文档

公开：

- `ARCHITECTURE.md`：当前架构
- `CONTRIBUTING.md`：开发与门禁
- `packages/*/README.md`：包自己的使用与边界
- `DESIGN-BOUNDARIES.md`：设计层边界（每层拥有什么、接缝走什么、改动与文档落哪）
- `packages/core/skills/workbench-module-diy/`：模块作者指引

内部：

- 目标 spec、门禁契约、迁移记录住 `private-docs/.scratch/architecture/`
- ADR 住 `private-docs/docs/adr/`

公开构建与门禁不依赖 `private-docs/`。

## 12. 扩展点

| 想扩展 | 改哪里 |
|---|---|
| 加业务模块 | 新建 dsh 插件包，写 `dsh.workbench` + 两个面 |
| 加工作台域 / 面板 | `packages/core/src/modules/` + `app/layouts/` |
| 换数据源 / 浏览器 / CLI | 实现 `AdapterSet` 的对应端口，用 config 指过去；或换 `adapters-default` 的实现包 |
| 换整套适配器 | 发布 `adapters-set` 包，profile 里 `workbench.config.adapterSet` 指向它，重启 |
| 加模块能力 | `UnitMountResult` 的 routes / tools / prefs / actions / provision / context / longTasks |
| 加检查 | `module-tools` 判据或 `scripts/gates/target.mjs` |

## 13. 判定与规则的归属

这些 module 是相关规则、判定、构造与边界的单一归属；每个条目对应一份 ADR，行为约束以 ADR 为准。

| ADR | Owner | 拥有 |
|---|---|---|
| ADR-0258 | `packages/shared/src/lib/registry-address.ts`（宿主侧 `packages/shared/src/host/supply/npm/npm-registry.ts` 重导出） | npm registry 地址的解析与合法性、host 小写、默认端口去除、路径尾斜杠归一与地址等价 |
| ADR-0259 | `packages/shared/src/host/platform/integration/browser-catalog.ts` | 五个浏览器在三个 OS 的安装位置、进程名、可执行文件名、前台应用名与启动命令，以及 `browserInstallCandidates` / `browserProcessOf` / `browserAppNamesOf` / `browserLaunchOf` / `browserExecutableOf` |
| ADR-0260 | `packages/core/src/app/layouts/market/market-write-result.ts` | 市场写入结果归为 effective / written / overridden / failed / cancelled / not-a-module，并给出 effective / failed 派生 |
| ADR-0261 | `packages/core/src/modules/panels/model/market-transaction/install-verdict.ts` | 市场安装的结论短语、失败详情与失败判定 |
| ADR-0262 | `packages/shared/src/lib/market-source-capabilities.ts` | 索引源的可写、可发布、展示用可写态、审批行类别与允许的 policy 动作 |
| ADR-0263 | `packages/adapter-probe/src/runtime/install-attempt.ts` | 安装输出文本的失败事实分类，以及按具名策略给出的重试 / 清库 / 自愈 / 不重试 |
| ADR-0264 | `packages/core/src/kernel/host/unit-health.ts` | 单元失败事实、按 unit 取最新的被拒记录与声明事实的只读读面；`UNIT_HEALTH_SERVICE` 与 `createUnitHealth` |
| ADR-0265 | `packages/core/src/shared/api/host/market/discover-doc.ts` | 市场 / 已装文档的 kind → 文件名、200 KiB 上限、空 / 缺 / 读不到判定与文档缓存；git / npm / 已装盘读取是 adapter |
| ADR-0266 | `packages/shared/src/lib/progress-category.ts` | stage / action → `ProgressCategory` 的映射，以及缺失时是否落 prepare |
| ADR-0267 | `packages/module-tools/src/support/import-facts.mjs` | 源码 import 事实的 AST 抽取（static / export-from / type-only / dynamic / require / import-equals）与本地说明符解析 |
| ADR-0268 | `packages/module-tools/src/support/module-rules.mjs`、`packages/module-tools/src/arch.mjs` | 模块 model / components 的禁止依赖清单、协议本地重声明与测试目录规则，仓库门禁与 module-tools 共用；清单字段校验使用 `packages/shared/src/contract/unit/unit-declaration.ts` 的 `declarationProblemsOf` |
| ADR-0269 | `packages/module-tools/src/support/module-specifier.mjs` | 模块 `@/` 说明符的分类与分类到解析路径的映射 |
| ADR-0270 | `packages/shared/src/lib/market-activity-outcome.ts` | 活动终态判断与 `ActivityOutcome` 构造；终态集合来自 `packages/shared/src/contract/protocol/market-activity.ts` 的 `TERMINAL_STATUSES` |
| ADR-0271 | `packages/module-tools/src/contract/generated-file.mjs` | 生成物的声明、渲染、路径、存在性、手写保护与新鲜度契约；datasource / sites / declared-tools 描述符与 sync 共用 |
| ADR-0272 | `packages/shared/src/host/supply/npm/plugin-dir.ts` | 插件目录的 manifest 读取、命令文件判定与插件名字段识别 |
| ADR-0273 | `packages/shared/src/host/profile/pnpm-command.ts` | profile 的 pnpm 命令拼装：前缀 quoting、`--dir`、`--store-dir` 与动词 / 参数排序 |
| ADR-0274 | `packages/core/src/kernel/client/unit-manifests.ts` | 模块清单读取生命周期：事实订阅、排队、超时、取消、落定与 problem 状态、manifests / installable 快照 |
| ADR-0275 | `packages/shared/src/contract/long-task/presentation.ts` | 长任务回执的必填字段缺失判定与提交值组装 |
| ADR-0276 | `packages/shared/src/contract/readers/auth-loss.ts` | AuthLoss 字段合法性、problem 形状与路径、primitive value、trim 与归一 |
| ADR-0277 | `packages/core/src/app/layouts/market/registry/registry-choice.ts` | 登记源选择的合法性、初始推导、对账与 choice → registry 字符串；地址规则来自 `packages/shared/src/lib/registry-address.ts` |
| ADR-0278 | `packages/adapter-runtime/src/cli/opencli-version.ts` | opencli 版本判定与「pin 且在支持区间内」的可用判定 |
| ADR-0279 | `packages/adapter-runtime/src/data/channel.ts` | 通道读的资格、状态、按需安装、执行、解码与回落到页面脚本；DataReader 只接线 |
| ADR-0280 | `packages/adapter-probe/src/preflight/preflight-step-registry.ts` | 启动体检的步骤身份、出现条件、顺序，以及 only / skip / patchStep 派生 |
| ADR-0281 | `packages/shared/src/components/card/frame/card-view-validate.ts` | CardView 的运行时形状校验与字段检查表 |
| ADR-0282 | `packages/shared/src/contract/needs.ts` | need 的稳定身份 `needIdOf` / `needIdOfRaw` 与 need 声明校验 |
| ADR-0283 | `packages/shared/src/contract/long-task/row.ts` | 长任务状态的当前阶段、进度色档与状态词键 |
| ADR-0284 | `packages/core/src/shared/api/host/market/market-source-cache.ts`、`packages/shared/src/host/supply/market/market-index-parse.ts` | 市场源缓存的根 / 目录 / indexFile / repo / worktree 布局与仓内索引目录归一 |
| ADR-0285 | `packages/core/src/shared/hooks/unit/unit-setup-machine.ts` | 单元设置状态机的相位、step、canLeave / canBack 与 next / back / saveAll 迁移 |
| ADR-0286 | `packages/core/src/app/layouts/market/shared/panel-board-store.ts` | 面板配置 / 已启用单元的读取生命周期：board、失败详情与 code、stale、换工作区丢弃与在飞取消；hook 是 adapter |
| ADR-0287 | `packages/core/src/app/layouts/env-gate/preflight-session.ts` | 启动体检的轮询、失败降级、forcePlan、重试目标、唤醒 / 打开扩展请求与回执；boot-gate 只做 DOM 接线 |
| ADR-0288 | `packages/core/src/app/layouts/market/market-sections/market-check-progress.ts` | 检查进度的条目资格、done / total、workbenchCounted、分段进度与 workbench 计入条件 |
| ADR-0289 | `packages/core/src/modules/panels/model/policy/panel-visibility.ts` | 模块在某工作区的可用性、可用单元集合与隐藏工具 |
| ADR-0290 | `packages/core/src/modules/sessions/model/session-attention.ts` | 会话节点的注意力优先级、严重度与待处理状态 |
| ADR-0291 | `packages/core/src/modules/panels/model/market-transaction/workbench-entry.ts` | 市场索引条目是否为工作台模块 |
| ADR-0292 | `packages/core/src/modules/panels/model/diy/diy-toolchain.ts` | 按给定根与候选目录定位 `dsh-wb-module` 的 bin / dir，以及定位错误 |
| ADR-0293 | `scripts/ci/opencli-constants.mjs`、`scripts/ci/opencli-constants.json` | opencli pin 与支持区间的常量生成物由 adapter-runtime 的 `OPENCLI_PIN` / `OPENCLI_SUPPORTED_RANGE` 与 vendor 扩展的 `compatRange` 生成；版本判定归 `packages/adapter-runtime/src/cli/opencli-version.ts` |
| ADR-0294 | `packages/shared/src/host/flow/limits.ts` | 流程定义的 retry / forEach / poll / ai 数值边界、clamp 与 check 侧 range problem 投影，以及步骤 id 语法（不含 `.`） |
| ADR-0295 | `packages/shared/src/contract/data-limits.ts` | 读取请求 timeoutMs 的合法区间 1000–120000、默认值 25000 与 timeout problem |
| ADR-0296 | `packages/adapter-probe/src/probe/probe-verdict.ts` | NeedState 的严重度排序、最差选择与 aggregate |
| ADR-0297 | `packages/shared/src/host/runtime/version/dsh-compat.ts` | `DshRequirement` 的对外键映射与记录映射 |
| ADR-0298 | `packages/shared/src/lib/workspace/board-fact.ts`、`packages/shared/src/host/unit/board-fact.ts` | 看板状态的探针判定、situation 与 board fact 投影 |
| ADR-0299 | `packages/shared/src/host/diy/diy-preset.ts`、`packages/shared/src/lib/preset-name.ts` | DIY 模式说明文本、回退描述与内置模式来源名 |
| ADR-0301 | `packages/core/src/app/layouts/market/market-rows/market-row-rules.ts` | 市场行两源共有的行规则：漂移四件套（note / stateKey / level / reinstall）、`moduleUpdate` 原料与 `canUpdate` 一条公式（部分修订 ADR-0145） |
| ADR-0302 | `packages/core/src/app/layouts/market/market/module-versions-tickets.ts` | 读票的七个计数器、两张检查座位与 `allChecking`，以及 `superseded` / `land` / `release` 的先后裁决 |
| ADR-0303 | `packages/adapter-probe/src/self-update/self-update-step-runners.ts`、`self-update-switch.ts` | 自更新 8 种步骤按 kind 查表分派，每步一个 runner（`apply(step, ctx) → StepOutcome`）；switch 一支的事务日志与恢复路径归 `self-update-switch.ts` |
| ADR-0304 | `packages/shared/src/host/seam/handles.ts`、`facts.ts` | 子进程句柄生命周期（settled 锁存、exit / onExit / onError / kill / errorOf）与 host 的 spawn / open fact 九个字段 |
| ADR-0306 | `packages/core/src/kernel/host/unit-claims.ts` | 单元认领表：六类资源各一条 `UnitClaim`（冲突判定与 apply / undo）、`claimTable` 的占用表与逆序释放、`ownerOf` 兼容读面 |
| ADR-0307 | `packages/core/src/shared/hooks/runtime/capability-read-book.ts` | 能力读票本：开票与落地裁决（epoch / newestForceSeq / lastForceDone）、强读水印、同 force 同 epoch 的在飞共享与 `reset()` 归零 |
| ADR-0305 | `packages/adapter-probe/src/preflight/preflight-step-runners.ts` | 启动体检 7 步各一条 runner（open / settle → continue / halt / deferred）与 7 键穷尽的 `PREFLIGHT_STEP_RUNNERS`；diy 在 cli 门前起跑，bridge 自愈复检与 diy 结论进延迟表 |
| ADR-0308 | `packages/core/src/app/layouts/market/market-write-seat.ts` | 市场写失败座：失败 `WriteOutcome` 翻成失败座（transport 判定、failed 文案、detail / failure / pendingBuilds）、两条座位 adapter 与向导收尾写骨架 |
| ADR-0309 | `packages/module-tools/src/release/release-step-runners.mjs`、`release-gate.mjs` | 发布 16 种步骤各一条 runner 与 16 键穷尽的 `RELEASE_STEP_RUNNERS`（仅 publish 带 rollback）；flat context 单账本；门禁命令归 `release-gate.mjs` |
| ADR-0310 | `packages/core/src/shared/api/host/release/update-candidate.ts` | 可更新版本公共五步（探源 / 列版本 / 可见过滤 / candidate 取较大者）与注入的 `latestOf` / `blockedOf` 策略；已装模块与工作台版本共用 |
| ADR-0311 | `packages/shared/src/host/supply/market/market-entry-meta.ts` | manifest 的市场元数据单一实现（作者三口径、labels / category、`marketEntryMetaOf` 条目组装、`acceptanceOfDesign` 验收计数）；`market-index.mjs`、`publish-readiness.ts`、`design.mjs` 共用 |
| ADR-0312 | `packages/module-tools/src/checks/contracts-runners.mjs` | contracts 判据按规则族拆 8 个 runner（unitIdsOf / declaration / mount / sites / design / writeTool / shellIsolation / supplyIndex）；`contracts.mjs` 的 `run()` 只按原顺序编排并汇总，文案与顺序逐字照旧 |
| ADR-0313 | `scripts/release-attempt.mjs` | 工作台发布 CLI 的发布尝试与失败裁决：8 个 stage、from / target / resumed 与发布产物旗标；`needsRegistryProbeOf` 判查不查 registry，`failureOutcomeOf` 给出 untouched / unverified / rollback / finish-only / partial 五种去向与现场载荷 |
| ADR-0314 | `packages/core/src/app/layouts/market/discover/discover-view.ts` | 发现页版本 offer：`offerOf` 给出 flags / current / offered / blocked 与 action（installed / update / blocked / install），`latestOfferOf` 给出最新一版与它的 offer；版本行、卡片按钮与详情提示共用，删掉死导出 `canInstall` |
| ADR-0315 | `packages/module-tools/src/checks/style-runners.mjs`、`cards-runners.mjs` | style 判据拆 5 个 runner（tokens / shellForm / borrow / exemptRatchet / fontAudit），cards 判据拆 3 段规则（renderStates / missingKeys / frame）+ stubRender / schemaProbe / shellNotes；`style.mjs` / `cards.mjs` 的 `run()` 只做发现包、逐族调用与汇总，文案与顺序逐字照旧 |
| ADR-0316 | `packages/core/src/modules/panels/model/market-transaction/market-service-core.ts` 等五个域工厂 | 市场写入口按单元 / bundle / 工作台 / 插件四域拆分：核心共享 entry 目录、install runner、needsRun、envDropper、supplyAfter 与 requireBundles，四域各声明窄依赖；`createMarketService` 只做装配，`MarketService` 契约不变 |
| ADR-0317 | `packages/shared/src/host/data/spec.ts` | npm 包名与安装 spec 语法的唯一 owner：`isPackageName`（小写、≤214、允许 `~`、scope）与 `splitNpmSpec`；市场条目 / 条目路径、module-tools 产物路径与 core 已装包读取统一消费，`~` 与长度不再漂移 |
| ADR-0318 | `packages/core/src/app/layouts/market/market-rows/market-latest-activity.ts` | 最新活动条目：`newestActivityOf(entries, keyOf)` 按 `startedAt`、同刻 `requestId` 挑每组最新；市场显示与失败列表共用，删掉两份重复比较 |
| ADR-0319 | `packages/core/src/app/layouts/market/market/market-task-glow-geometry.ts` | 任务光效几何：`GLOW` 常量、`glowBeadSpecs` 尾珠排布与不透明度拟合、`buildGlowTrack` 圆角周长与圆弧 keyframes、`remapGlowDistance` 8 段重映射；DOM 控制器只留接线 |
| ADR-0320 | `packages/core/scripts/profile-dsh-layer-rules.mjs` | 启动器层对账纯规则：`verdictOf` 三档归类（mismatch / unavailable / foreign，runtime 未知跳过）、`summaryOf` 汇总与 `exitCodeOf`；`profile-dsh-layer.mjs` 只留 fs 读取与 CLI 接线，import 不执行 main |
| ADR-0321 | `packages/core/scripts/selfcheck/platform-ci-rules.mjs` | 平台差异判据纯规则：平台调用点 AST 扫描、workflow 迷你解析、登记表与冒烟核对；`checks/platform-ci.mjs` 只留 fs 读取与 report，内联负例搬进单测，成功 / 失败文案去掉「判据负例也过」 |
| ADR-0322 | `packages/adapter-probe/src/probe/probe-units.ts` | 删掉 probe 的 `runtime-list` 两层纯转发：`probe-units.ts` 直接消费 `@dsh-workbench/adapter-supply` 的 `readPluginSites`，在 `runtimeProbes` 里折算 `{ list: sites }` / `{ failure }`；`!needsPlugins` 返回 `{}` |
| ADR-0323 | `packages/shared/src/lib/market-source-address.ts` | 索引源地址规则唯一 owner：grammar（收 http / https / ssh / git+ssh / scp，拒 git:// 与 query / fragment）、凭据判定、kind 与 label 推导、同源比较（git 形态按 host + path，http 索引按归一 URL）、`GIT_URL_PROBLEM`；浏览器对话框、保存校验、抓取、`build-approval` 与 `gitTransportCandidates(url, preferred)` 共用 |
| ADR-0324 | `packages/shared/src/lib/market-entry-filter.ts` | 发现条目命中规则唯一 owner：命中文本（name / 双语标题与描述 / author / labels / keywords）、query 归一与空串不过滤、分类严格相等、标签多选 `every`；宿主 `filterMarketIndex` 与浏览器 `filterEntries` 共用，`DiscoverEntry` 透出 `metadata.keywords` |
| ADR-0325 | `scripts/gates/target.mjs`、`scripts/gates/rules/*.mjs` | 根门禁按域拆成 7 个 rules module（common / rule-ids / workbench-graph / module-gates / doc-checks / adapter-knowledge / coverage）并配 `scripts/gates/__tests__/` 单测；`target.mjs` 只留 36 条 gate 的编排表、`selfTest()` 冒烟与 `main()` 命令行 |
| ADR-0326 | `packages/core/scripts/selfcheck/css-hygiene-rules.mjs`、`shell-conventions-rules.mjs`、`dsh-primitives-rules.mjs` | css-hygiene 的 22 条判定拆成 3 个纯规则 module（注入样式 / 外壳样式表 / CSS Modules / 令牌账 / 写通道与卡片词汇 / 手搓按钮与图标）；`checks/css-hygiene.mjs` 只留 24 条 check 对象与 fs 收集，2 条内联负例搬进单测 |
| ADR-0327 | `packages/adapter-runtime/src/browser/` | 删除无生产调用的 `browserFind`（297 行 + 31 条测试）及其导出面与 `.swallow-baseline.json` 条目；`browser-command.ts` 收掉只被它调用的 `BrowserSession.find` / `BrowserFindQueryOptions`；DOM 查找只留 `browser-bridge → browser-command-line` 的 `find` |
| ADR-0328 | `packages/shared/src/lib/bridge/bridge-issue-order.ts` | 桥问题排序与主诉唯一 owner：`BRIDGE_ISSUE_ORDER`、`bridgeIssuesInOrder`、`primaryBridgeIssueOf`；`readBridgeReport` 排序、`bridgeFixOf` 的命令选择与 `gate-view` 的桥详情 / 修复卡共用同一全序（ADR-0167 收编） |
| ADR-0329 | `packages/shared/src/lib/install-spec-source.ts` | 安装 spec 来源归类唯一 owner：`installSpecSourceOf` 一次答 kind / localPath / direct / registry / updatable，`localSpecPathOf` 给本地路径；四个来源谓词、`localDirOf`（只读绝对目录）、包路由 / 插件计划 / 预检 / 市场路由 / 详情页安装源都消费它；`gitAddressOf` scp 加协议词闸 |
| ADR-0330 | `scripts/release-run.mjs` | 工作台发布序列与环境 seam：`releaseRun({ options, env })` 负责 state 文件 / 确认 / start / resume / stage 进入 / 失败落回五种 outcome，`releaseFailure` 给信号入口复用；`env` adapter 注入 run / fetch / prompt / sleep / vars / 输出，假 adapter 可逐 stage 验失败后果；`scripts/release.mjs` 退成 190 行薄 CLI |
| ADR-0331 | `packages/shared/src/lib/plan-approval.ts` | 审批四格（修改项 / 修改后 / 目标位置 / 影响范围）唯一字段表 `PLAN_APPROVAL_FIELDS`（key / labelKey / description / required）与统一判法 `planApprovalOf` / `planApprovalMissingOf`；`PlanApproval` 类型、写工具 schema、draft 校验、baseline 校验与审批屏 rows 的顺序 / 标签键都从表派生 |
| ADR-0332 | `packages/shared/src/host/runtime/fs/workspace-store.ts` | 损坏配置保护唯一 owner：删掉零生产调用的 `createUnitConfig` / `unit-config.ts` 与内部 barrel 导出，保留 `fileStore` 的坏 JSON warn 一次、`CONFIG_CORRUPT` 一次、写前 `.corrupt/<扁平名>.<stamp>` 备份与备份失败拒绝覆盖；补备份失败行为锁 |
| ADR-0333 | `scripts/swallow-rules.mjs`、`scripts/check-swallow.mjs` | 吞错门禁判定拆成纯 rules module（词表 / `observableIn` / `literalLike` / `failureShape` / `bucketOf` 六桶 / `swallowSiteOf` / `keyOf` / `surplus`），`check-swallow.mjs` 只留源码遍历、基线读写与 CLI；新增 `packages/core/scripts/__tests__/swallow-rules.test.mjs` 用合成 AST 覆盖各桶、词表与基线 diff |
| ADR-0334 | `packages/core/scripts/selfcheck/platform-scan-rules.mjs` | platform 判据的 11 条纯扫描规则搬出 `checks/platform.mjs`：`argsOf` / `symlinkCalls` / `linkTypeProblems` / `pathRefs` / `pathSplitProblems` / `pathWriteProblems` 与各判据 findings 及白名单跳过；check 只留 fs 收集、四张白名单表与 report，三处内联负例搬进 `platform-scan-rules.test.mjs` |
| ADR-0335 | `packages/shared/src/lib/market-source-address.ts`、`packages/core/src/modules/panels/model/market-routes/market-discover.ts` | 发现页 `gitPeer` 删掉本地 `normalizedRepo`，改用 `sameSourceUrl` 认仓库同源；`sourceKeyOf` 先剥 `git+` 再判 `isGitForm`，补齐 `git+https` ↔ `https` 同源矩阵；`plugin-source` 的 `gitSiteNameOf` 改从 `gitAddressOf` 的 path 末段起名 |
| ADR-0336 | `packages/adapter-runtime/src/foundation/opencli-command-face.ts`、`packages/adapter-runtime/src/foundation/paths.ts` | opencli 运行时目录唯一 owner：`opencliRuntimePathsOf()` 在 `runtimeLayoutAtOf(root)` 之上返回 bin / toolchain / sites / session / plugins-git 全貌，root 可覆盖；`foundation/paths.ts` getter 变转发；`runtime-seed` / `probe-units` / `opencli-status` / `libs` 不再手拼；workshop 路径改问 `workshopPathsOf` |
| ADR-0337 | `packages/core/scripts/data-root-rules.mjs`、`packages/core/scripts/share-data-root.mjs` | 共用数据根迁移纯裁决拆出：`inspectionOf` / `stripIsolationHeader` / `withoutBlocksOf` / `repairOrderOf` / `mergeWorkspaceDecisionOf` / `dataRootActionOf`；脚本只留 env / argv、文件读写、say / warn 与 exit；新增 `data-root-rules.test.mjs` 17 条矩阵测试 |
| ADR-0338 | `packages/core/src/modules/panels/model/market-wiring.ts`、`diy-wiring.ts`、`tools-wiring.ts` | `panelsHost.mount()` 第二组合根收敛：`assembleMarket`（`sources` / `index` 先于 `snapshotSource`，返回市场路由与 `tools` 三件）、`assembleDiy`、`assembleTools` 各自成装配模块；`panels/index.ts` 506 → 283 行只做 compose，对外路由 / 工具 / 文案不变；新增 `market-wiring.test.ts` 用假 ctx 单独构造并断言路由与工具面 |
| ADR-0339 | `packages/core/scripts/selfcheck/plan.mjs`、`packages/core/scripts/selfcheck/checks/client-scene.mjs` | selfcheck 隐式 `ctx` 契约显式化：每条判据声明 `needs` / `provides`，`planChecks` 稳定拓扑排序，缺前置报 ❌「缺前置：…」并向下游传递；`index.mjs` 的 `finally` 逆序拆桩；`client-scene.mjs` 用属性描述符装卸 window / document / fetch 桩；缺 `unitsApi` 判据不再静默假绿，新增 plan / client-scene 单测 9 条 |
| ADR-0340 | `packages/shared/src/host/supply/release/snapshot-restore.ts` | 换版现场还原规则单一 owner：一张 kind 表（symlink / missing / dir / other / carry）同时给出还原、完好判定与换新版前置；`restoreEntry(entry, { link, onError })` 经 `onError` 得到严格 / 尽力两个 adapter，`entryIntact` / `forwardProblemOf` 与回滚、启动恢复、`rollForward` 前置共用；`carry` 统一 `moveDir` 搬回，`other` 统一报「现场那条既不是链接也不是目录」，`generationLinkTarget` / `relinkTo` 移入本 module，`restoreManifest` 不动；新增 `snapshot-restore.test.ts` 11 条直接对接口打四格 kind × 两个 adapter |
| ADR-0341 | `packages/core/src/app/layouts/market/fact-rows.tsx`、`rightbar/market-detail/market-detail-facts.ts` | 详情事实行契约单一声明：删掉 `MarketDetailFact` 影子类型，生产方与渲染方共用 `FactRowItem`；`detail-facts.tsx` 直接引 `fact-rows` 的 `FactRowItem` |
| ADR-0342 | `packages/core/src/app/layouts/sidebar/search/search-mark.ts` | 搜索词切分单一 owner：`queryRanges` / `markedSegments` 只接收 `searchTermsOf` 产出的词表并合并区间，标题高亮经 `@/modules/sessions` 的 `searchTermsOf` 取词；`search-mark.test.ts` 补「命中 ⇔ 高亮」对偶锁 |
| ADR-0343 | `packages/shared/src/host/adapters/port-types.ts`、`packages/adapter-supply/src/plugin-units.ts` | 插件面端口契约单一份：删 `adapter-supply` 的 `PluginRowRef` / `PluginRowsSource` 副本与本地 `UnitRegistry`（`unit-registry-types.ts`），`PluginUnitsOptions extends PluginUnitsInput`、`PluginUnits extends PluginUnitsPort`，`adapters-default` 去掉 `as never`，`host-plugin-tools` 入参改 `PluginUnitRegistry` |
| ADR-0344 | `packages/shared/src/lib/market-status.ts` | 删掉零生产调用的旧徽标半区（`marketBadge` / `MARKET_BADGE_KEY` / `BADGE_ORDER` / `MARKET_STATUS_KEY` / `MARKET_FIX_KEY` / `MARKET_NOTICES`）与对应测试；留下 `marketStatus` / `marketBlockedOf` / `marketCapabilityUsable`，生产徽标唯一 owner 是 core 的 `badgeOfRows` |
| ADR-0345 | `packages/shared/src/contract/unit/site-origin.ts` | origin 单一 owner：`originProblemOf` 定接受边界（http(s) / 无凭据 / 站点根 / 尾斜杠归一）、`canonicalOriginOf` 定规范化；`shared/contract/unit/site-origin` 子路径供 module-tools；契约 `originProblemsOf` / `siteOf`、配方 `originProblemOf`、module-tools 契约检查、作用域闸门 `unit-data` 全部改调；`javascript:` / `file:` / 带凭据不再被闸门放行 |
| ADR-0346 | `packages/core/scripts/launcher-guard.mjs` | 启动器内嵌 `node -e` 判据收进 `launcher-guard` module：`floor` / `version-gate` / `json-field` / `json-join` / `bundles-gate` 五个子命令，bin 一行调用、`files` 随包带；新增 `scripts/__tests__/launcher-guard.test.mjs` 覆盖 semver 序与清单门禁 |
| ADR-0347 | `packages/shared/src/host/profile/profile-inventory.ts` | profile `package.json` 依赖表单一 reader：导出纯 `dependenciesOf(raw)`；`manifestDependencies` 改走 `profileManifestOf` 删本地 parse；core `dependencyReader` 读失败不缓存空表；`version-switch` 删本地 `dependenciesOf` 改调共享实现 |
| ADR-0348 | `packages/adapter-runtime/src/cli/opencli-failure.ts` | opencli 失败分类单一 owner：`opencliFailureOf` 统一 aborted / timeout / exit 69 browser-not-ready / 信封阻塞码 blocked / 信封普通码 command-failed / 无信封 unclassified（含统一文案与 detail）；`opencli.ts` 与 `browser-command-attempt.ts` 只做映射，浏览器增加 `auth-required` 码并保留 `texts.*` 覆盖；`retryableFailureOf` 统一重试表 |
| ADR-0349 | `packages/shared/src/host/unit/long-task-verdict.ts` | 长任务四种动作（answer / recheck / seen / stop）拒绝文案单一 owner：共享 kind 一份 `SHARED_FAILURE_TEXT`，`answerRefusalOf` / `recheckRefusalOf` / `seenRefusalOf` / `stopVerdictOf` 按 outcome 与读法出句；`unit-runs.ts` 只留成功形状包装与参数解析，`long-task-stop.ts` 只留 outcome 与停止执行 |
| ADR-0350 | `packages/module-tools/src/check.mjs` | module-tools 判据标题单一 owner：`SPECS` 是唯一来源，17 个 `src/checks/*.mjs` 删掉重复的 `export const title`，`check()` 直接用 `entry.title`；`meta.mjs` 自检改为禁止判据模块再导出 `title` |
| ADR-0351 | `packages/module-tools/scripts/selfcheck/selfcheck-run.mjs` | 两包自检调度单一 owner：`runSelfcheck({ modules, ctx, args?, self })` 统一 `--only`/`--tag` 筛选、`planChecks`（provides/needs → blocked）、run 循环与兜底、逆序 teardown、`--shards`/`--shard` 子进程分片与 `WB_SELFCHECK_ITEM` 行协议、`--timing`、汇总；两个 `selfcheck/index.mjs` 只剩模块清单与 ctx 构造，删 core 的 `plan.mjs`；新增 `selfcheck-run.test.mjs` 4 条锁分片协议与退出码 |
| ADR-0352 | `scripts/verify.mjs`、`packages/core/scripts/data-root-rules.mjs` | 验收判据收回 Node 单一 owner：删 `scripts/verify.sh`，`runVerify({ env, args, repoDir, baselinePath, exec, log })` 统一 ⓪–⑤ 判据，④⑤ 走 `inspectionOf` 与新增 `patchIdsOf`（坏 patch / ours / custom / sandbox），执行器与基线可注入；`seed-profile.sh` 指引同步改 `node ${VERIFY_DIR}/verify.mjs`；新增 `verify.test.mjs` 3 条 |
| ADR-0353 | `packages/core/src/shared/api/host/workbench/workbench-settings.ts` | 工作台设置字段表单一 owner：`WORKBENCH_SETTING_FIELDS` 一行一格（`read` / `resolve` / `same` / `toStored`），`settingsOf`、`storedOf`、`apply` 的校验/合成/next/changed 全查表派生，`includePrerelease` 旧键只在 `prereleaseChannels` 行派生；`fullOf` 单点派生；测试补表驱动 1 条 |
| ADR-0354 | `packages/core/src/app/layouts/env-gate/step-presentation.ts`、`gate-view.ts` | 启动闸门步骤呈现表单一 owner：`STEP_PRESENTATION` 一步一行（`label` / `detail(step, snapshot, t)`），7 个 `PreflightStepId` 全覆盖；共用的 failed / pending / running 判定抽 `inactiveDetailOf`，两态步走 `okOrOtherDetailOf`；`stepLabelText` / `stepDetailText` 退成查表；测试断言 7 步覆盖 |
| ADR-0355 | `packages/adapter-probe/src/preflight/preflight-step-runners.ts`、`preflight.ts` | 启动检查 runner 上下文收窄：`PreflightRunnerCore` 共享核（facts/sink/seat/skipped/setPhase）+ 7 份每步入参 interface（toolchain/runtime/host/cli/bridge/diy/warm），`PreflightStepRunner<I>` 与 `PreflightStepRunnerMap` 按 id 绑定入参；`preflight.ts` 组一份 core + 7 片 inputs 并经泛型 `openStepOf`/`settleStepOf` 调用；测试 harness 改为按步构造输入，混合步走 shared 状态 |
| ADR-0356 | `packages/core/src/shared/hooks/data/resource-store.ts`、`fact-store.ts`、`read-request.ts` | 客户端资源读取 store 共用策略：`createResourceStore<T>` 收走 latest/超时取消、loading/stale 保留、错误合并、排队补读、`retry` 排程与 `sameValue` 去通知；market-snapshot 与 journal 共用 `MARKET_READ_POLICY`，recent-seats 用 `loading:false` + `queue:false` + 不限次数 2s 重试；`createLatestRead` 增 `empty` 结果，`FactBackedStoreRetry.maxAttempts` 可省表不限次数 |
| ADR-0357 | `packages/core/src/app/layouts/market/market-rows/market-row-state.ts` 等市场行文件 | 市场行状态 token 化：`MarketRowToken` = 15 个 `MarketState` + 10 个呈现变体，`MARKET_STATE_KEY` 成为唯一 token → i18n 键表，渲染走 `stateTextOf(row, t)`；`MarketRow.stateKey` 换成 `stateToken?: MarketRowToken`，6 个生产方与 verdict/rules 改吐 token，finalize 的 7 处文案键比较改 token 判别；`MARKET_DOT` 用显式状态列表建表 |
| ADR-0358 | `packages/core/src/app/layouts/market/market-rows/market-row-state.ts`、`market-level.ts`、`market-row-verdict.ts`、`market-tool-support.ts` | 市场状态单一判定走 `marketStatus`：行 `stateOf` 按 `decision.status` 投影，行专属态（blocked/unusable/checking/未知）先行；共享状态并入同一张 `MARKET_STATE_KEY`（+4 shared token）并新增 `sharedStateTextOf`，删 `SHARED_STATE_KEY`；`levelOfShared` 经 `SHARED_STATE_LOOK` 复用 `levelOfState`；工具面 `stateOf` 从 `marketStatus` 派生、`stateOfDependency` 改单表；`host-internal/base` 经桶生成器导出 `marketStatus` |
| ADR-0359 | `packages/core/src/modules/panels/model/diy-record/diy-record-page-protocol.ts`、`diy-record-scripts.ts`、`diy-record-read-scripts.ts`、`diy-record-bar-scripts.ts` | 录制页面脚本协议单一 owner：协议模块收 window 键/DOM id/唤醒名、`RECORD_BLANK_FIELDS` 派生空白 state、`readRecordStateSnippet` 复用消掉手抄 `readKeep`、`RECORD_PAGE_FIELDS` 同时生成 `page()` 与解析 `recordPageOf`，STOP 回执同源生成；删 `diy-record-keys.ts` 与 `diy-record-script-fragments.ts`，模板只拼动作句子，生产侧从协议取 `RecordPageRead`/`recordPageOf` |
| ADR-0360 | `packages/shared/src/host/diy/preset-roster.ts`、`core/.../diy-preset-sources.ts`、`diy-preset.ts`、`adapter-probe/src/preflight/diy-preset-health.ts` | DIY 模式名册单一读法：`presetRosterOf(registry, { source, skip, useOffered, includeIneligible })` 在 shared 内编排 list / remoteExportList / readDocument / presetPluginsOf / diyPresetSourcesOf，返回 `{ ok, sources, usableIds, brokenIds, problems }`，读失败为返回值；core 来源快照、备用来源与启动检查 `noUsableBaseOf` 只投影结果与映射既有 warn 文案，broken trim 口径统一 |
| ADR-0361 | `scripts/desktop-smoke/probe-context.mjs`、`cdp-probe.mjs`、`probe-actions.mjs`、`cdp-session.mjs`、`flows/*.mjs` | desktop-smoke 整轮现场收进 `createProbeContext(config)` 工厂：31 个模块级 `export let` 与 `probeState` 删除，现场字段 / `state` / `milestones` / `startedAt` 与 `log` / `mark` / `remaining` / `writeText` / `summary` / `outPath` / `stepStates` 同对象；`parseProbeConfig` 唯一默认值，`main` 建一次并按 `(probe, cdp, …)` 透传给 actions / session / 9 个 flow；单测补现场隔离、预算错与 `fail` 现场写出 |
| ADR-0362 | `packages/core/src/app/host.ts`、`packages/core/src/app/host/{routes,tool-scope,seat,effects}.ts` | `app/host.ts` 的 `apply()` 退成装配目录（133 行）：`assembleHostRoutes` 收 routes/diag/health/bootChores/profile 句柄，`assembleHostToolScope` 收 settings/models/DIY preset/workshop session/mcp/toolScope/closedReasonOf（门禁经 `HostGateReader` 入参，`bindGates` 在首轮 sync 前绑定），`assembleHostSeat` 收 units/probe/store/drafts/pluginTools/postChannels/lifecycle/health/预检与卸载，`assembleHostEffects` 收锁/facts/事件/审批/注入/面板/API；selfcheck `appHostSource()` 与 `boot-ok.test.ts` 合并读新模块，新增 `tool-scope.test.ts` |
| ADR-0363 | `packages/core/src/app/units/slots.ts`、`slots-{market,sidebar,workbench,gate}.ts` | `assembleClientSlots` 退成组合层 + 座位表 owner：按域抽 `assembleMarketSeats`（面板列 / 市场 / 动作运行时 / 对话列座位，返回 `{ panelColumn, marketAction }`）、`assembleSidebarSeats`（侧栏 / 左上角 / 长任务行 / 工坊标题与预设）、`assembleWorkbenchSeats`（引用源 / 底部动作 / 设置座位）、`assembleGateSeats`（启动体检门）；共享状态经入参显式传入，selfcheck 新增 `slotsSource()` 合并读四模块，`slots.test.ts` 增四条独立子装配用例 |
| ADR-0364 | `packages/module-tools/src/market/market-index-rules.mjs`、`market-index.mjs`、`market-index-transaction.mjs` | 市场索引发布裁决抽成纯规则模块：来源配置 + CLI 选项经 `indexPlanFromArgument` / `indexPlanFromSources` 返回计划或结构化拒绝码，`resolveIndexPlan` 只做 IO 与抛错；条目合并收进 `upsertIndexEntry` / `refreshMetaOf` / `withEntryMeta`，失败信封与阶段文案收进 `artifactPushErrorOf` / `indexPushErrorOf` / `pushVerifyErrorOf` / `initPushErrorOf` 与 `failureEnvelopeOf`；事务模块 re-export 错误基类与信封保持导入兼容，新增规则单测 10 条 |
| ADR-0365 | `packages/shared/src/host/flow/cursor.ts`、`check.ts`、`run.ts` | flow 步骤形状字段表单一 owner：`FLOW_SHAPE_FIELDS` 表 + `flowShapeSupports()` 定义每种形状允许的字段；`check.ts` 按表统一点名表外字段、抽出 `checkPoll` 让 none 与 action 同判据、`checkData` 删手写拒绝；`run.ts` 的 poll / forEach 支持性改读同一张表 |
| ADR-0366 | `packages/shared/src/host/flow/flow-expr.ts`（原 `expr.ts` 删除）、`check.ts`、`cursor.ts`、`run.ts` | flow `$` 表达式语法、校验与求值同址：`FLOW_VALUE_KINDS` / `FLOW_PREDICATE_KINDS` / `FLOW_REF_ROOTS` 语法表 + `FLOW_VALUE_RULES` / `FLOW_PREDICATE_RULES` 规则表（缺一项编译不过）；`flowRefPartsOf` 一份解析同时给 `readRef` 与 `checkFlowRef`；`check.ts` 本地 `checkValue` / `checkPredicate` 删除改调 flow-expr |
| ADR-0367 | `packages/core/src/app/layouts/market/failure/market-failure-latest.ts`、`market-rows/market-display.ts` | 活动 → 市场动作判定单一 owner：`retryOf` if 链删除，失败行 `retry` 改读 `actionOfActivity(entry.kind, entry.target)`（`MARKET_ACTION_SPECS.activity` 唯一来源）；补 `updating-deps → unit:*` 失败行与进行中行对偶测试 |
| ADR-0368 | `packages/shared/src/contract/long-task/tree.ts`、`host/flow/tool.ts`、`core/src/modules/sessions/model/attention.ts` | 长任务状态语义单一 owner：`longTaskWaitingOf` / `longTaskSettledOf` 入参收成 `LongTaskTreeStatus`；`renderRun` 改调 `longTaskCurrentStage`（删本地混合谓词）；`longTaskPresenceOf` 删两张字符串状态表并改调契约函数 |
| ADR-0369 | `packages/core/src/app/layouts/market/market-state/market-action-spec.ts`、`market-action-text.ts` | 活动 → 完成 toast 键单一 owner：`toastKeyOfKind` if 链删除；`actionToastOf` 直接读 `seed.action` 的 spec copy（`installing-deps` 走 `depsInstall`）的 `toastKey`，与 `copyOf(row, action)` 同句；断言改经 `actionOfActivity` + `actionToastOf` |
| ADR-0370 | `packages/core/src/shared/api/host/diy/diy-gate-pass.ts`、`diy-toolchain.ts`、`modules/panels/model/diy/{diy-gate,diy-build}.ts`、`publish/publish-preflight.ts` | gate pass 工具链指纹必填 + 身份单一 adapter：`GATE_COMMANDS` / `gatePassInputOf` 收进 gate-pass，`GatePassInput.toolchain` 必填、`gatePassStateOf` 无条件比较；写入 / status / 发布预检 / 预检缓存四处的工具链身份统一调 `toolchainStampOf(bin)`；`runUnitCli` 回传 `bin` 不再回传 contract 原文；`unitToolOf` 共享 unit 工具描述骨架 |
| ADR-0371 | `packages/shared/src/host/data/page-probe-protocol.ts`、`page-probe-script.ts`、`page-probe-auth.ts`、`script-frame.ts`、`page-code.ts`、`page-answer.ts`、`plan-results.ts` | 页面读取协议单一 owner：字段名 / 成功键 / 14 个页面码及规则表 / REF 正则 / 上限 / 三种返回壳拼装收进 `page-probe-protocol`，生成器与解码器都从同一张表派生（解码端查表优先，后缀别名保留） |
| ADR-0372 | `packages/core/src/kernel/host/unit-lifecycle.ts` | 挂载失败落账单一函数：`recordFailure(host, reason, stage)` 固定「写 mountFailures → onFailure → warn」顺序，冲突 / 注册 catch / 初始化 catch / `plan.failed` 四处共用；文案统一由 `mountFailureMessageOf` 出（`applyPlanFailures` 同源） |
| ADR-0373 | `packages/shared/src/host/data/page-request.ts`、`page-probe-script.ts`、`recipe-wire.ts`、`page-probe-response.ts` | 页面请求解析单一 owner：`resolvePageRequest` 一次算出 url / method / headers / body / contentType / response / auth / authLoss；`singlePageScriptOf` / `manyPageScriptOf` / `recipeWireOf` 都只消费解析结果；`url` 与 `query` 同给时合并（修静默丢弃）；`planResponseLiteralOf` 共用 `responseSpecOf` 默认值 |
| ADR-0374 | `packages/shared/src/contract/unit/unit-id.ts`、`unit-declaration.ts`、`unit-site.ts`、`host/unit/context-ref.ts`、`host/supply/market/market-index-parse.ts`、`module-tools/src/{checks/contracts-runners,init,support/source-facts}.mjs` | 单元 id 形状规则单一 owner：`isUnitId` / `unitIdProblemOf` / `UNIT_ID_SOURCE` 收进 shared 契约 `unit-id`；`declarationProblemsOf` 补上 unit 形状把关；6 处正则拷贝改调同一函数 |
| ADR-0375 | `packages/shared/src/lib/copy-flash.ts`、`components/card/frame/CardBoundary.tsx`、`core/src/shared/components/EntryBoundary.tsx`、`LongTaskStageTree.tsx`、`FailureCard.tsx`、`market-copy-button.tsx`、`NewWorkbenchItem.tsx`、`market-unreadable-badge.tsx`、`use-external-actions.ts`、`env-gate/gate-dom.ts` | 复制反馈单一 owner：copy-flash 加 `COPIED_MS = 1500` 默认时长与 `useCopyFlash` 键值 hook；7 处调用点删手写 `writeClipboard` + `setTimeout`，统一成功才亮、连点重排、卸载取消 |
| ADR-0376 | `packages/core/src/shared/api/host/diy/diy-gate-pass.ts`、`modules/panels/model/diy/diy-gate.ts`、`modules/panels/model/__tests__/publish-status.test.ts` | 自动检查状态提示语单一 owner：`gatePassProblemOfState` 统一 7 种 kind 的句子、`GATE_PASS_TTL_MINUTES` 统一 TTL 插值；`gateStateOf` 退成归类 + `at` 的薄投影，status 工具与发布前检查说同一句话 |
| ADR-0377 | `packages/core/src/shared/hooks/data/read-request.ts`、`app/layouts/market/add/add-module-session.ts`、`add-module-session-support.ts` | 读票协议单一 owner：`createLatestRead` 加可注入 `clock`；加模块 inspect 删手写 settled/timer/activeCancel/generation，改走 `latestInspect.run` + 纯映射 `inspectOutcomeOf` |
| ADR-0378 | `packages/core/src/shared/api/host/workbench/workspace-root.ts`、`shared/api/host/__tests__/workspace-root.test.ts` | 工作区根解析单一 owner：同步 / 异步经 `WorkspaceRootView` 端口收进 `workspaceRootOf`，删 `knownPathsOf` 影子规则与重复父目录循环；工具、seat 与市场写范围同根 |
| ADR-0379 | `packages/core/src/app/layouts/market/market-rows/market-row-facts.ts`、`market-row-verdict.ts`、`market-row-projection.ts`、`__tests__/market-row-verdict.test.ts` | 市场行裁决事实单一 owner：新文件 `market-row-facts` 收 `MarketRowVerdictFacts` 与 `catalogFactsOf` / `installedFactsOf` 两个构造器收敛各来源派生事实，投影退成调构造器拼 Row，裁决只收闭合袋；测试夹具从构造器起手 |
| ADR-0380 | `packages/core/src/app/layouts/market/discover/discover-session.ts`、`__tests__/discover-session.test.ts` | 发现页写后协议单一 owner：`afterSourceWrite` 自管重置 / 失效 / 重读来源与清单 / 刷新 / 乐观回滚，删 `commitSourceEdit` 与三份 reload 闭包，六个写入口只留 `sendWrite` + 同一协议 |
| ADR-0381 | `packages/core/src/app/layouts/market/detail/detail-shell.tsx`、`rightbar/market-detail/installed-detail-parts.tsx`、`market-detail.tsx`、`market-shared-detail.tsx`、`market/discover/discover-detail.tsx` | 模块详情页壳单一 owner：`DetailShell` 统一页框 / tab / aria / 文档缺失分支与翻译键表，已装、共用依赖、发现三页只交各自数据与概览内容，`useDetailTab` 收 tab 状态 |
| ADR-0382 | `packages/shared/src/lib/install-outcome.ts`、`__tests__/install-outcome.test.ts`、`packages/core/src/modules/panels/model/market-routes/market-tool-support.ts`、`modules/panels/model/diy/diy-tools.ts`、`app/layouts/market/add/add-module-failure.ts`、`market-write-result.ts` | 安装结果裁决单一 owner：shared `install-outcome` 统一算 `code / detail / verdict` 与码到 i18n 键 / 宿主文案的唯一表，宿主工具与浏览器投影都只调它，删 `install-verdict.ts` 与浏览器侧码合并副本 |
| ADR-0383 | `packages/core/src/shared/hooks/runtime/browser-prefs.ts`、`__tests__/browser-prefs.test.ts`、`sidebar/panel/panel-pins-store.ts`、`sidebar/recent/recent-prefs.ts`、`rightbar/shell/store.ts`、`rightbar/shell/rightbar-width.ts`、`app/layouts/market/add/add-module-registry-prefs.ts` | 浏览器偏好持久化单一接缝：`browser-prefs` 统一 `LocalSnapshotPersistence` 与快照 / 布尔旗标 / 原文三种形状，六处浏览器存储改调它，删三份 persistence 接口与 `local-snapshot-store.ts` |
| ADR-0384 | `packages/core/src/app/layouts/sidebar/session/SessionRowChrome.tsx`、`SessionRowChrome.module.css`、`SessionRow.tsx`、`search/SessionSearchResult.tsx`、`__tests__/session-row-chrome.test.ts` | 会话行共用行框单一 owner：`SessionRowChrome` 统一 leading / 状态点、键盘激活、HoverCard 参数与复制标签，普通行与搜索结果行只供各自 body，悬停卡与 leading 样式移入 chrome 样式文件 |
| ADR-0385 | `packages/core/src/shared/api/host/market/market-journal.ts`、`market-journal-activity.ts`、`market-journal-reads.ts`、`market-journal-restart.ts`、`market-journal-persist.ts`、`__tests__/market-journal-parts.test.ts` | 市场日志按记录类别拆成四个模块：活动账本 / 读跟踪 / 重启记录 / 持久化各自持字段与不变量，`createMarketJournal()` 只组装五个面与 bump / subscribe，原公开面与持久化格式不变；删旧 S16 例外 |
| ADR-0386 | `packages/core/src/app/units/seat-table.ts`、`packages/core/src/app/units/slots-market.ts`、`packages/core/src/app/layouts/rightbar/runtime/panel-column-runtime.ts`、`packages/core/src/app/units/__tests__/seat-table.test.ts`、`packages/core/src/app/layouts/rightbar/__tests__/panel-column-runtime.test.ts` | 浏览器座位注册收进 `seat-table` 的 `seatSlotsOf` 槽位 adapter：`mountSeat` 与 `mountColumn` 共用，`as never` 只在这一层；右栏运行时经 `mountColumn(seat, inject, component)` 挂载，删手拼注册对象、第二份 locale 与默认座位字面量 |
| ADR-0387 | `packages/shared/src/contract/protocol/market-activity.ts`、`packages/shared/src/host/data/plan-run.ts`、`packages/core/src/modules/panels/model/market-transaction/market-run-types.ts`、`market-journal-write.ts`、`packages/core/src/shared/api/host/market/market-journal-activity.ts` | 安装进度形状只在 contract 声明一份：`ProgressStep` 由 `ProgressReport` 派生，`PlanStepProgress` / `ActionProgress` 改为别名；`progressReportOf` 与 `traceOfProgress` 两个纯函数承担两处投影 |
| ADR-0388 | `packages/shared/src/host/supply/market/index-workspace.ts`、`packages/core/src/shared/api/host/market/market-source-init.ts`、`packages/module-tools/src/market/market-index.mjs` | 市场索引初始化收进 shared 的 `initializeIndexWorkspace`：克隆、脏检查、分支、legacy 迁移、README、提交、推送重试与远端核对一个 owner，宿主与 CLI 只做参数 / 错误 / 盖章适配 |
| ADR-0389 | `packages/shared/src/host/supply/package-entry.ts`、`packages/shared/src/host/adapters/adapter-set.ts`、`packages/adapter-probe/src/self-update/version/version-gate.ts`、`packages/core/src/shared/api/host/diy/diy-facts.ts`、`packages/module-tools/src/support/pack-files.mjs`、`primitives-surface.mjs` | manifest 入口读法收进 `package-entry`：`exportPathsOf` / `esmEntryCandidatesOf` / `requireEntryOf` / `typesEntryOf` 四个纯函数统一条件优先级、数组展开、根入口判定与 types 回退，换版体检、适配器加载、DIY 新鲜度、打包检查与 primitives 表面只调它 |
| ADR-0390 | `packages/shared/src/host/profile/profile-isolation.ts`、`packages/shared/src/host/profile/config-sync.ts`、`packages/core/scripts/clone-profile.mjs`、`packages/core/scripts/data-root-rules.mjs` | profile 隔离块名单与 workbench 根改写收进 shared `profile-isolation`：`ISOLATION_BLOCK_IDS` / `DATA_ROOT_BLOCK_IDS` / `rewriteProfileHome` / `ownsWorkbenchRoot` / `staleSandboxOf` 一个 owner，config-sync 与 clone-profile 只调它，data-root-rules 改为重导出 |
| ADR-0391 | `packages/core/src/modules/panels/model/diy/diy-page-script-protocol.ts`、`diy/diy-logs.ts`、`diy/diy-scripts.ts`、`diy-browser/diy-browser.ts`、`diy-browser/diy-observers.ts` | DIY 页内脚本协议单一 owner：`diy-page-script-protocol` 收日志三脚本与 `PAGE_PROBE`、四份返回壳解码器、上限常量与工具文案；日志工具、`workbenchPageOf` 与 `stopObservers` 只调它，description 上限由常量派生 |
| ADR-0392 | `packages/shared/src/host/unit/long-task-tree/types.ts`、`packages/shared/src/contract/long-task/tree.ts` | 长任务等待快照形状只由 contract 定义：host `WaitState` / `TreeWaitStats` 改为契约类型的可写别名，删两份重复 interface；快照投影保留浅拷贝隔离运行态 |
| ADR-0393 | `packages/shared/src/host/supply/npm/npmrc.ts`、`host/supply/install/installed-module.ts`、`host/profile/profile-registries.ts` | `.npmrc` registry 读写单一 owner：`npmrc` 新增 `npmrcRegistryLineOf` / `setRegistry` / `removeRegistry` 统一键定位与文本编辑；安装扫描改调 `npmrcRegistryOf`，profile 合并 / 替换 / 回滚改调文本编辑 |
| ADR-0394 | `packages/shared/src/contract/protocol/release-outcome.ts`、`contract/__tests__/release-outcome.test.ts`、`packages/core/src/modules/panels/model/publish/release-cli-result.ts`、`packages/module-tools/src/release/release-util.mjs`、`release.mjs` | release CLI 结果协议收进 shared：退出码常量、`ReleaseOutcome` / `ReleaseSummary` 等判别联合与类型、`needsUserFieldsOf` / `needsUserOutcomeOf` / `resumableOutcomeOf` 编码器与 `releaseOutcomeOf` 解码器同一个 owner；module-tools 生产者改用构造器（输出字节不变），core `releaseCliResultOf` 改调 shared 解码器
| ADR-0395 | `packages/shared/src/host/supply/release/snapshot-restore.ts`、`snapshot-restore.test.ts`、`packages/adapter-probe/src/self-update/version/{version-switch,version-migrate,version-dir,version-gate}.ts`、`self-update/self-update-switch.ts` | 换版现场快照 kind 与还原表同住 `snapshot-restore`：新增 `entrySnapshotOf` / `realDirAt` / `linkDirAt`，version-switch 两个 snapshot 函数退成一次调用，删 `version-migrate` 的 `isRealDir` 与 `version-gate` 的本地 `isLinkDir`，其余调用点改调统一探针
| ADR-0396 | `packages/core/src/kernel/client/runtime-slot.ts`、`app/layouts/client-runtime.ts`、`app/client.tsx`、`app/layouts/client-teardown.ts`、`shared/hooks/{data/{data-read-gate,long-task-navigation,use-shell-long-tasks},runtime/{panel-state-report,use-runtime-capabilities}}.ts`、`app/layouts/rightbar/{board/board-fact,market-state/{market-action-toast,market-action-runtime}}.ts`、`app/layouts/market/market/use-module-versions.ts` | 浏览器 9 个 store 型单例收成显式 runtime 工厂：`createRuntimeSlot` 统一换实例 / 收起旧实例，`createClientRuntime` 汇总并在 `client.tsx` 装配一次、`client-teardown` 收起；删测试专用 `reset*`，测试改为安装新实例
| ADR-0397 | `scripts/smoke/decisions/{install-plan,runtime-heal,self-update-links,platform-shell,front-app,paths,shared}.mjs`、`scripts/smoke/{install-plan,runtime-heal,self-update-links,platform-shell,front-app,paths}.mjs`、`scripts/smoke/__tests__/decisions.test.mjs`、`packages/core/vitest.config.ts` | 平台冒烟把裁决抽成 `decisions` 纯函数层：6 个脚本只造场景收 facts，再按 verdict 列表调 `check`；判据在 Node 里用假 facts 单测（16 条），真机只验环境接线
| ADR-0398 | `packages/module-tools/src/support/{pack-files,result}.mjs`、`src/release/{release,publish,release-report}.mjs`、`src/market/market-init.mjs`、`scripts/selfcheck/checks/{fake-commands,release,market-index}.mjs` | module-tools 发布域小工具收一份：`readPackageManifest` 统一缺文件 / 坏 JSON / 非对象口径，`shortSha` 统一空值输出；自检 `createFakeCommands` 合并 npm / git 假命令台，release 与 market-index 检查共用 |
| ADR-0399 | `packages/core/src/shared/api/host/diy-recon/diy-surface.ts`、`modules/panels/model/__tests__/diy-surface.test.ts`、`shared/api/host/__tests__/diy-surface.test.ts` | platform 文本从 `HostCapabilities` 派生：删本地 `PlatformFacts`，`platformTextOf` 收 `HostSurface` 窄 Pick，`CAPABILITY_LABELS` 按 `keyof HostCapabilities` 校验并用 `Object.entries` 生成能力行，`siteExplore` 进文本、类型不再退化为 string |
| ADR-0400 | `packages/core/src/modules/panels/model/diy-record/{diy-record-capture,diy-record-capture-source,diy-record,diy-record-watch,diy-record-tools,diy-record-detail-tool}.ts`、`model/__tests__/diy-record-close.test.ts` | 录制收尾的捕获解析器随 module 注入：`recordCaptureOf(ctx)` 持有 `browserRowsOf(ctx)`，只暴露 `entriesOf` / `segmentOf` / `bundleOf`，`captureEntriesOf` 的 `rows` 必填、删默认空表，缺解析器明说报错；`keepHookCalls` 去重分支真正生效，收尾不再重复追加钩子调用 |
| ADR-0401 | `packages/shared/src/host/profile/{profile-create.ts,__tests__/profile-create.test.ts}`、`packages/core/src/app/host/{routes.ts,__tests__/routes-profile-create.test.ts}`、`packages/core/scripts/{create-workbench,clone-profile}.mjs` | 新建工作台：`profile-create.ts` 一份 owner 收 `PROFILE_NAME` / `profileNameProblemOf` / `profileSourceProblemOf` / `profileSetupEnvOf` / `profileSetupRunnerOf`（经 `WORKBENCH_SEAM` 跑 `bash bin/dsh-workbench setup`，10 分钟超时）；`assembleHostRoutes` 把 `runSetup` 接给 `profileCreate`；CLI 只做交互壳 |
| ADR-0402 | `packages/shared/src/host/supply/{market/market-index-parse.ts,market/market-index.ts,__tests__/market-index.test.ts}` | 删掉 shared 死导出 `upsertMarketEntry` 与 3 条只测它的单测：索引条目合并在生产上只有 module-tools 的 `upsertIndexEntry` 一份 owner，shared 只留被生产用到的 parse / sort |
| ADR-0403 | `packages/shared/src/i18n/{merge.ts,__tests__/merge.test.ts}` | 词表合并退成逐份 fold：`MergeState` 只从 base 建一次，`applyContribution` 先校验再整份预检冲突再落表（坏贡献不留半截键）；`mergeMessages` / `mergeMessagesSkipping` 共用这一条实现，O(N² × 键数) → 一遍扫过 |
| ADR-0404 | `packages/shared/src/lib/{site-host.ts,__tests__/site-host.test.ts}`、`packages/shared/scripts/barrels.mjs`、`packages/core/src/{shared/api/host/diy-recon/diy-recon.ts,modules/panels/model/diy-record/{diy-record-text,diy-record}.ts,modules/panels/model/diy-browser/diy-browser-tools.ts,app/layouts/market/registry/registry-options.ts}` | 站点主机归一收进 shared `lib/site-host`：`domainOfUrl`（去 www、无端口）作比较键，`hostOfUrl`（带端口、保留 www）作展示 / 同站匹配；删四处本地 `hostOf` / `domainOf` |
| ADR-0405 | `packages/shared/src/host/supply/market/{market-entry-meta.ts,__tests__/market-entry-meta.test.ts}`、`packages/core/src/shared/api/host/module/installed-package.ts`、`packages/module-tools/src/release/release-changelog.mjs` | 作者署名解析只留 shared `authorPartsOf` / `authorTextOf` 一份 owner：`authorNameOf` 改取 `authorPartsOf().name`（对象与字符串同解）；删 core `package-author.ts` 与 CLI `manifestAuthor`，已装信息与 release 判空改读 `authorTextOf` |
| ADR-0406 | `packages/shared/src/host/module/{fingerprint.ts,__tests__/fingerprint.test.ts}`、`packages/core/src/shared/api/host/diy/diy-gate-pass.ts`、`packages/module-tools/src/support/stamp.mjs` | 模块源码 / 产物指纹收进 shared `host/module/fingerprint`：一张 `FingerprintRules` 表按 `purpose`（`gate` / `dist`）取源码根、配置、manifest 归一化与产物清单；通行证与构建戳各留一个 purpose 适配器，删两套本地遍历与摘要实现 |
| ADR-0407 | `packages/core/src/modules/panels/model/diy-browser/{browser-result.ts,diy-browser.ts,diy-browser-tools.ts}`、`packages/core/src/modules/panels/model/diy-record/{diy-record.ts,diy-record-open.ts,diy-record-watch.ts}`、`packages/core/src/shared/api/host/workbench/runtime-surface.ts` | 浏览器返回解码收进 `browser-result`：`jsonOf` / `payloadOf` / `tabsOf` 共用一套 stdout + value 解码，tabs 哨兵从 `null` / `-1` / `[]` 统一为 `undefined`；删三处私有 tabs 解包、`WireRead` 与零调用 `browserReadOf` |
| ADR-0408 | `packages/shared/src/lib/{loose-json.ts,__tests__/loose-json.test.ts}`、`packages/shared/scripts/barrels.mjs`、`packages/shared/src/host/ai/port.ts`、`packages/adapter-runtime/src/cli/opencli-wire.ts`、`packages/module-tools/src/{release/release-publish.mjs,support/pack-files.mjs}`、`packages/core/src/modules/panels/model/diy-browser/browser-result.ts` | 宽松 JSON 提取收进 shared `lib/loose-json` 的 `looseJsonOf(text, { fenced, shape })`：内部只调 `parseJsonLoose`；ai port / opencli-wire / release-publish / pack-files / browser-result 五处改调并删本地解析 |
| ADR-0409 | `packages/shared/src/lib/{git-failure.ts,__tests__/git-failure.test.ts,install-outcome.ts}`、`packages/shared/scripts/barrels.mjs`、`packages/core/src/shared/api/host/{git/git-probe.ts,market/market-source-cache.ts}` | git 失败文本分类收进 shared `gitFailureKindOf(text, timedOut)`：`timeout / sandbox / missing-head / missing-ref / auth / denied / not-found / other` 一套词表；探测 / 发现页 / 安装凭证三个面各自映射，删三张重复正则 |
| ADR-0410 | `packages/shared/src/lib/{plan-approval-shape.ts,__tests__/plan-approval-shape.test.ts}`、`packages/shared/src/components/card/{frame/board-module.ts,approval/ApprovalDetail.tsx}`、`packages/module-tools/src/support/approval-plan.mjs`、`packages/shared/scripts/barrels.mjs` | 模块审批面 `approval.plan` 形状收进 shared `APPROVAL_PLAN_FIELD_SHAPES` 一张表（键 / 中文标签 / 标签键 / 是否多行 + 6 行上限 + 占位词）：`ApprovalPlanData` 类型派生，module-tools 判据与 `ApprovalDetail` 渲染读同一表 |
| ADR-0411 | `packages/shared/src/api/{context-ref.ts,__tests__/context-ref.test.ts}`、`packages/core/src/shared/api/{context-chips.ts,host/prompt/context-inject.ts,__tests__/context-ref.test.ts}` | `@工作台:` 引用标记编解码收进 shared `api/context-ref` 一个 module：`decodeLenient` / `decodeStrict` / `scanMarkers` 显式两档；删 `host/unit/context-ref.ts`，宿主注入与客户端 `serializeChipRef` 共用 |
| ADR-0412 | `packages/core/src/kernel/host/unit-registry.ts`、`packages/core/src/modules/panels/model/{tools/tool-descriptor.ts,publish/publish-approval.ts}`、`packages/core/src/app/layouts/rightbar/shell/use-rightbar-presentation.ts` | 跨接缝三对同形接口各归生产方一处：`UnitDeclarationSource`（shared supply）、`PublishPreflightAsk`（tool-descriptor）、`RightbarTrackPresentation`（rightbar-track）；消费侧只 import type 或再导出 |
| ADR-0413 | `packages/core/src/modules/panels/model/diy-browser/{browser-door.ts,diy-browser.ts,diy-browser-tools.ts,diy-page-gate.ts,diy-page.ts,diy-observers.ts}`、`packages/core/src/modules/panels/model/{diy-wiring.ts,diy-record/{diy-record.ts,diy-record-door.ts,diy-record-tools.ts,diy-record-detail-tool.ts,diy-record-prepare-tool.ts}}`、`packages/core/src/modules/panels/model/__tests__/{browser-door.test.ts,diy-record-door.test.ts}` | 浏览器桥判空收进 `browser-door`：`bridgeOn` / `requireBridge` / `noBridgeText` 一道门，六句文案一个模板；11 处判空与 `doorOf` 改传动作词 |
| ADR-0414 | `packages/shared/src/lib/{localized.ts,__tests__/localized.test.ts}`、`packages/shared/scripts/barrels.mjs`、`packages/shared/src/host/{supply/market/{market-index-parse.ts,market-entry-meta.ts},unit/tool/{tool-approval.ts,write-tool.ts}}`、`packages/core/src/{shared/api/host/release/module-version-facts.ts,app/units/unit-titles.ts}` | 本地化文本收进 shared `localized`：`localizedOf(text, { allowString })` 宽松档（对象任一语言 / 可选纯字符串当 zh），`localizedStrictOf` 严格档（两语必填）；市场索引 / 条目元数据 / 版本事实 / 单位标题 / 审批文字同源 |
| ADR-0415 | `packages/adapter-probe/src/self-update/{self-update-signal.ts,__tests__/self-update-signal.test.ts,self-update-runner.ts}` | 自更新信号收尾抽成可注入 `signalRecoveryOf(plan, signal, deps)`：none / cleared(dirty) / cleared / restored / kept 四分支、committed marker 补写与失败兜底、救法文案；runner 只留 process.once 接线 |
| ADR-0416 | `packages/core/src/shared/api/host/{market/{remote-read.ts,npm-packument.ts,market-index-fetch.ts,market-cache-blob.ts,market-doc.ts},__tests__/remote-read.test.ts}` | 市场远端读取收进 `remote-read` 深模块：`httpRead` 统一超时 / HTTP 状态 / 网络分类与 text|json 载荷，`gitFetchWithLockRetry` 统一清 stale lock 重试，`thrownGitProblemOf` 统一 git 抛错分类，`DEFAULT_REMOTE_TIMEOUT_MS` 统一 15s 默认值 |
| ADR-0417 | `packages/core/src/{kernel/client/{store-kit.ts,unit-manifests.ts,__tests__/timers.test.ts},shared/hooks/data/read-request.ts,app/layouts/{sidebar/{sidebar-edition-boot.ts,search/{session-search-session.ts,use-session-search.ts}},env-gate/{preflight-session.ts,boot-gate.ts},workbench-settings/items/config-sync-session.ts,market/{discover-session-types.ts,discover/use-discover.ts,add/{add-module-session-types.ts,use-add-module.ts}}}}` | 计时器接缝统一：`TimerFns` 补可选 interval / now，新增 `IntervalTimerFns` / `ClockTimerFns`，8 个会话类型收成别名；7 处手写浏览器适配器删除，统一用 `browserTimers`（补 setInterval / clearInterval / now） |
| ADR-0418 | `packages/shared/src/contract/{needs.ts,need-rollup.ts,unit/unit-capability.ts,__tests__/needs-rollup.test.ts}`、`packages/adapter-probe/src/probe/probe-verdict.ts`、`packages/core/src/{modules/panels/model/market-transaction/market-dependency.ts,app/layouts/market/market-detail/market-shared-rows.ts,modules/panels/__tests__/market-shared-parity.test.ts}` | Need 严重度排名收进 contract/needs：`NeedStatus` + `NEED_STATUS_RANK`（ok<unchecked<outdated<unsatisfied<missing）+ `worstNeedStatusOf` + `sharedNeedBucketsOf`（按 kind:name 聚合、放手跳过）；probe aggregate、宿主 sharedDependencies、界面 sharedRows 只做投影；补 6 条测试含宿主/界面 parity |
| ADR-0419 | `packages/shared/src/components/card/{frame/card-view-validate.ts,__tests__/card-view-validate.test.ts}` | CardView 嵌套校验全部改为绑定类型的 CheckTable：read / sections / settings / fields / options / load / save / labels / actions 类型多一格即编译报错；修 sections.frame 被误判、select placeholderKey 漏查、save.openWhen 死分支 |
| ADR-0420 | `scripts/arch/rules/single-source.mjs`、`packages/{core,module-tools}/arch/rules/single-source.mjs` | 单一来源架构判据收进共享规则工厂：`homeRootOnlyInShared` / `dshSurfaceFromShared` 走 kit `structureLineRule`，环境变量 / 宿主 import / semver / 回退常量差异改成显式选项；module-tools 自写 scan 删除，S87 也改走 kit |
| ADR-0421 | `packages/shared/src/host/data/data-root.ts` 及 shared / core / adapter-probe / module-tools 各消费方 | 工作台根目录表收进 data-root：新增 diagnostics / artifacts / releases / locks / workshop / seedLog / bin / versions / marketIndex / browserState / runtimeRoot 具名访问器；各包删除 `join(workbenchRoot(), …)` 字面量拼接，`workshopPathsOf` / `marketSourcePathsOf` 退成表投影 |
| ADR-0422 | `packages/shared/src/contract/{protocol/bundle-install.ts,__tests__/bundle-application.test.ts}`、`packages/shared/src/host/profile/bundle-manager.ts` | 协议词表改 const 元组并由 typeof 派生类型：BUNDLE_INSPECT_PROBLEMS / SPEC_KINDS / APPLICATIONS / CHANGE_STAGES / FAILURE_KINDS / CANCELLATIONS / VERSION_PROBLEMS / UPDATE_STEPS；bundle-manager 删 8 张手抄数组改 import，恢复 not-a-module-or-plugin / module-builtin-missing 两个拒绝原因 |
| ADR-0423 | `packages/module-tools/src/market/market-index.mjs` | updateMarketIndex 拆成 resumedUpdateOf / artifactSourceOf / publishSourceFor / writeIndexEntryOf / verifyUpdatedIndexOf，主函数只留流程编排；返回形状、phase 名与错误 envelope 不变 |
| ADR-0424 | `packages/shared/src/contract/guards.ts` | 新增 rawText / textOrUndefined / looseRecordOf / stringsOf / nonEmptyStringsOf，17 个文件的本地副本收口为导入；wireTextOf / manifestStringsOf 保留但显式命名 |
| ADR-0425 | `packages/shared/src/api/dsh.ts` | dsh 宿主服务句柄表补齐 DshLlm / DshLlmStreamChunk / DshSystemPrompt / DshToolRegistryView / DshDefaultModel / DshAttachmentStore，消费方去影子 interface 与 as unknown as |
| ADR-0426 | `packages/core/src/app/layouts/market/market-sections/market-section.tsx` | 市场右栏 MarketSection / MarketLine / MarketRowControls 改收 MarketViewCommon / MarketSectionSpec / 行 view 对象，props 收至 2~3 格 |
| ADR-0427 | `packages/core/src/app/layouts/market/market-rightbar.module.css` | 市场页 CSS 改名 market-shared 只留真共享类，31 个右栏专用类搬回 rightbar 组件直接引用 |
| ADR-0428 | `packages/shared/src/host/supply/market/index-workspace.ts`、`packages/module-tools/src/market/market-index-transaction.mjs` | 市场索引 git 写事务收进 shared 唯一 owner：`IndexGitSync` + 可注入错误工厂，`openIndexWorkspace` / `syncIndexWorkspace` / `pushIndexCommit` / `verifyIndexPushed` / `remoteHeadOf` / `forgetIndexedVersion` 同源；本地路径校验、分支切换、脏检查文案、`git add -A`、克隆 sandbox 分类统一，module-tools 只做 exec 适配与错误翻译 |
| ADR-0429 | `packages/shared/src/host/profile/local-subdep.ts` | `allowLocalSubdep` 改走 `writeTextFileAsync`：建父目录、保权限位、原子替换，shared 不再有绕过 `fs-write.ts` 的生产写盘 |
| ADR-0430 | `packages/shared/src/host/supply/install/preflight.ts`、`packages/adapter-probe/src/preflight/*`、`runtime/bridge-report.ts` | preflight 类型词表只由 shared 声明：adapter-probe 删除本地重复词表，`CliRepairGuidance` / `CliRepairStepPatch.status` 用 `Exclude` 派生，`PreflightBridgeIssue` 收紧为 `BridgeIssue` 联合 |
| ADR-0431 | `packages/shared/src/contract/guards.ts`、`packages/adapter-runtime/src/browser/page-value.ts`、`src/data/result.ts`、`packages/module-tools/src/checks/seam.mjs` | 值守卫收进 shared guards：新增宽松 `looseRecordOrUndefined` 给 adapter-runtime 两处沿用旧语义，seam 检查改导入严格 `isRecord`，三份本地副本删除 |
| ADR-0432 | `packages/core/src/modules/panels/model/diy-record/diy-record-page-protocol.ts`、`diy-record-scripts.ts`、`diy-record-read-scripts.ts` | 录制 STOP 回执复用 `RECORD_PAGE_FIELDS` 表达式，清理窗口键只留 `clearWindowKeysSnippet()` 一个生成器，测试断言同源 |
| ADR-0433 | `packages/core/src/shared/api/host/unit/notice.ts`、`unit/intent-act.ts`、`diy/diy-debug-act.ts`、`diy-recon/diy-record-act.ts` | 通知投递收进 unit/notice 单一 owner；`intentActOf` 统一 DIY 调试/录制意图管道，两个 action 只保留 spec |
| ADR-0434 | `packages/core/src/app/host/effects.ts`、`shared/api/host/host/boot-theme-guard.ts`、`shared/api/host/tool/tool-result-effects.ts`、`scripts/selfcheck/checks/wiring.mjs` | 宿主 effect 走 `HOST_EFFECTS` 装配表（统一 ctx.effect），接回 `registerBootThemeGuard`；wiring selfcheck 守卫 shared/api/host 的 register*/install* 必须在装配根引用 |
| ADR-0435 | `packages/adapter-probe/src/self-update/self-update-step-runners.ts`、`version/version-dir.ts` | 自更新 install 步复用 `installVersionDir` 唯一重试序列（transient 重试 + 清 node_modules 重装），删除手写重装分支 |
| ADR-0436 | `packages/shared/src/lib/install-spec-source.ts`、`market-activity-outcome.ts`、`market-snapshot-source.ts`、`market-route.ts`、`add-module-text.ts` | 安装规格→包名统一由 shared `installSpecPackageOf` 派生，四处出口改调 |
| ADR-0437 | `shared/src/contract/workbench-contract.ts`、`core/.../diy/diy-units.ts`、`diy-record-tab.ts`、`market-row-types.ts`、`diy-record-open.ts`、`shared/src/host/data/recipe-wire.ts`、`panel-state-report.ts` | 七对跨接缝同形接口各留单一 owner，另一侧 type 别名/交叉派生，旧名保持 |
| ADR-0438 | `packages/core/src/app/layouts/market/**`（迁入 rightbar 市场目录与共用件）、`arch.config.mjs`、`scripts/selfcheck/checks/wiring.mjs` | 市场界面归单一 market owner module；rightbar 只留 shell/挂载并单向依赖 market；selfcheck 守卫反向依赖 |
| ADR-0439 | `packages/core/src/modules/panels/model/diy/diy-report-*.ts`、`diy-report.ts` | DIY 报告按输出拆成同步提示 / 健康 / 面板 / 模块状态与清单 / 发布五个模块，入口只做显式 re-export |
| ADR-0440 | `packages/module-tools/src/release/release-plan.mjs` | `releasePlanOf` 拆出命名决策（resumeCheck/early/manifest/changes/steps/planOf），对外仍只有一个计划入口 |
| ADR-0441 | `packages/shared/src/host/supply/release/release-options.ts`、`release-probe.ts`、`port-types.ts`、`packages/adapter-probe/src/probe/release-port.ts` | 发布探针 options 收进单一 owner：公开键与内部键两段，port-types 与 adapter-probe 签名派生，probeRelease 补齐 check |
| ADR-0442 | `packages/core/src/modules/panels/model/market-transaction/market-pending-builds.ts`、`market-service-core.ts`、`market-service-bundles.ts`、`market-service-units.ts`、`market-service-workbench.ts`、`market-routes/market-route.ts`、`publish/plugin-actions.ts` | 构建批准目录收进 `BuildApproval` / `approvalDirsOf` 单一 owner，createMarketCore 装配一次；`policyDirOf` 复用 shared `installTargets` 删除本地正则 |
| ADR-0443 | `packages/core/src/modules/panels/model/diy/diy-tools.ts`、`model/tools/tool-surface.ts` | DIY 工具改按具名槽（inspect / recon / manage）取 descriptor，删除按数组下标切片；测试锁每个 descriptor 恰好一次 |
| ADR-0444 | `packages/core/src/modules/panels/model/tools/tool-surface.ts`、`tool-descriptor.ts`、相关测试 | 删除 bindDescriptor 强转与 PanelsToolRuntimeDeps 死类型；registerPanelsToolFamilies 并入 registerPanelsToolSurface 可选族过滤；diy 分槽统一走具名槽 |
| ADR-0445 | `packages/shared/src/host/flow/cursor.ts`、`check.ts`、`types.ts` | flow 横切字段词表由 as const 元组派生，`FLOW_SHAPE_FIELDS` 改真值表；`FlowStepPolicy` 片段接口供步骤与校验共用 |
| ADR-0446 | `packages/shared/src/host/platform/ops/shell-text.ts`、`index-workspace-base.ts`、`pack-files.mjs`、`diy-build.ts`、`market-source-cache.ts` | 输出截尾统一走 `outputTailOf(text, options)` 单一参数表：行数、连接符、裁剪范围与是否去空行显式声明；`tailLines` 与五处局部 tail helper 均委托同一实现 |
| ADR-0447 | `packages/shared/src/host/runtime/http.ts` | POST 通道统一走 `registerJsonChannel` 请求壳：方法检查、有界读体、JSON 解析、413/400 错误码与文案一处实现；provision 与 prefs/actions/panel-state/diy 通道共用，读通道共用失败体组装 |
| ADR-0448 | `packages/shared/src/host/supply/install/pnpm-lock.ts`、`workbench-links.ts` | pnpm-lock 的 importers 读写共用 YAML AST（`parseDocument` + 节点 range 原位替换/插入/删除），删除 14 个缩进行扫描 helper；对外 `reconcileWorkbenchLinks` / `generationAlignedProblems` 不变，legacy 锁沿用同模块遍历标量 |
| ADR-0449 | `packages/shared/src/lib/lifetime.ts`（唯一 owner）、`packages/core/src/kernel/client/store-kit.ts`（re-export）、core 与 shared 生产源各生命周期工厂 | `createLifetime()` 归 shared：`disposed`、`started`、`startOnce`、`onDispose`、`latest` / `invalidateLatest` 最新票、逆序幂等 `dispose`；core / shared 生产源删手写 disposed / started / stopped 与 generation / operation 序号，统一走 lifetime；selfcheck `lifecycle-owner` 禁止回流手写旗标 |
| ADR-0461 | `packages/shared/src/contract/readers/data.ts`、`host/adapters/adapter-shape.ts`、`adapter-set.ts`、`adapter-runtime/src/data/types.ts`、`host/unit/face/unit-data.ts`、`adapters-chrome-mcp/src/data-reader.ts` | 宿主要求 `DataReader` 只剩 `read` + `plan`（`dispose` 可选）；配方 / 写四法收进 `adapter-runtime` 的 `RuntimeDataReader` 与模块数据端口 `UnitDataReader`；`AdapterSet` 协议升 v3，`SUPPORTED = [2, 3]`，v2 兼容窗按旧六法校验并在 1.9.0 后关闭；缺 DataReader 文案与缺省实现只有一份 |
| ADR-0462 | `packages/shared/scripts/host-internal-domains.mjs`、`packages/shared/scripts/barrels.mjs`、`packages/shared/src/host-internal/*`、`packages/shared/src/lib/dsh-client.ts` | 删除 `host-internal/base` 全量桶，按概念拆成显式具名入口；名字表只登记 workspace 实际引用的 238 个导出，`barrels --check` 拒绝零引用死导出与漏登记；`DshClientContext` 显式固定客户端 `sessions: ISessions` 与 `get` 重载 |
| ADR-0450 | `packages/core/src/app/layouts/market/market/market-live-refresh.ts`、`hooks/use-market-live-refresh.ts`、`market/market-scene.ts` | 市场实时刷新去掉页面里 300ms journalTick 与 1500ms snapshot 两条常驻 `setInterval`：事实事件继续经 `MARKET_FACT` / `MARKET_JOURNAL_FACT` 驱动已订阅的 store；活动任务（`pending`）且页面可见时才由 `createMarketLiveRefresh` 用 `TimerSlot` 慢轮询 1500ms 兜底，隐藏或空闲即停 |
| ADR-0451 | `packages/core/src/app/layouts/sidebar/footer/long-task-footer.ts`、`footer/LongTaskFooterAction.tsx` | 长任务页脚规则从 303 行 `h()` 拆进深模块：`footerModelOf(rows, filter)` 负责点态 / 分组 / 组内排序 / 筛选；`seenDwellOf({ clock, dwellMs, onSeen })` 控制器接管可见集、1500ms 停留与清理；组件只映射 model 并复用 `longTaskActionProps` |
| ADR-0452 | `packages/shared/src/components/form/field/SelectField.tsx` | `SelectField` 的 35 个 props 收成有名字的行为组（data / search / open / loading / menu / look / frame），分组接口随 `SelectField.tsx` 公开导出；旧扁平 `SelectFieldProps` 由各组 `extends` 兼容保留，`SelectField` 经 `selectFieldConfigOf` 归一成默认值已填的 `SelectFieldConfig` 后交给 `SelectFieldView` |
| ADR-0453 | `packages/core/src/shared/api/host/runtime/host-runtime.ts`、`app/host.ts`、`app/host/*`、`shared/api/host/{diag,diy,diy-recon,unit,git,release,host}/**`、`app/layouts/client-runtime.ts`、`app/layouts/client-teardown.ts`、`shared/hooks/runtime/{entry-report,boot-ok,capability-store,write-session,locale-text}.ts`、`shared/hooks/data/use-api-resource.ts`、`shared/api/context-chips.ts`、`app/layouts/market/**`、`modules/panels/model/market-transaction/market-remove.ts`、`packages/adapter-supply/src/package-route.ts`、`packages/adapter-probe/src/ports/supply-port.ts` | 模块级单例收进运行时对象：宿主 `createHostRuntime` 经 `hostRuntimeOf(ctx)` 聚合 diag / held notices / git-probe / 发布日志与预检缓存，`installHostRuntime` 在 app/host 装配并随 ctx 卸载 dispose；浏览器 11 处模块级状态改 `createXxxRuntime()` + `installXxxRuntime()` 挂进 `ClientRuntime`，删除全部测试专用 `reset*`，测试每次安装新现场 |
| ADR-0454 | `packages/shared/src/host/runtime/wait.ts`、`packages/shared/src/host-internal/runtime.ts`、`adapter-probe/src/self-update/**`、`adapter-probe/src/install/install-retry.ts`、`adapter-probe/src/runtime/browser-wake.ts`、`adapter-runtime/src/browser/browser-command.ts`、`packages/shared/src/host/{flow,supply,workshop,unit}/**`、`packages/core/src/modules/panels/model/{market-transaction,diy-record}/**`、`packages/core/src/shared/api/host/host/host-lease.ts` | 宿主等待与 deadline 轮询收进 shared `wait.ts`：`sleep(ms, { signal? })` 与 `pollUntil(check, { waitMs, pollMs, now?, sleep?, signal? })` 统一到点/中止/deadline 语义；十余份局部 sleep 与等待循环改调共享实现，自更新的 ISO 钟与注入 sleep 经 options 透传 |
| ADR-0455 | `packages/shared/src/host/runtime/dir-lock.ts`、`outcome.ts`、`host/runtime/lease.ts`、`host/workshop/workshop-lock.ts`、`host/workshop/workshop-util.ts`、`packages/adapter-runtime/src/browser/extension.ts`（删 `foundation/lock.ts`）、`packages/adapter-probe/src/toolchain/{toolchain-lock,toolchain}.ts`、`scripts/gates/rules/workbench-graph.mjs` | 五份目录锁实现收进 shared `dir-lock`：同步/异步 `withDirLockSync` / `withDirLock` 统一等锁、缺失宽限、争用判断、skip/reclaim 与 deadline 语义；`outcomeOf` 抽到 `runtime/outcome.ts`；工坊锁保留 legacy 读取做薄 adapter，`ensureToolchain` 锁冲突不再吞错 |
| ADR-0456 | `packages/shared/src/lib/timers.ts`、`host/runtime/timers.ts`、`testing/timers.ts`、`packages/core/src/kernel/client/store-kit.ts`、core/adapter/shared 生产源码 37 处裸调计时器文件 | 计时器接缝收进共享 `timers`：`TimerFns` / `IntervalTimerFns` / `ClockTimerFns` / `systemTimers` / `TimerSlot` 唯一 owner，store-kit 保留 `browserTimers` re-export；宿主经 host-internal runtime 取 `systemTimers`，控制器入参可注入时钟（复制反馈 / 重试排期 / 停止钮 / 工坊心跳），测试注入 `createManualTimers` 替代全局 fake timers |
| ADR-0457 | `packages/core/src/shared/api/host/publish/{publish-version,publish-gaps,publish-identity,publish-readiness}.ts`、`packages/core/arch.config.mjs`、`modules/panels/{index.ts,model/publish/publish-approval.ts,model/publish/publish-preflight.ts,model/diy/diy-publish.ts,model/diy/diy-report-publish-report.ts}` | 发布就绪三概念拆文件：`publish-version`（版本决策 / 市场来源与目标）、`publish-gaps`（缺口 / 验收 / 更新日志）、`publish-identity`（清单事实与作者推断）各自成为直取入口，`publish-readiness` 留作薄聚合；删除 S16 豁免，消费者改按概念 import，测试按概念拆四文件 + 共用夹具 |
| ADR-0458 | `packages/core/src/modules/panels/model/market-transaction/**`、`model/market-wiring.ts`、`model/publish/plugin-actions.ts`、`arch.config.mjs`、`docs/agents/dsh-upstream-gaps.md` | 市场事务微模块收拢：40 个 `.ts` 合到 21 个，按动作并入 `market-install-finish` / `market-install-error` / `market-entry` / `market-install-run` / `market-needs-run` / `market-verify` / `market-workbench-update` / `market-remove` / `market-update-bundle` / `market-service-domains` 与 `market-wiring`；`PluginKept` / 插件结果类型归 `market-types` 解开与 `plugin-actions` 的依赖环 |
| ADR-0463 | `packages/shared/src/lib/market-shared-target.ts`、`packages/shared/scripts/host-internal-domains.mjs`、`packages/core/src/modules/panels/model/market-transaction/market-snapshot-source.ts`、`packages/core/src/app/layouts/market/**`（`market-display.ts`、`market-target-display.ts`、`discover-rows.tsx`、`market-action-text.ts`、`market-target.ts`、`market-latest-activity.ts`、`market-terminal.ts`） | spec 目标指向的包名收进 shared `specPackageOfTarget` 唯一出口；`activitiesOf` / `applySpecAlias` / `applySpecBackfill` / `installingEntryOf` / `specNameOf` 改精确比较，新增 `specTargetOwnedBy` 与 `newestEntryOf`，删除 `newestSpecEntryOf` 薄封装；`installSpecPackageOf` 清出 `host-internal/supply` 名字表 |
| ADR-0464 | `packages/core/src/app/layouts/market/market-state/market-settle-hold.ts`、`packages/core/scripts/selfcheck/checks/timers-seam.mjs`、`packages/core/scripts/selfcheck/index.mjs`、`packages/shared/src/testing/timers.ts` | `useSelfUpdateBusyRefresh` 增加可注入 `timers` 入参（默认 `systemTimers`）；新增 selfcheck 判据 `timers-seam`：生产源码的 `window` / `globalThis` 计时器只许出现在 shared `timers` owner；`createManualTimers` 周期任务保持句柄稳定 |
| ADR-0465 | `packages/core/src/modules/panels/model/diy/diy-unit-param.ts`、`diy-tools.ts`、`diy-build.ts`、`diy-gate.ts`、`diy-publish.ts`、`packages/core/arch.config.mjs` | DIY 工具的 `unit` 参数与解析提示收进 `diy-unit-param` 唯一 owner（`UNIT_PARAMETER` / `UNIT_PARAMETERS` / `unitParseOf`），show / install / build / gate / publish 共用；拆掉 `unitToolOf` 包装；`src/modules/panels/model/diy/**` 登记 S27 例外 |
| ADR-0466 | `packages/shared/src/contract/protocol/bundle-install.ts`、`packages/shared/src/host/supply/install/{installed-module,reinstall-record}.ts`、`packages/shared/src/lib/market-source-capabilities.ts`、`packages/shared/src/host/diy/diy-record.ts`、`packages/core/src/app/layouts/market/{add/add-module-flow.ts,discover/discover-view.ts,market/workbench-check.ts,market/module-versions-tickets.ts,market-detail/market-add-task-types.ts}`、`packages/core/src/modules/panels/model/{market-transaction/market-types.ts,publish/plugin-actions.ts,diy-record/diy-record-materials.ts,diy/diy-gate.ts}`、`packages/core/src/shared/api/host/diy/diy-gate-pass.ts` | 九对同形接口归并到各自 owner：`UnreadableModule` / `SelfUpdateReinstallState` / `BundleRemovePayload` 归 contract、`MarketAddTaskPhase` / `SupplyInstallOptions` / `GatePassScope` 归 core owner、`MarketSourceDisplayState` 走 shared 公开面、`RecordExpect` 走 `host-internal/diy`、`VersionsCheck` 归 `module-versions-tickets`；另一侧改为 `export type` 别名，旧名旧路径保持，`workbench-check` 的私有 `CheckState` 直接删除 |
| ADR-0467 | `packages/core/src/app/layouts/market/market-rows/{market-pending-rows.ts,market-display.ts}`、`packages/core/src/app/layouts/market/market-state/{market-action-runtime.ts,market-settle-hold.ts}` | `Pending` 的 requestIds 归一收进 `pendingRequestIdsOf`：`requestIds` 非空优先，否则回退单条 `requestId`，否则空数组；`pendingIdsOf` / `market-settle-hold` 清理 / `pendingSupersedesEntry` 三处改调 |
| ADR-0468 | `packages/shared/src/lib/log-line.ts` | `[dsh-workbench]` 日志前缀唯一 owner：`LOG_PREFIX` / `logLineOf` / `HostLog` 接口与 `hostLogOf(source)`；只在 owner 加一次前缀，去手写与双前缀 |
| ADR-0469 | `packages/shared/src/contract/**`、`packages/shared/src/host/**`、`packages/core/src/**`（各归并对的 owner） | 同形接口第五波 22 对归并：owner 侧保留唯一定义，另一侧改 `export type` 别名且旧名旧路径保留；4 组同形不同物明确不并 |
| ADR-0470 | `packages/shared/src/lib/output-tail.ts` | 输出截尾规则唯一 owner `outputTailOf` / `tailLines` / `OutputTailOptions`；`shell-text.ts` 原路径 re-export，40 处手写与 module-tools 自检 29 处改走它；selfcheck `output-tail` 禁回流 |
| ADR-0471 | `packages/core/scripts/selfcheck/checks/seam-intent.mjs` | 宿主时钟接缝扫描覆盖面扩到 `kernel/host`、`app/host`、`modules/*/model`；`TIME_PAGE_SCRIPTS` 页脚本白名单与 `timeEntryHitOf` 唯一判定入口 |
| ADR-0472 | `packages/shared/src/host/runtime/wait.ts` | `deadlineOf` 与可注入 `timers` / `signal` 的 `sleep` / `pollUntil`；自更新预检、工坊会话、DIY 预设三处手写 deadline 重试改走它 |
| ADR-0473 | `packages/shared/src/contract/needs.ts` | `needBehindOf(status)` 唯一判定（`outdated` / `unsatisfied`）；`market-row-verdict` 落后依赖改走它 |
| ADR-0474 | `packages/shared/src/lib/lifetime.ts` | 最新票序号唯一 owner `LatestTicketSequence` / `createLatestTicketSequence`；`createLifetime` 与 core 三处消费方共用，删 core 第二份 `createLatestTickets` |
| ADR-0475 | `packages/shared/src/host/profile/pnpm-command.ts` | `DSH_WB_PNPM` 覆盖值读法与 pnpm 命令拼法唯一 owner（`pnpmInvocationOf` 等）；安装、探测、恢复与种子脚本共用，卸载依赖也认覆盖值 |
| ADR-0476 | `packages/shared/src/host/runtime/version/core-peer.ts` | core peer 兼容判定唯一 owner：`corePeerOfManifest` / `corePeerCompatOf` / `corePeerVerdictOf`；发现页删本地 `compatOf` 与手读键 |
| ADR-0477 | `packages/shared/src/contract/guards.ts`、`packages/core/src/modules/panels/model/approval/approval-args.ts` | 值守卫唯一 owner（`isRecord` / `asRecord` / `recordOf` / `looseRecordOf` / `looseRecordOrUndefined`）；本地副本删除，`approval-args.ts` 叶子 owner 解 `argsOf` 依赖环；selfcheck `value-guards` 禁回流 |
| ADR-0478 | `packages/shared/src/host/profile/profile-inventory.ts` | profile `package.json` 依赖表唯一 reader `profileManifestOf`；自更新 `self-update-prune` / `version-dir` 两处漏网改走它 |
| ADR-0479 | `packages/shared/src/host/runtime/diag/diag-sink.ts` | 诊断记录 UTC 日分区键 `diagDayOf` 唯一 owner；诊断路由与 `diag-tool` 改走它并统一时钟源 |
| ADR-0480 | `packages/shared/src/host/diy/hold-refusal.ts` | 调试 / 录制持有拒绝判定唯一 owner（`holdBeginRefusalOf` / `holdAccessRefusalOf` / `debugRefusalOf`）；页面门禁 `pageGateOf` 改调 `debugRefusalOf` |
| ADR-0481 | `packages/shared/src/contract/long-task/tree.ts`、`packages/core/src/app/layouts/sidebar/footer/long-task-state.ts` | 状态点档位以上游 `StateDotState` 为源：浏览器侧直接引用或 `Extract` 派生，contract 的 `LongTaskDot` 由 core 类型约束对齐 |
| ADR-0482 | `packages/shared/src/contract/protocol/platform.ts` | `Deployment`（web / desktop）唯一联合；`deploymentOf` 与 `GateDeployment` 改别名或直接引用 |
| ADR-0483 | `packages/shared/src/host/runtime/fs/read-json.ts` | JSON 文件读取唯一 owner：`readJsonValue`（任意 JSON 值，缺失 / 坏 JSON 回 undefined）与 `readJsonObject`（仅非 null 对象）；工坊、DIY 模块与 adapter-runtime 改走它 |
| ADR-0484 | `packages/shared/src/contract/protocol/preflight.ts`、`preflight-wake.ts` | `preflight.json` 路径规约唯一 owner `preflightSnapshotPathOf` / `preflightEvidencePathOf`；`EXTENSIONS_URL` 与 `PAGE_PROBE` 健康路由同源，写方 / 读方 / UI 共用 |
| ADR-0485 | `packages/shared/src/contract/readme.ts` | README 四节标题契约 `README_SECTION_HEADINGS` 唯一 owner；core flow `readme-sections` 删本地 `SECTION_LABELS` 改引 |
| ADR-0486 | `packages/shared/src/contract/guards.ts`、`packages/core/scripts/selfcheck/checks/message-of.mjs` | 错误文案三档具名 helper `messageOf` / `errorReasonOf` / `errorMessageOf`；module-tools 27 处与 core / shared 8 处副本收敛；`messageOf` 扫描扩到 `.mjs` 与 if 形态 |
| ADR-0487 | `packages/shared/src/lib/lifetime.ts` | 新增一次性守卫 `onceOf` / `OnceGate`；`flow/open` 与 `run-log` 的 `finished` 改走它；selfcheck `lifecycle-owner` 改 AST 扫 `closed` / `finished` / `alive` 并校验豁免 |
| ADR-0488 | `packages/shared/src/lib/git-failure.ts` | git 失败分类唯一 owner `gitFailureKindOf`；`market-source-cache` 的 `missingGitText` 与 `index-workspace-base` 的 `sandboxOf` 改走分类器 |
| ADR-0489 | `packages/core/scripts/selfcheck/lib.mjs`、`checks/lifecycle-owner.mjs`、`checks/platform.mjs`、`checks/test-path-literals.mjs` | 统一豁免形状 `{ file, binding, why }` 与 `staleExemptionsOf` / `exemptionProblemsOf`；各 selfcheck 豁免表改共同形状并校验真实命中，删失效豁免 |
| ADR-0490 | `packages/core/src/modules/panels/model/diy/diy-unit-param.ts` | unit / id 模块标识参数族唯一 owner：命名 schema 变体（`UNIT_REQUIRED` / `UNIT_OPTIONAL_*` / `UNIT_STEP` / `UNIT_LONG_TASK` / `UNIT_ID_*`）；10 处 schema 与措辞改走它 |
| ADR-0491 | `packages/core/vitest.setup.ts`、`scripts/doc-facts/extra-checks.mjs` | 更正 ARCHITECTURE：vitest 中央 mock 已用 `fakeAdapterSet()`；doc-facts 新增 `vitestSetupFake` 断言防散文再漂 |
| ADR-0492 | `packages/shared/src/host/runtime/time.ts` | UTC 时刻文案唯一 owner `clockOf` / `clockStampOf`；`diy-report` 删 `stampOf`，报告模块直取 shared runtime |
| ADR-0493 | `packages/shared/src/host/schema/json-schema.ts` | `JsonSchemaProblem` 文案唯一 owner `problemSentenceOf`（flow / field 两套 style）；`flow/schema` 与 `ai/schema` 删手写映射与 else 兜底 |
| ADR-0494 | `packages/module-tools/src/market/market-index-rules.mjs`、`packages/core/src/modules/panels/model/publish/publish-claim.ts` | claim 阻塞规则唯一 owner `claimBlockOf` 与 `claimProblemText`；module-tools 发布 / 释放走它，core `publishClaimDenyOf` 改穷尽 switch |
| ADR-0495 | `packages/core/scripts/selfcheck/checks/unused-exports.mjs` | 无引用导出判据 `unusedExportsOf`：5 包 src 导出须在整仓出现超过声明行一次（公开入口豁免）；清理残留导出并防回流 |
| ADR-0496 | `packages/core/src/app/layouts/market/market-rows/market-freshness.ts`、`packages/core/src/shared/hooks/runtime/capability-store.ts` | 进页补探 hook `useProbeOnEnter` 唯一入口；静默强探改为显式 `forceProbe({ silent: true })` 传参，删 store 单比特 `markNextProbeSilent` |
| ADR-0497 | `packages/core/src/app/layouts/market/market/market-header.tsx` | 删除 `SegmentedTabsSm` 过期强转，直接使用上游 `SegmentedTabs` 的 `size="sm"` |
| ADR-0498 | `packages/adapter-runtime/src/cli/opencli-status.ts` | 频道插件版本读取改走同包 `channelVersionOf`，删除本地 `jsonAt` 读法 |
| ADR-0499 | `sidebar-edition.ts`、`step-guidance.ts`、`tool-approval.ts`、`page-probe-types.ts`、`presentation.ts`、`market-runtime.ts`、`write-result.ts`、`extension-source.ts` 等各自既有 owner | 散落同体与同句收进各自 owner：有序 id 比较复用 `sameSeatOrder`，补丁路径、步骤指引、审批文本、计划 origin、干预正文、二进制安装、失败兜底句、页面门禁占用句、执行缝文案、扩展目录吞错、旧插件升级日志、pnpm 缺失警告与 AI 缺 schema 句各留一处 |
| ADR-0500 | `packages/shared/src/host/adapters/extension-source.ts` | 扩展 manifest 文件名 `EXTENSION_MANIFEST_FILE` 与版本读取 `extensionManifestVersionOf` 唯一出口；adapter-runtime 拷贝与 adapter-probe 预检共用 |
| ADR-0501 | `packages/shared/src/contract/facts.ts` | `factOfRoute` 改用协议路由常量 `MARKET_SNAPSHOT_ROUTE` / `MARKET_JOURNAL_ROUTE`，不再手写路由字面量；契约测试锁双映射 |
| ADR-0502 | `packages/core/src/app/layouts/market/market-rows/market-row-finalize.ts`、`market-workbench-row.ts` | `MarketRow` 增加 `notice?: MarketNotice`；行信号按 `seed.notice` 枚举判定，`decisionFieldsOf` 同时产出 `notice` 与 `noticeKey` |
| ADR-0503 | `packages/core/src/shared/api/host/diy/diy-artifacts.ts`、`packages/core/src/shared/api/host/diy-recon/diy-release-staging.ts` | 工作区路径键统一走 shared `workspaceKey`：artifacts 目录、staging 工作区段与发布锁工作区段改调；staging unit / target 段保留自身 `keyOf` |
| ADR-0504 | `tests/e2e/lib/verify.ts` | e2e 公共 `waitSettled` / `watchToast` / `toastHits` / `dismissWelcome` 唯一实现；终态词表 import shared `TERMINAL_STATUSES`，删两处私有副本 |
| ADR-0505 | `packages/shared/src/lib/market-shared-target.ts` | shared 目标拆解唯一出口：`DEPENDENCY_KINDS` / `DependencyKind` / `parseDependencyId` / `sharedPartsOfTarget` / `targetNameOf`；失败卡 `depSettledOf` 与 `failureFactOf` 改调并删本地手拆 |
| ADR-0506 | `packages/core/vitest.setup.ts` | `withFallback` 遍历 `Object.keys(fallback)` 回填缺失端口，删手抄的 6 个端口名 |
