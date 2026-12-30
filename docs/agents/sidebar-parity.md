# 左栏自定义模式：与官方对照账本

记录工作台自定义左栏相对官方 `@deepseek-ai/dsh-client-ui-sidebar`（外壳）与 `@deepseek-ai/dsh-client-ui-workspace`（工作区浏览器、会话行、搜索、视图选项）的差异、判定和接入方式。基线是 dsh `0.4.1-alpha.1`（2026-12-30）。

**为什么有这份账本**：2026-12-26 升级到 `0.4.0-alpha.2` 时只按上游 upgrade guide 迁了搜索 API（`sessions.search` → `searchStream`），没发现官方 `ui-workspace` 搜索已改成流式、分层排序、高亮摘要、两行 excerpt、分页、退避重试与 rail 入口。自定义档停用的是官方外壳 `ui-sidebar`，`ui-workspace` 插件本身仍在运行（右键菜单、覆盖层对话框、行尾快捷钮和部分快捷键都来自它）；被替换的界面不会以编译或测试失败暴露差异，必须靠源码对照和这份账本。

## 判定与接入方式

判定三类：

- **OWNED**：明确的工作台产品决策或故意不做的官方功能。上游改了也不跟，只验证不被上游改动打断。每条写理由。
- **FOLLOW**：不涉及产品边界、用户能直接感知的体验能力。上游改了默认对齐；不对齐要写明理由并挪进 OWNED。
- **TRIAGE**：上游新出现、不落在上面两类的交互或能力。升级时列出来提交评估，再归入 OWNED 或 FOLLOW。

接入方式四类：

- **official-service**：经官方服务、插槽、覆盖层借用（`contextMenus`、`shell.overlay`、行快捷钮 slot、命令目录）。内容自动跟随，只守契约快照。
- **direct-import**：直接 import 官方原语或类型（`HoverCard`、`Tooltip`、`StateDot`、`AnimatedRows`、`useDismissOnOutsidePointer`、快捷键服务、`searchStream` 类型等）。靠类型检查兜底。
- **manual-parity**：我们自己写了等价实现（搜索流程、行触发、外壳折叠行为、删除确认匹配等）。**升级时唯一必须逐项 diff 上游并判断是否对齐的部分**。
- **owned**：自有实现，不在对齐范围。

**升级流程**：对 `ui-sidebar`、`ui-workspace`、`ui-sidebar-right`、`ui-plugin-manager`、`ui-conversation` 做上一版到新版的 `src` diff → 每个改动文件按「界面的哪一面」归入下方条目 → FOLLOW 排期对齐，OWNED 只跑回归，TRIAGE 交给人评估；新条目补进本表。

## 官方自动跟随（official-service）

| 面 | 来源 | 我们要守的契约 |
|---|---|---|
| 会话/工作区右键菜单内容 | `ui-workspace` 注册的 `contextMenus` provider + 模块贡献 | 打开参数：`{ kind: 'session', value: { sessionId, displayTitle } }`、`{ kind: 'workspace', value: { workspaceId, path, displayTitle } }`；`opener` 作用域 |
| 重命名 / 归档确认 / 编辑工作区对话框、行 toast | `ui-workspace` 注册在 `shell.overlay` 的全局覆盖层 | 由官方菜单项与快捷键触发，工作区不改 |
| 行尾归档 / 置顶快捷钮 | `sidebar.workspaces.session.row.action` slot（官方 order 100/200） | 槽声明保持；行为归官方 |
| 快捷键：`session.new`、`session.rename`、`session.fork`、`session.archive`、`session.toggleRead`、`sidebar.left.toggle` | `ui-workspace` / `ui-layout` 注册的命令，操作服务而非官方 UI | 命令 id 与 catalog 形状（`keys` / `aria`） |
| 工作区菜单删除项之外的业务动作 | 官方菜单项回调（编辑、归档所有会话、本机目录等） | 菜单点击透传，不截断 |

**上游私有状态缺口（不在我们手里）**：`session.search`、`workspace.add` 两个快捷键虽然由 `ui-workspace` 注册，但请求写进插件私有 state，只由官方 `WorkspaceBrowser` 消费；自定义档不渲染该槽，按键无效果。`SessionRenameDialog` 的请求同样私有，所以行双击重命名也无法从自定义侧触发。不能用同名 `ctx.shortcuts.register` 补（`ShortcutsService.register` 对重复 id 直接抛错）。已记在 [dsh-upstream-gaps.md](dsh-upstream-gaps.md) U5。

## OWNED（自有特性 / 故意不做）

| 面 | 条目 | 理由 |
|---|---|---|
| 搜索 | **只搜当前工作区**；`archived: 'exclude'` | 产品边界：左栏是当前工作区视角；宿主 `searchStream` 没有工作区过滤参数，客户端过滤后按页补齐，单页窗口有限，跨工作区命中占满窗口时可能漏召回（已知限制，已提上游加过滤参数） |
| 搜索 | **搜索态保留「最近」分组**，只替换当前工作区会话列表 | 2026-12-26 明确：最近组是常驻跨工作区导航，不参与搜索过滤；官方是整块列表区换成扁平搜索树 |
| 搜索 | 排序：本地标题/ID 命中在前，宿主内容命中按宿主顺序在后 | 单工作区下不需要工作区标签消歧；官方分层（短语→全词→内容→部分词→模糊）按单工作区改造简化 |
| 搜索 | 不展示工作区标签、不展示归档结果行/取消归档 | 同工作区标签恒定；无归档浏览面，取消归档是要走动作路由的写操作 |
| 工作区 | 下拉切换器（搜索工作区、分组、工坊、未分组、attention、⋯ 菜单）替代官方内联项目树 | 产品形态 |
| 工作区 | 没有视图选项（按工作区/树/单列表、手动/最近排序、归档筛选）与工作区拖拽排序 | 单工作区视角，无归档展示 |
| 工作区 | 添加工作区放在下拉底部、直接系统选目录；不支持 `sidebar.workspaces.directoryFlow` 槽 | 仓内无 directoryFlow 提供方；若需要插件自定义目录选择器再评估；安装目录内二次确认按官方对齐（见 FOLLOW） |
| 会话列表 | 仅当前工作区/未分组；「最近」分组（默认 3 条、可折叠、加载更多） | 产品形态 |
| 会话行 | 保留键盘聚焦（Tab + Enter/Space）与行内 ⋯ 双击/右键 | 搜索态与列表态都保留；官方搜索行只挂 onClick |
| 外壳 | 无本地构建版本号/复制 toast；logo 点击回对话面板 | 自有品牌区；版本信息另有调试入口 |
| 外壳 | 折叠态 rail 有紧凑工作区切换器；搜索/新建为图标按钮 | 自有布局 |
| 外壳 | 滚动模型：最近/会话/工作区各自滚动 + 上下渐隐，不接官方单滚动容器 scroll handoff | 自有布局；官方 `useSectionScroller` / 划分滚动交接不接 |
| 面板 | 面板 hint 点/标签；面板固定状态本地持久化 | 工作台扩展；官方为内存态 |
| 会话列表 | 水印默认 10（官方 5，自动上限同为 50） | 2026-12-26 明确保留 10：信息密度产品选择；官方两个版本都是 5，确认不是升级漏跟 |

## FOLLOW（默认对齐）

| 面 | 条目 | 状态（2026-12-30） | 实现/验证 |
|---|---|---|---|
| 搜索 | 流式 `searchStream`：`matches` 帧边到边渲染、`done` 帧读 `available/hasMore/complete/progress` | 已对齐 | `client.tsx`、`use-session-search.ts` |
| 搜索 | 150ms 防抖、切查询/卸载 abort 旧请求 | 已对齐 | `use-session-search.ts` |
| 搜索 | 查询清洗：去 NUL、500 个 UTF-16 码元截断且不拆代理对 | 已对齐 | `sanitizeSearchQuery`（`session-search.ts`） |
| 搜索 | 索引未完成：`complete/progress` 可见，`2000→30000` 退避重试并带 `continuation` | 已对齐 | `use-session-search.ts`（默认值抄官方配置） |
| 搜索 | 透传 `field/title/snippet/highlights`；`field==='title'` 不重复显示摘要 | 已对齐 | `session-search.ts`、`SessionSearchResult.tsx` |
| 搜索 | `<mark>` 高亮（暖色文字 + 粗下划线，无底色）、两行摘要 clamp、`tool-call` 转义解码、前导省略号 | 已对齐 | `search-mark.ts`、`SessionSearchResult.module.css` |
| 搜索 | 分页：`expanded/seen/continuation`，底部骨架态「更多」按钮、滚底自动加载、焦点在按钮上不自动触发 | 已对齐 | `use-session-search.ts`、`SessionList.tsx`；单工作区过滤后自动补最多 3 页/查询 |
| 搜索 | 状态：不可用「仅搜索会话标题、工作区和会话 ID」、无匹配、错误不重试 | 已对齐 | `SessionList.tsx` |
| 搜索 | 交互：Esc 清空收起、点外失焦且保留查询、空查询点外收起、点结果清空收起、切换工作区清空 | 已对齐 | `SessionSearch.tsx`、`use-sidebar-search.ts` |
| 搜索 | 收起态 rail 搜索入口（展开左栏并聚焦）；搜索展开时头部动作槽让位 | 已对齐 | `WorkspaceSection.tsx`、`Sidebar.tsx` |
| 搜索 | 搜索提示显示官方命令目录键位与 `aria-keyshortcuts`；占位符「搜索会话」 | 已对齐（快捷键本身待上游） | `SessionSearch.tsx` |
| 会话行 | 行 ⋯ 用官方 `contextMenu.button` 工厂（`renderFactorySlot`，`size: 'row'`）；行 opener 用 `useId()` 并与右键共享 | 已对齐 | `SessionRow.tsx`、`Sidebar.tsx`、`RecentGroup.tsx`；自写按钮与 `openSessionMenu` 席位已删 |
| 会话行 | 悬停卡补工作目录（官方 `SessionHoverContent` 的 `cwd` 行；官方没有「创建时间」一行） | 已对齐（路径原样显示，未做 `~` 缩写） | `SessionNode.cwd`、`SessionRow.tsx`；官方取不到 host home 时也原样显示 |
| 会话列表 | 空态图标 + 文案（官方 `EmptySessions`） | 已对齐 | `SessionEmpty.tsx`、`SessionList.tsx` |
| 外壳 | 折叠 150ms settle 保留宽内容、焦点归还、指针离开静默滚动条、drawer/modal 层 | 未做（技术债，抽屉模式需先确认是否用） | — |
| 外壳 | 面板 rail Tooltip | 未做（小项） | — |
| 会话行 | 行双击重命名 | 被上游私有状态挡住 | 记 U5；不自写对话框（界面直写平台） |
| 工作区 | 添加工作区落在安装目录内时弹确认（仍要添加 / 重新选择 / 关闭），确认后带 `acceptInstallationDirectory` 重发；重新选择重开系统目录选择 | 已对齐 | `workspace-intake.ts`、`WorkspaceInstallationDialog.tsx`、`sidebar-controller.ts`、`workspace-intake.test.ts` |

## TRIAGE（升级时提交评估）

- 官方搜索本地匹配的短语/全词/部分词/模糊分层与新 `TextSearchIndex` 语义（`@deepseek-ai/dsh-util-text-search`，当前未引）是否值得整体搬到单工作区。
- 官方行拖拽（会话排序、拖出复制 id）与项目树视图选项：工作台是否需要手动排序/拖拽能力。
- 工作区行悬停卡（路径、创建时间）与内联「新建会话」按钮。
- `ui-workspace` 新增的归档筛选、工作区树嵌套、最近视图持久化等新能力。
- 官方折叠/抽屉/滚动交接行为升级后是否出现必须跟的变更。

## 本轮落地记录（2026-12-26）

- 账本建立；搜索 Phase 1 对齐落地：见 FOLLOW 表「已对齐」各行。
- 新增测试：`session-search.test.ts`（清洗、分词、单工作区候选、分层合并、`field/title/highlight` 透传、limit 与 hasMore）、`search-mark.test.ts`（区间合并、代理对截断、`tool-call` 转义、前导省略号）、`session-search-ui.test.ts`（搜索框/防抖/分页/保留最近组/rail 入口等源码断言）。
- 明确新增 OWNED：搜索态保留最近组；单工作区范围与 `archived:'exclude'`。
- 2026-12-26 第二批小项：⋯ 改用官方 `contextMenu.button` 工厂并移除自写菜单打开链路；会话悬停卡补工作目录（原样显示）；列表空态改图标 + 文案；水印 10 确认为 OWNED。
- 待办：见 FOLLOW 未做项；上游缺口见 U5 与 `dsh-upstream-gaps.md`。


## 本轮落地记录（2026-12-30）

- 对照 `0.4.0-alpha.2` → `0.4.1-alpha.1` 的 `src` diff：`ui-sidebar` 只改滚动条静默态挂载点（`data-sidebar-scrollbar-quiet` 由滚动容器自身持有）与 Windows 标题栏样式作用域（`windowsTitlebar` 类），slot 声明面未变，工作台自有滚动模型不接官方 scroll handoff，保持 OWNED；`ui-workspace` 新增安装目录内添加工作区确认弹窗与 `workspace/installation-directory` 错误，已在自定义添加流程 FOLLOW（见上表与 `dsh-upstream-gaps.md` U5）；`ui-sidebar-right` 只改分屏标记与样式，自动同步未变，U4 维持；`ui-plugin-manager` 只改详情页描边 `corner-shape`；`ui-conversation` 升级收件箱准入显示与输入栏布局，官方对话整体沿用，无自定义渲染面需要对齐。
- 新增测试：`workspace-intake.test.ts` 覆盖安装目录拒绝 → 确认重发 / 重新选择 / 取消或卸载；`sidebar-controller.test.ts` 覆盖 `acceptInstallationDirectory` 透传。
- 待办：既有 FOLLOW 未做项与 U5 私有状态缺口不变。