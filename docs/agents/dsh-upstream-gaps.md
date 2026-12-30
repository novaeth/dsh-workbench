# dsh 升级关注：已知缺陷与本地补丁

记录会影响工作台的 dsh 行为、我们按它做的本地补丁，以及升级 dsh 时要重新确认的点。只写公开信息：不写内部主机名、私有源地址、个人路径或凭据。

**基线（2026-12-30）**：dsh `0.4.1-alpha.1`，`@deepseek-ai/dsh-plugin-manager` `0.4.1-alpha.1`，`@dsh-workbench/core` `1.8.1`。cordis 系依赖随 dsh 抬到 `4.3.1-alpha.1` / `1.3.1-alpha.1` / `1.4.1-alpha.1`。

**2026-12-30 复核（dsh 0.4.1-alpha.1）**：`dsh-plugin-manager` 只改了 Cordis 包别名保护（`cordisPackageAlias`）、`fiber.isDisposed` 判定与 `@deepseek-ai/dsh-llm/types` 声明，U1/U2/U3 的 `removeBundle`、`installedFrom`、`registryPlan`、`minimumReleaseAge` 与自更新接口均无变化，三项本地补丁继续保留。U4：`ui-sidebar-right` 只支持分屏（`data-sidebar-right-split` 与样式），会话/主面板切换时的自动同步逻辑未变，继续用右栏轨道守护。U5：`ui-sidebar` 只把滚动条静默态改挂到滚动容器的 `data-sidebar-scrollbar-quiet` 并把 Windows 标题栏样式改为组件类，声明面未变；`ui-workspace` 新增安装目录内添加工作区的确认弹窗与 `workspace/installation-directory` 错误，`workspace.delete` provider/动作 id、删除确认框与搜索/添加快捷键挂载面未变。U6：`dsh-client-ui-plugin-manager` 只改详情页描边 `corner-shape`，插件页主面板与安装落地行为未变，保留 `releaseGate`。另：自定义左栏已按 [sidebar-parity.md](sidebar-parity.md) 对齐安装目录确认，剩余上游私有状态缺口见 U5。

**2026-12-30 指南适配（dsh 0.4.1-alpha.1）**：`workspace-installation-directory`：自定义左栏直接调用 `ctx.workspaces.create`，现捕获 `WorkspaceCreateError` 的 `workspace/installation-directory`，弹出确认（仍要添加 / 重新选择 / 关闭），确认后带 `acceptInstallationDirectory: true` 重发，选重新选择则重开系统目录选择（[sidebar-controller.ts](../../packages/core/src/app/layouts/sidebar/sidebar-controller.ts)、[workspace-intake.ts](../../packages/core/src/app/layouts/sidebar/workspace-state/workspace-intake.ts)、[Sidebar.tsx](../../packages/core/src/app/layouts/sidebar/Sidebar.tsx)、[WorkspaceInstallationDialog.tsx](../../packages/core/src/app/layouts/sidebar/workspace/WorkspaceInstallationDialog.tsx)）。`agent-preset-select`：工作台经客户端 `remote.agentPresets.select` 切换工坊会话，不调用 Host 的 `recompose`。`session-modes`：`cordis.patch.yml` 不覆盖 `preset-cordis`，无自定义 Web 组合预设；工作台的 DIY 模式继承随官方调整：默认来源改用 `ptc`，下拉文案键改用 `presetAgentName`、移除已删除的 `presetCordis*`/`presetPtc*`，内置名表改为智能体模式 / 传统模式，旧 `cordis` 被上游规范化为 `standard` 时按声明里的实际 id 取名，自定义 `cordis` 不再被特殊屏蔽；官方「启用聊天模式 / 启用传统模式」开关只影响官方选择器（隐藏与 legacy 模式仍可按 id 选择），DIY 来源仍列出全部已声明且带齐锚点的模式。自动回退只考虑官方当前可派（在 `remoteExportList` 的 `presets` 里）且带齐锚点的模式；被开关关掉的 legacy 模式不算自动兜底，但用户显式选它作来源仍按 ID 可用。默认 `ptc` 被配置关掉时（如本地 dev 的 `dev-preset.yml`），启动时回退到另一个可派可用模式；该 dev 补丁同时显式写了 `legacyEnabled: true`，以保留它原本「新会话默认传统模式」的意图。启动检查把「官方没有任何已启用且可用的基础模式」单列为 `no-base-mode`（诊断码 `PREFLIGHT_DIY_NO_BASE_MODE`），提示启用模式而不是让人重装工作台。`inbox-admitting-projection`：不构造 `SessionSnapshot` 夹具，也不自定义 `conversation.chat.flow`。`sidebar-text-preview` / `browser-binary-results`：无自定义客户端插件列表、无 workspace files RPC 或自定义文档预览。`cordis-bail-result` / `cordis-fiber-error` / `cordis-fiber-liveness` / `cordis-fiber-signal`：没有 bail/serial 监听器、`CordisError`/`isBailed`/`fiber.uid`/`runtime.fibers` 或持久 signal 用法。`file-creation-mode`：不使用 `ctx.fs.writeText` / `writeBytes`（仓内自有 fs-write）。其余指南（`deepseek-credential-sources`、`local-shell-providers`、`schedule-cleanup`、`auto-review-response-review`、`cua-preset-tools`、`pi-ai-1-12-model-catalog`、`llm-type-map-declarations`、`new-text-file-permissions`）：不涉及对应接口或仅为行为变化。

**Desktop fixture（2026-12-30）**：fixture 改钉官方 develop 通道的 `0.4.1-alpha.1` 安装包（macOS arm64 dmg / Windows x64 exe，URL 与 ETag 已按下载响应头核准）；e2e `versions.json` 与侧栏契约快照同步到 `0.4.1-alpha.1`；本机 Desktop 已装 `0.4.1-alpha.1`。latest canary 在 Windows 10 / Windows 11 两腿通过两次，macOS arm64 腿因 hosted runner 容量未抢到未跑；desktop smoke 三平台待 CI 复验。

**2026-12-26 复核（dsh 0.4.0-alpha.2）**：`dsh-plugin-manager` 与 `dsh-client-ui-layout` 源码与 alpha.1 一致，U1/U2/U3 的 `removeBundle`、`installedFrom`、`registryPlan`、`minimumReleaseAge` 与自更新接口均无变化，三项本地补丁继续保留。U4：`ui-sidebar-right` 新增后台打开模式、会话视图保留与多标签能力，但 `rightbar` 仍是 root 级单插槽，会话/主面板切换时的自动 `openRightbar` / `closeRightbar` 同步仍在，没有可停用同步的开关或更合适的官方接入口，继续用右栏轨道守护。U5：`ui-sidebar` 的 `sidebar.workspaces` 多传一个 `collapsed` 属性（声明面未变），`ui-workspace` 的搜索改为流式并换了结果行，`workspace.delete` provider/动作 id 与快捷键挂载面未变，删除确认框与搜索/添加快捷键仍只在官方 `WorkspaceBrowser` 内。U6：`dsh-client-ui-plugin-manager` 仅改 `plugin-reference`，插件页主面板与安装落地行为未变，保留 `releaseGate`。另：本轮按 [sidebar-parity.md](sidebar-parity.md) 对齐了自定义左栏搜索交互（流式、150ms 防抖、清洗、高亮摘要、分页、退避重试、不可用/空态、rail 入口与键位提示；仅保留当前工作区范围与搜索态不隐藏最近组），剩余上游私有状态缺口见 U5。

**2026-12-26 指南适配（dsh 0.4.0-alpha.2）**：`session/search` 移除，左栏搜索改走 `sessions.searchStream`（[client.tsx](../../packages/core/src/app/client.tsx) 透传请求，[use-session-search.ts](../../packages/core/src/app/layouts/sidebar/search/use-session-search.ts) 消费流式帧与分页，`archived: 'exclude'`）；`inputTriggers` 的服务定义迁到 `@deepseek-ai/dsh-client-input-trigger/client`，类型导入与开发依赖已换到该包并去掉旧的 `ui-input-trigger` 依赖。其余指南对照结果：代码不调用 `agentLoop.create`、不注入 `timer`、不写 Conversation 滚动/浮层标记、不使用 workspace files RPC、Forge、PTC 配置、`session-query-sqlite` 的 `openAt`、Team 配置；子代理用 `spawn` 不需 fork 迁移；没有 `workspace/session-stop` 监听器；没有自定义 Web 组合（`client-commands` / `input-trigger` 由标准 `dsh-web-app` 组合带入）；无 CUA 辅助程序构建。

**2026-12-24 复核（dsh 0.4.0-alpha.1）**：U1 的 `removeBundle` 仍只接收包名，来源仍是进程内 `installedFrom` 与配置源回退；U2 的自更新接口与运行器未见影响；U3 的安装/更新每轮仍只带单一 `--registry`，`removeBundle` 仍用 `--config.registry`，上游新增的 `registryPlan` 多源重试/回滚只覆盖安装路径。三项本地补丁均继续保留。同轮验收发现并新增 U4：官方 `sidebar-right` 的每会话同步会覆盖工作台占用的右栏轨道。

**2026-12-25 左栏复核（dsh 0.4.0-alpha.1）**：工作区菜单改接官方 `contextMenus` 的 `workspace` target，编辑/归档走官方动作与对话框；新建会话收敛到 `uiWorkspace.startSession`；New Session 与侧栏折叠从官方命令目录取键位。实测发现官方删除确认框只挂在官方 `WorkspaceBrowser` 内，自定义左栏需本地兜底；`session.search` / `workspace.add` 快捷键的落点也在官方浏览器，自定义档不生效。新增 U5。

**Desktop fixture（2026-12-26）**：fixture 改钉官方 develop 通道的 `0.4.0-alpha.2` 安装包（macOS arm64 dmg / Windows x64 exe，URL 与 ETag 已按下载响应头核准），e2e `versions.json` 与侧栏契约快照同步到 `0.4.0-alpha.2`。本机 Desktop 尚未升级到 alpha.2，真机 smoke 与 e2e Desktop 腿待补跑。

**Desktop fixture（2026-12-27）**：fixture 改钉官方 develop 通道的 `0.4.0-rc.1` 安装包（macOS arm64 dmg / Windows x64 exe，URL 与 ETag 已按下载响应头核准）；本机 Desktop 已装 `0.4.0-rc.1`。latest canary 与 desktop smoke 三平台待 CI 复验。

**Desktop fixture（2026-12-25）**：本机 Desktop 已装 `0.4.0-alpha.1`；fixture 改钉官方 develop 通道的 `0.4.0-alpha.1` 安装包（`dsh-desk/bin/.../develop/...`，ETag 已核准），`compat-watch` 按 develop feed 跟版本，`latest` canary 也从同一 feed 取包。CI 真机复验通过：desktop-smoke 三平台（win10 / win11 / macos arm64）与 e2e Desktop 腿都在 0.4.0-alpha.1 上走完装工作台、装市场模块、重启、自更新与停用；适配点见 U6 与桌面探针按安装对话框判定安装结果。稳定通道仍是 `0.3.0-rc.5`，等稳定版到 0.4 再评估切回稳定通道。

| 项 | 状态 | 本地补丁 |
|---|---|---|
| U1 卸载不能按包指定源 | 0.4.1-alpha.1 复核仍未修（plugin-manager 只改别名保护与生命周期判定）；本地补丁缓解 | profile `.npmrc` + 来源记录 + `swapScope` |
| U2 工作台自更新源 | 0.4.1-alpha.1 复核无影响；已由本地补丁覆盖 | 自更新 registry 贯穿 |
| U3 安装/更新跨源 | 0.4.1-alpha.1 复核仍部分缓解；安装仍逐次单源（`registryPlan` 只做多源重试/回滚） | 市场索引 detach + replace 回退 |
| U4 右栏单插槽的官方自动同步 | 0.4.1-alpha.1 复核无更合适接入口（只加分屏样式与标记）；工作台覆盖根槽时需守轨道 | 右栏轨道守护 + 切换列/卸载时释放 |
| U5 左栏自定义档依赖官方菜单/对话框/快捷键挂载面 | 0.4.1-alpha.1 复核声明面未变；安装目录确认已按官方对齐（见 sidebar-parity）；删除确认框、搜索/添加快捷键、双击重命名缺口仍在 | 官方 `contextMenus` + `startSession` + 命令目录提示 + 删除确认兜底 |
| U6 插件页是全局主面板 | 0.4.1-alpha.1 复核布局与插件页未变；启用插件后停在插件页，看板按规则不显示 | 启动页放行时切回对话（`releaseGate`） |

## U1 卸载不能按包指定源

**影响**：私有源、企业内网源的用户可能卸载失败；工作台的卸载兜底就是为它。

**现象**

`@deepseek-ai/dsh-plugin-manager` 的 `removeBundle(name)` 只接收包名。它用当前进程内 `installedFrom` 记录的源，否则用 `configuredRegistries.registry`，再给 `pnpm remove` 加 `--config.registry`。`installedFrom` 不持久化，`removeBundle` 也没有使用安装路径的 `registryPlan`。结果是：私有源 profile 卸载时，pnpm 用单一源重新解析整份 lockfile，公共依赖可能被送到私有源而 404；重启后则可能回退到默认源，私有包 404。

**本地补丁**

- 安装/记录来源时，把 `@scope:registry` 追加到 profile `.npmrc`（[profile-registries.ts](../../packages/shared/src/host/profile/profile-registries.ts)），把按包来源写进 `.dsh-workbench-sources.json`。
- 卸载前用 `swapScope` 临时把 scope 指到按包来源，结束后恢复（[market-remove.ts](../../packages/core/src/modules/panels/model/market-transaction/market-remove.ts)）。
- 卸载撞源时按 lockfile 补 scope 再重试一次（[market-registry.ts](../../packages/core/src/modules/panels/model/market-transaction/market-registry.ts)）。

**边界**

- `.npmrc` 只能按 scope；同一个 scope 下不同源靠按包来源记录。
- 本地补丁不能阻止 dsh 给 `pnpm remove` 加单一 `--config.registry`；若私有源不代理公共依赖，卸载仍可能因无关包失败。真失败时：停插件、退出 Host，在 profile 目录直接 `pnpm remove <pkg>`，不要附加 `--config.registry`。

**升级时看**

- `removeBundle` 是否接受 registry 参数、是否改用 `registryPlan`、是否持久化 `installedFrom`、是否处理 `minimumReleaseAge`。
- 若上游修了，评估删除 `swapScope` 与 `.npmrc` 记录；至少保留 scope 映射给 pnpm 其他操作。

## U2 工作台自更新不带按包源

**影响**：工作台检查更新用按包注册表，自更新却复制 profile `.npmrc` 按旧 scope 下载；两边可能不一致。

**本地补丁（`8f840f3a`）**

- `SelfUpdateRequest` 增加 `registry`（[adapter-types.ts](../../packages/shared/src/host/adapters/adapter-types.ts)）；工作台更新把有效源传进自更新（[market-workbench-update.ts](../../packages/core/src/modules/panels/model/market-transaction/market-workbench-update.ts)）。
- 队列恢复、外部换版、marker 都带这个值（[self-update-resume.ts](../../packages/core/src/shared/api/host/release/self-update-resume.ts)、[market-swap-stuck.ts](../../packages/core/src/modules/panels/model/market-transaction/market-swap-stuck.ts)）。
- 生成版本目录时用 `replaceScopeRegistry` 只改 `@dsh-workbench` 这一行，其他行和凭据保留（[version-dir.ts](../../packages/adapter-probe/src/self-update/version/version-dir.ts)）。

**现状**：已由本地补丁覆盖；升级时确认补丁仍匹配 dsh 的接口。

**边界**

- 只覆盖 `@dsh-workbench` scope；整组包必须都在这个源。
- 手动 CLI 和失败时的 rescue 命令仍走 profile `.npmrc`。

**升级时看**

- `SelfUpdateRequest`、marker 解析、`versionProjectFiles` 是否改；跑相关测试。
- 真机看 marker 的 `registry` 与新版本目录 `.npmrc` 的 `@dsh-workbench` 行。

## U3 安装/更新时全局 --registry 造成跨源

**影响**：已有私有包或公共包在安装另一个包时可能被送到错误源而 404；市场索引的 npm 模块检查和更新也可能不一致。

**现象（0.4.0-alpha.1）**

`installBundle` 每次调用 pnpm 只传一个 `--registry=<url>`；它按 `registryPlan` 在候选源之间重试，失败时先回滚已写文件再换下一个源。`removeBundle` 仍用单一 `--config.registry`。因此跨源安装/更新与卸载不会按 scope 或按包传源，市场侧仍需保持自己的来源选择。

**本地补丁**

- 市场索引里 npm 来源的模块一旦有按包源，不再被索引覆盖（[market-snapshot-source.ts](../../packages/core/src/modules/panels/model/market-transaction/market-snapshot-source.ts)）。
- replace/重装按「按包注册表 → 已装有效源 → profile 默认」回退（[market.ts](../../packages/core/src/modules/panels/model/market-routes/market.ts)）。
- 没有改 dsh 的逐次 `--registry` 或 `registryPlan` 重试/回滚；0.4 的多源重试由上游负责。

**升级时看**

- install/update 是否改成按 scope 或按包传源。
- 市场索引 API 是否变；跑 `market-route` 和 `market-snapshot-source` 测试。

## U4 右栏单插槽的官方自动同步

**影响**：工作台占着右栏时，切换会话或主面板可能把右栏轨道关成 0，而工作台面板仍绝对定位显示，覆盖并裁切对话正文。

**现象（0.4.0-alpha.1）**

- layout 的 `rightbar` 槽仍是 root 级单插槽；官方 `sidebar-right` 占着它，并在下面挂了 session 级的 `rightbar.session` 单插槽，展开按钮搬到 `conversation.session.header.corner`。
- 右栏轨道由占位者通过 `ctx.layout.openRightbar(track, fullscreen)` / `closeRightbar()` 上报，`AppFrame` 据此分配第三列。工作台仍以 priority `-1` 覆盖 `rightbar` 根槽。
- 官方 `sidebar-right` 还有一条插件级全局副作用：切换会话或主面板时，按它自己记录的每会话 `expanded` 状态调用 `openRightbar(..., true)` / `closeRightbar(true)`。工作台覆盖后官方 UI 不再渲染，这条副作用仍执行；多数会话的官方记录是收起，于是它在工作台撑开轨道后立刻调用 `closeRightbar(true)`。
- 结果是第三列变成 `0px`，工作台 `<aside>` 仍保持 `position: absolute` 和 409px 宽，悬在正文上方；表现为 `data-rightbar-collapsed="true"`、`data-rightbar-instant="true"`，正文右侧被裁切。

**本地补丁**

- 保留“工作台覆盖 `rightbar` 根槽”的接入方式，由工作台在占用期间作为轨道状态的唯一来源（[rightbar-track.ts](../../packages/core/src/app/layouts/rightbar/runtime/rightbar-track.ts)）。
- 订阅 `ctx.layout.panelInfo` 接收布局变更通知；该 observable 在 0.4 实际订阅整个 layout store，因此也能收到右栏轨道变化。工作台记录自己的 `shown/track/fullscreen`，在非自身写入导致的布局变化后重新上报；自身上报期间若嵌套触发了上游覆盖，再补报一次。
- `Rightbar` 在展示状态变化或卸载时先释放再重报/收起（[use-rightbar-presentation.ts](../../packages/core/src/app/layouts/rightbar/shell/use-rightbar-presentation.ts)、[Rightbar.tsx](../../packages/core/src/app/layouts/rightbar/shell/Rightbar.tsx)）；切换到官方右栏列时先释放再关闭并让位（[client.tsx](../../packages/core/src/app/client.tsx)）；工作台卸载时同样先释放再收轨（[client-teardown.ts](../../packages/core/src/app/layouts/client-teardown.ts)）。
- 工作台在 `conversation.session.header.corner` 以 priority `-1` 覆盖官方展开按钮，列切换仍由工作台自己的两个按钮负责。

**边界**

- 只在工作台列占用 `rightbar` 时生效；切到官方右栏列后守护释放，轨道交回官方。
- 依赖 `ctx.layout.panelInfo.subscribe` 在右栏轨道变化时也会通知；若上游把它收窄成只在主面板变化时通知，需要补上会话切换或右栏轨道变化的订阅。
- 没有改变官方 `sidebar-right` 的每会话记录，也没有停用它的全局同步；工作台列与官方列的右栏开合状态各自独立。

**升级时看**

- 每次升级都要重新评估是否有更好的官方接入方式：官方是否提供“覆盖根槽时停用 `sidebar-right` 自动同步”的开关、多占位者协商、可观察的右栏轨道状态/事件，或让工作台看板作为 tab/页面挂进官方 `sidebar-right` 且不损失列切换与现有界面。
- 有更好方式就迁移，并删除或缩小轨道守护与对应测试；没有就保持当前方案，按新版本适配并保留回归测试。
- 同时核对 `rightbar` 槽的 kind/scope、`sidebar-right` 的全局同步触发条件、`ctx.layout.panelInfo` 的通知范围，以及 `conversation.session.header.corner` 的覆盖关系。
- 回归要覆盖：刷新、切换会话、切换主面板、收起/展开工作台看板、切到官方列再切回；每步确认主内容列宽缩到剩余空间、右栏不覆盖正文。
- 展示规则对齐官方：`<768` 窄屏自动全屏；`≥768` 且 `canShow=false` 时看板自动收起，不占轨也不全屏（[presentation.ts](../../packages/core/src/app/layouts/rightbar/shell/presentation.ts)、[Rightbar.tsx](../../packages/core/src/app/layouts/rightbar/shell/Rightbar.tsx)）。再点打开时由 layout 按 `openRightbar` 规则自动收起左栏并占回普通列。切到插件页/模块市场等主面板时看板暂不显示，回到对话按原展开状态恢复。

## U5 左栏自定义档依赖官方菜单/对话框/快捷键挂载面

**影响**：自定义档整条替换官方左栏（默认档仍整条官方）；若升级后官方把动作、对话框或快捷键落点绑在官方 `WorkspaceBrowser` / `ui-sidebar` 内部，自定义左栏会静默少动作，或点击只关菜单不弹框。

**现状（0.4.0-alpha.1）**

- **整条二选一**：默认走官方 `ui-sidebar` + `ui-workspace`；自定义档在 profile 写 `ui-sidebar disabled: true`，由工作台以 priority `-1` 占 `sidebar` 根槽并声明契约子座/工厂，切换需刷新。
- **工作区菜单接官方 `contextMenus` 的 `workspace` target**：`ui-workspace`、`ui-open-in-app`、第三方贡献自动进入菜单；工作台用 `contextMenus.open` 打开官方菜单，另用 `contextMenus.resolve` 取同一 target 的动作视图来识别删除项，点击时按动作 id、标签与主菜单序号确认（[workspace-menu.ts](../../packages/core/src/app/layouts/sidebar/workspace-menu/workspace-menu.ts)、[sidebar-controller.ts](../../packages/core/src/app/layouts/sidebar/sidebar-controller.ts)）。「编辑工作区…」走官方 `uiWorkspace.editProject()`（`shell.overlay`），「归档所有会话」走官方 `uiWorkspace.archiveAllSessions()` 与官方提示；本机目录项由官方贡献带出。工作台只负责触发器、坐标、删除确认与菜单关闭（[sidebar-controller.ts](../../packages/core/src/app/layouts/sidebar/sidebar-controller.ts)、[ProjectSwitcher.tsx](../../packages/core/src/app/layouts/sidebar/workspace/ProjectSwitcher.tsx)）。
- **从选择器下拉打开工作区菜单**：下拉保持展开，官方菜单叠在列表上；选择器的菜单通过 `isExternalTrigger` 把官方菜单内的指针按下当作外部触发，避免 `pointerdown` 先把下拉关掉、连带关掉官方菜单。官方菜单因点在选择器内部的指针按下而收起时，选择器不跟着收，等这次点击完成；点在外面或选中官方菜单动作时再收起（[ProjectSwitcher.tsx](../../packages/core/src/app/layouts/sidebar/workspace/ProjectSwitcher.tsx)、[use-project-switcher-state.tsx](../../packages/core/src/app/layouts/sidebar/workspace-state/use-project-switcher-state.tsx)、[SelectField.tsx](../../packages/shared/src/components/form/field/SelectField.tsx)）。
- **新建会话走官方 `uiWorkspace.startSession()`**：无当前工作区时也交官方回落；工作台只叠加工坊的 DIY preset 选项，不再本地挑空白会话（[start-session.ts](../../packages/core/src/app/layouts/sidebar/workspace-state/start-session.ts)、[workspace-intake.ts](../../packages/core/src/app/layouts/sidebar/workspace-state/workspace-intake.ts)、[client.tsx](../../packages/core/src/app/client.tsx)）。
- **快捷键提示读官方命令目录**：New Session、侧栏折叠从 `ctx.shortcuts.catalog` 取当前生效键位，供 tooltip 与 `aria-keyshortcuts`；`shortcuts` 经 `ctx.get` 可选读取，不列为硬注入（[sidebar-controller.ts](../../packages/core/src/app/layouts/sidebar/sidebar-controller.ts)、[Sidebar.tsx](../../packages/core/src/app/layouts/sidebar/Sidebar.tsx)、[SidebarHeader.tsx](../../packages/core/src/app/layouts/sidebar/header/SidebarHeader.tsx)、[WorkspaceSection.tsx](../../packages/core/src/app/layouts/sidebar/workspace/WorkspaceSection.tsx)）。
- **添加工作区 · 安装目录内确认**：`workspace/create` 在 Windows 安装版 desktop 上会以 `workspace/installation-directory` 拒绝安装目录内的文件夹；自定义左栏的选择器添加与行头动作统一经 [workspace-intake.ts](../../packages/core/src/app/layouts/sidebar/workspace-state/workspace-intake.ts) 捕获该错误，弹出与官方同文案的 [WorkspaceInstallationDialog.tsx](../../packages/core/src/app/layouts/sidebar/workspace/WorkspaceInstallationDialog.tsx)（仍要添加 / 重新选择 / 关闭），确认后带 `acceptInstallationDirectory: true` 经 [sidebar-controller.ts](../../packages/core/src/app/layouts/sidebar/sidebar-controller.ts) 重发。选择重新选择时重开系统目录选择，取消或卸载时回到空闲。
- **上游缺口 · 删除工作区确认框**：官方 `workspace.delete` 贡献只把请求写进 `ui-workspace` 私有的 `workspaceActionRequest`，确认框由官方 `WorkspaceBrowser` 内的 `WorkspaceDialogs` 消费；自定义档不渲染 `sidebar.workspaces`，点「删除工作区」原本只关菜单、不弹框。工作台仍在文档层截获这次点击：`contextMenus.resolve` 返回的删除项带 `workspace.delete/` 动作 id，工作台记录其标签与在主菜单里的序号，点击到同一层级的对应行时关闭官方菜单并打开自己的确认框；确认前仍按官方规则复查工作区仍存在且 `workspace/delete` 有权限（文案对齐官方，失败留在框内）。其他菜单项仍由官方菜单调用原回调（[workspace-menu.ts](../../packages/core/src/app/layouts/sidebar/workspace-menu/workspace-menu.ts)、[use-project-switcher-state.tsx](../../packages/core/src/app/layouts/sidebar/workspace-state/use-project-switcher-state.tsx)、[ProjectSwitcher.tsx](../../packages/core/src/app/layouts/sidebar/workspace/ProjectSwitcher.tsx)、[WorkspaceDeleteDialog.tsx](../../packages/core/src/app/layouts/sidebar/workspace/WorkspaceDeleteDialog.tsx)、[sidebar-controller.ts](../../packages/core/src/app/layouts/sidebar/sidebar-controller.ts)）。
- **上游缺口 · 搜索/添加工作区快捷键**：`session.search` / `workspace.add` 注册在 `ui-workspace`，但请求只由官方 `WorkspaceBrowser` 消费；自定义档不渲染该槽，这两个快捷键不会打开工作台搜索/添加。同名重注册会被 `ShortcutsService.register` 以重复 id 拒绝，手写全局 keydown 会绕开 editable/modal/改键规则，因此未接管；界面已显示官方 catalog 键位，rail 搜索钮可直接打开并聚焦。New Session（`session.new`）与侧栏折叠（`sidebar.left.toggle`）正常。同期发现官方 `session.rename` 对话框请求也只在插件私有状态里，行双击重命名同样无法从自定义侧触发（菜单与快捷键仍可用）。
- **上游建议 · 搜索范围过滤**：`searchStream` 的宿主搜索是全局的，返回窗口有界；自定义档只搜当前工作区只能在客户端过滤，跨工作区命中占满窗口时可能漏召回。建议上游给 `SessionSearchStreamRequest` 增加工作区/会话过滤参数（宿主 `SessionSearchQuery` 已有 `includeSessionIds`/`excludeSessionIds` 一类过滤），或暴露搜索/添加/重命名请求作为公开服务方法（类似 `uiWorkspace.editProject()`）。
- **保留自研（升级时不要误当回归删掉）**：工作区下拉与当前工作区视角、当前工作区范围内搜索、最近分组（只隐藏置顶：快捷钮与图钉用 CSS 按官方 `data-plugin` / `dsw-icon-pin-*` 标记隐藏；最近行触发器带官方 `contextMenus.opener` 标识，菜单打开时用 `body:has(...)` 只在最近菜单里隐藏置顶项，并把焦点落到第一个可见项；归档快捷钮、⋯、右键菜单、悬停复制与第三方行快捷钮照常；工作区列表保留完整置顶/归档操作）、工作区注意力聚合、长任务呈现、工作台入口与工坊、自定义外壳视觉、**面板固定状态本地持久化**（`dsh-workbench.panels.unpinned`；官方为内存态、重载重置，属有意差异）。
- **声明面契约**：仍由 `sidebar-contract` 与 selfcheck 对照官方包（[sidebar-contract.ts](../../packages/shared/src/lib/sidebar-contract.ts)、[slots.mjs](../../packages/core/scripts/selfcheck/checks/slots.mjs)）。

**升级时看**

- 官方 `ui-sidebar` / `ui-workspace` 的 slot 声明面、`sidebar.workspaces` 与 `sidebar.session.row.*`；工作台契约快照/selfcheck 是否报差异。
- `contextMenus` 的 `workspace` target 贡献、动作 id 与 `children` 的组合规则、`workspace.delete` 的权限动作和删除前检查。工作区菜单按 `contextMenus.resolve` 的动作视图识别删除项，依赖 provider id `workspace.delete`、动作 id `delete`、主菜单序号与标签匹配；[workspace-menu-registry.test.ts](../../packages/core/src/app/layouts/sidebar/__tests__/workspace-menu-registry.test.ts) 用真实 dsh `MenuRegistry` 断言这条组合，selfcheck 的「官方工作区菜单仍由 workspace.delete 提供删除项」直接读已安装的 `ui-workspace` 源码。确认官方是否把删除确认框搬到 `shell.overlay` 或暴露公开打开口；若已搬，删除本地截获与确认框（[workspace-menu.ts](../../packages/core/src/app/layouts/sidebar/workspace-menu/workspace-menu.ts)、[use-project-switcher-state.tsx](../../packages/core/src/app/layouts/sidebar/workspace-state/use-project-switcher-state.tsx)、[WorkspaceDeleteDialog.tsx](../../packages/core/src/app/layouts/sidebar/workspace/WorkspaceDeleteDialog.tsx)）。
- 工作区菜单的删除点击识别依赖官方菜单 DOM：顶层 `[role="menu"][data-context-menu]` 下的 `button[role="menuitem"]` 顺序必须与 `resolve` 返回的动作视图一致；结构或排序变了就更新 [workspace-menu.ts](../../packages/core/src/app/layouts/sidebar/workspace-menu/workspace-menu.ts)、[use-project-switcher-state.tsx](../../packages/core/src/app/layouts/sidebar/workspace-state/use-project-switcher-state.tsx) 的匹配和 [workspace-menu-controller.test.ts](../../packages/core/src/app/layouts/sidebar/__tests__/workspace-menu-controller.test.ts)。
- `session.search`、`workspace.add`、会话重命名是否提供可复用的公开触发口（双击重命名依赖它）；若有则接上并删掉未接管说明。
- 安装目录内添加工作区：确认文案与 `workspace/installation-directory` 错误/`acceptInstallationDirectory` 字段是否变化；工作台自绘确认框（[WorkspaceInstallationDialog.tsx](../../packages/core/src/app/layouts/sidebar/workspace/WorkspaceInstallationDialog.tsx)）需与上游 `ui-workspace` 的 `InstallationDirectoryDialog` 保持同义。
- 搜索行为对照先读 [sidebar-parity.md](sidebar-parity.md) 的 FOLLOW 表：`searchStream` 请求字段（`archived/expanded/seen/continuation`）、`sessions.searchResultLimit`、`available/complete/progress`、`highlights` 偏移语义、`field` 枚举；上游若新增工作区过滤参数，把客户端过滤与自动补页换掉。
- `sidebar.workspaces.session.row.action` 里官方置顶按钮的 DOM：`data-plugin="@deepseek-ai/dsh-client-ui-workspace"` 与 `svg[data-icon^="dsw-icon-pin-"]`；若标记或图标名变了，更新 [SessionRow.module.css](../../packages/core/src/app/layouts/sidebar/session/SessionRow.module.css) 的 `.hidePin` 选择器，或改回 `renderSlot(..., { only: 'archive' })`（会隐藏最近行的第三方行快捷钮）。
- 最近菜单的 CSS 依赖 `contextMenus.opener`、`[role="menu"][data-context-menu]`、菜单项 `div > button[role="menuitem"]` 与图标标记；若结构变了，更新 [RecentGroup.module.css](../../packages/core/src/app/layouts/sidebar/recent/RecentGroup.module.css) 的 `body:has(.recentMenuOpen)` 选择器和 [RecentGroup.tsx](../../packages/core/src/app/layouts/sidebar/recent/RecentGroup.tsx) 的焦点落点逻辑，或改回自托管过滤菜单。
- `session.new`、`sidebar.left.toggle` 的命令 id 与 catalog 形状（`keys` / `aria`）；`ctx.shortcuts.catalog` 是否仍经 `ctx.get` 可取。
- `uiWorkspace.startSession` / `editProject` / `archiveAllSessions` 签名与默认工作区、空白会话复用、preset 规则；确认工作台没有残留自选空白或自写写口。
- 面板 Pin 持久化继续保留；若官方也改持久化或提供偏好接口，再评估是否切换并保留用户旧值。

**回归**

- 聚焦：`workspace-menu-controller.test.ts`、`workspace-menu-registry.test.ts`、`workspace-menu.test.ts`、`workspace-intake.test.ts`、`panel-pins.test.ts`、`panel-nav.test.ts`、`async-feedback.test.ts`、`client-apply.test.ts`。
- 实测：工作区菜单出现官方三项与本机目录项（装了 `ui-open-in-app` 时）；「编辑工作区…」弹官方对话框；「删除工作区」弹确认框，取消不改数据；New Session 与折叠钮 `aria-keyshortcuts` 有值（键盘绑定存在时），tooltip 显示当前键位；最近列表行内有归档快捷钮与 ⋯、无置顶快捷钮与图钉；最近菜单无「置顶会话」、其余项与键盘焦点正常；工作区列表菜单仍有置顶、快捷操作完整；官方档切回时整条官方左栏正常。

## U6 插件页是全局主面板，启用插件后停在插件页

**影响**：0.4 起插件页是主面板（`activePanelId` 为 `plugins`），不再是 0.3 的覆盖层。用户从插件页安装并启用工作台后，页面仍停在插件详情；主面板激活时工作台看板按规则不显示，用户看不到“装完就能用”。

**现状（0.4.0-alpha.1）**

- 官方插件管理以 `main` 槽注册 `plugins` 面板；侧栏「插件」调用 `layout.selectPanel('plugins')`，`selectPanel(null)` 回到对话（工作台看板所在页）。
- 工作台启动页 `createBootGate` 在体检就绪或用户选择先进入工作台时调用放行回调；旧回调只补读 capability，不切主面板，放行后仍停在插件页。
- 工作台不接管插件页，也不在主面板激活时强行显示看板（`rightbarShown` 要求 `!mainPanelActive`，属既定展示规则）。

**本地补丁**

- `releaseGate`（[gate-release.ts](../../packages/core/src/app/layouts/env-gate/gate-release.ts)）在放行时先补读 capability，再在 `layout.panelInfo.activePanelId !== null` 时调用 `selectPanel(null)` 切回对话；本来就在对话时不切。client 经 `onReleased: () => releaseGate(ctx.layout)` 调用（[client.tsx](../../packages/core/src/app/client.tsx)）。
- 回归：[gate-release.test.ts](../../packages/core/src/app/layouts/env-gate/__tests__/gate-release.test.ts)、[gate-ready-reread.test.ts](../../packages/core/src/app/layouts/env-gate/__tests__/gate-ready-reread.test.ts)。

**边界**

- 只在启动页放行那一刻切一次；用户之后主动打开插件页、模块市场等主面板不受影响。
- 放行时只要 `activePanelId` 非空就统一切回对话，不区分是哪个主面板；若上游在启用完成后自己回到对话，可删掉这段。

**升级时看**

- 插件管理是否仍以 `main` 槽注册 `plugins` 面板；`layout.panelInfo.activePanelId` 与 `layout.selectPanel(null)` 的语义是否不变；插件页或安装流程是否又变回覆盖层或自动回到对话。
- 启动页体检就绪后的落地页是否仍由调用方负责；若上游提供统一的放行后落地口，改接上游并删掉本地切页。
- 桌面冒烟与 e2e Desktop 的安装探针：插件管理安装对话框的完成画面文案与按钮；探针按对话框文本判断安装结果，不看插件页的「Installed」分区。

## 已移除的本地补丁（0.4 起）

- **右栏宽度记忆交回 dsh 原生**：0.4 的 layout 已把 `sidebar` / `rightbar` 宽度持久化到 `dsh.layout.widths`（`saveLayoutWidths`），原先把 `ctx.layout.panels.setRightbar` 包一层并双写 `dsh-workbench.rightbar.width` 的补丁已移除。工作台只在原生没有宽度记录时，于右栏首次打开后 seed 一次：旧键值优先，否则 420 默认；原生记下后删掉旧键（[rightbar-width.ts](../../packages/core/src/app/layouts/rightbar/shell/rightbar-width.ts)）。升级时确认 `dsh.layout.widths` 的键与形状、`saveLayoutWidths` 的首开不落盘语义，以及 `ctx.layout.panels.setRightbar` 是否仍可作 seed 写口。

## 本地补丁索引

| 补丁 | 代码 | 测试 |
|---|---|---|
| 按包源记录、profile `.npmrc`、`swapScope` | [profile-registries.ts](../../packages/shared/src/host/profile/profile-registries.ts) · [market-remove.ts](../../packages/core/src/modules/panels/model/market-transaction/market-remove.ts) · [market-registry.ts](../../packages/core/src/modules/panels/model/market-transaction/market-registry.ts) | [profile-registries.test.ts](../../packages/shared/src/host/profile/__tests__/profile-registries.test.ts) · [market-swap-stuck.test.ts](../../packages/core/src/modules/panels/model/__tests__/market-swap-stuck.test.ts) |
| 自更新 registry 贯穿 | [adapter-types.ts](../../packages/shared/src/host/adapters/adapter-types.ts) · [market-workbench-update.ts](../../packages/core/src/modules/panels/model/market-transaction/market-workbench-update.ts) · [version-dir.ts](../../packages/adapter-probe/src/self-update/version/version-dir.ts) | [version-dir.test.ts](../../packages/adapter-probe/src/self-update/version/__tests__/version-dir.test.ts) · [self-update.test.ts](../../packages/adapter-probe/src/self-update/__tests__/self-update.test.ts) · [self-update-resume.test.ts](../../packages/core/src/shared/api/host/__tests__/self-update-resume.test.ts) · [market-workbench-update.test.ts](../../packages/core/src/modules/panels/__tests__/market-workbench-update.test.ts) |
| 市场索引 detach、replace 回退 | [market-snapshot-source.ts](../../packages/core/src/modules/panels/model/market-transaction/market-snapshot-source.ts) · [market.ts](../../packages/core/src/modules/panels/model/market-routes/market.ts) | [market-snapshot-source.test.ts](../../packages/core/src/modules/panels/model/__tests__/market-snapshot-source.test.ts) · [market-route.test.ts](../../packages/core/src/modules/panels/__tests__/market-route.test.ts) |
| 右栏轨道守护与官方面板列协调 | [rightbar-track.ts](../../packages/core/src/app/layouts/rightbar/runtime/rightbar-track.ts) · [client.tsx](../../packages/core/src/app/client.tsx) · [Rightbar.tsx](../../packages/core/src/app/layouts/rightbar/shell/Rightbar.tsx) · [use-rightbar-presentation.ts](../../packages/core/src/app/layouts/rightbar/shell/use-rightbar-presentation.ts) · [client-teardown.ts](../../packages/core/src/app/layouts/client-teardown.ts) | [rightbar-track.test.ts](../../packages/core/src/app/layouts/rightbar/__tests__/rightbar-track.test.ts) · [client-apply.test.ts](../../packages/core/src/app/__tests__/client-apply.test.ts) |
| 左栏官方菜单/新建会话/快捷键对齐与删除确认 | [workspace-menu.ts](../../packages/core/src/app/layouts/sidebar/workspace-menu/workspace-menu.ts) · [use-project-switcher-state.tsx](../../packages/core/src/app/layouts/sidebar/workspace-state/use-project-switcher-state.tsx) · [sidebar-controller.ts](../../packages/core/src/app/layouts/sidebar/sidebar-controller.ts) · [ProjectSwitcher.tsx](../../packages/core/src/app/layouts/sidebar/workspace/ProjectSwitcher.tsx) · [WorkspaceDeleteDialog.tsx](../../packages/core/src/app/layouts/sidebar/workspace/WorkspaceDeleteDialog.tsx) · [workspace-intake.ts](../../packages/core/src/app/layouts/sidebar/workspace-state/workspace-intake.ts) · [Sidebar.tsx](../../packages/core/src/app/layouts/sidebar/Sidebar.tsx) · [SidebarHeader.tsx](../../packages/core/src/app/layouts/sidebar/header/SidebarHeader.tsx) · [WorkspaceSection.tsx](../../packages/core/src/app/layouts/sidebar/workspace/WorkspaceSection.tsx) | [workspace-menu-controller.test.ts](../../packages/core/src/app/layouts/sidebar/__tests__/workspace-menu-controller.test.ts) · [workspace-menu-registry.test.ts](../../packages/core/src/app/layouts/sidebar/__tests__/workspace-menu-registry.test.ts) · [workspace-menu.test.ts](../../packages/core/src/app/layouts/sidebar/__tests__/workspace-menu.test.ts) · [workspace-intake.test.ts](../../packages/core/src/app/layouts/sidebar/__tests__/workspace-intake.test.ts) · [panel-pins.test.ts](../../packages/core/src/app/layouts/sidebar/__tests__/panel-pins.test.ts) |
| 启动页放行后切回对话 | [gate-release.ts](../../packages/core/src/app/layouts/env-gate/gate-release.ts) · [client.tsx](../../packages/core/src/app/client.tsx) | [gate-release.test.ts](../../packages/core/src/app/layouts/env-gate/__tests__/gate-release.test.ts) · [gate-ready-reread.test.ts](../../packages/core/src/app/layouts/env-gate/__tests__/gate-ready-reread.test.ts) |

## 升级 dsh 的检查清单

1. **记基线**：dsh 版本、`@deepseek-ai/dsh-plugin-manager` 版本、`@dsh-workbench/core` 版本；写回本文件。
2. **看 dsh 代码**：在安装包或对应 tag 里确认 `removeBundle`、`installedFrom`、`registryPlan`、`minimumReleaseAge`；确认自更新相关类型和 runner 是否变化；按 U4 核对 `rightbar` 槽、`sidebar-right` 的同步逻辑和 `ctx.layout` 的上报/通知面；核对 layout 的 `dsh.layout.widths` / `saveLayoutWidths` 是否仍原生记忆宽度；按 U5 核对左栏官方菜单/动作视图/删除确认/快捷键挂载面与 `sidebar` 声明面；按 U6 核对插件页的 `main` 槽注册、`activePanelId` 与安装完成后的落地页。
3. **重新评估 U4 的右栏接入方式**：每次升级都要判断上游是否提供了比“工作台覆盖根槽 + 轨道守护”更合适的官方接入方式。有就迁移并删除或缩小本地补丁与测试；没有就保持当前方案，按新版本适配。
4. **跑回归**：

   ```bash
   cd packages/core
   pnpm exec vitest run \
     src/modules/panels/model/__tests__/market-swap-stuck.test.ts \
     src/modules/panels/__tests__/market-workbench-update.test.ts \
     src/modules/panels/__tests__/market-route.test.ts \
     src/modules/panels/model/__tests__/market-snapshot-source.test.ts \
     src/shared/api/host/__tests__/self-update-resume.test.ts

   cd ../adapter-probe
   pnpm exec vitest run src/self-update/version/__tests__/version-dir.test.ts src/self-update/__tests__/self-update.test.ts

   cd ../core
   pnpm exec vitest run \
     src/app/layouts/rightbar/__tests__/rightbar-track.test.ts \
     src/app/layouts/rightbar/__tests__/rightbar-width.test.ts \
     src/app/layouts/rightbar/__tests__/dsh-column-source.test.ts \
     src/app/__tests__/client-apply.test.ts \
     src/app/layouts/rightbar/__tests__/presentation.test.ts \
     src/app/layouts/rightbar/__tests__/column-switch.test.ts \
     src/app/layouts/rightbar/__tests__/dsh-borrow.test.ts

   pnpm exec vitest run \
     src/app/layouts/sidebar/__tests__/workspace-menu.test.ts \
     src/app/layouts/sidebar/__tests__/workspace-intake.test.ts \
     src/app/layouts/sidebar/__tests__/panel-pins.test.ts \
     src/app/layouts/sidebar/__tests__/panel-nav.test.ts \
     src/app/layouts/__tests__/async-feedback.test.ts

   pnpm exec vitest run \
     src/app/layouts/env-gate/__tests__/gate-release.test.ts \
     src/app/layouts/env-gate/__tests__/gate-ready-reread.test.ts
   ```

  升级 dsh 属于跨层改动，最后跑整条 `pnpm -w run check`，不要只跑 focused tests。
5. **左栏 U5 实机核对**：按 U5 的实测项走一遍工作区菜单、编辑工作区、删除工作区（取消不改数据）、New Session 与折叠钮的快捷键提示；确认自定义档与官方档都不丢菜单项或弹框。
6. **插件页 U6 实机核对**：在一个新 profile 里从插件页安装并启用工作台，确认启动页放行后回到对话并显示看板，而不是停在插件详情页；再手动打开插件页，确认看板按规则让位、回到对话后恢复。
7. **真机/隔离 profile**：
   - 设一个非默认源，检查更新和自更新各一次；看 marker 的 `registry` 与版本目录 `.npmrc` 的 `@dsh-workbench` 行。
   - 卸载一个来自非默认源的包；确认没有把无关公共包送错源。失败时按 U1 的绕过方式。
8. **处理上游修复**：
   - 已修：删除或缩小本地补丁，保留回归用例，更新本文状态。
   - 接口变了：改 wrapper 与测试，不要把旧 API 的兼容层留在业务代码里。
9. **更新本文**：基线和日期、每个跟踪项的状态、新发现的影响项。

## 维护规则

- 每次升级 dsh 都先读本文，升级完更新基线与状态。
- 只记录会影响工作台的行为和我们的补丁，不跟踪上游讨论串。
- 新影响加 U 项，写清影响、现象、补丁、边界和升级信号。
- 只写公开信息；不写内部源、主机名、凭据或个人路径。
- 本地补丁必须带测试；上游修复后先补回归，再删补丁。
