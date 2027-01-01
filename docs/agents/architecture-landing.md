# 架构落地规范

这份规范约束“架构评审之后怎么落地”，避免每轮扫描都提出同一类问题、每轮重构都停在新增 owner。
外部架构评审技能只负责发现候选；**候选是否成立、怎么落地、何时算完成，以这份规范和仓库现有门禁为准**。

## 1. 基线与词汇

每次评审或重构开工前，先固定基线：

- 当前分支与 HEAD、干净工作树（记下 `git status --short`）；
- [`ARCHITECTURE.md`](../../ARCHITECTURE.md)：当前已落地的结构与 owner 登记；
- [`CONTEXT.md`](../../CONTEXT.md)：领域术语唯一来源（外部技能里的 glossary 在仓库就是这份）；
- 内部 ADR 与工单：已做过的决定、明确不做的方向、正在兼容窗口里的契约；
- 当前全仓源码：**以当前源码为准**，不以历史提交热点代替全仓扫描，也不直接沿用旧报告里的证据。

讨论结构时使用同一套词：**module**（模块）、**interface**（接口）、**depth**（深度）、**seam**（接缝）、
**adapter**（适配器）、**leverage**（杠杆）、**locality**（局部性）。判断一个可疑浅模块时做 **删除测试**：
删掉它会让复杂度集中，才是可深化的信号；只是把复杂度搬家不算。

## 2. 候选成立门槛

一个候选只有同时满足下面几条，才允许进入排期：

1. **有当前证据**：文件与行号、重复的 owner / 规则 / 文案 / 依赖袋 / 手写状态机，且在干净的当前 HEAD 上复核过。
2. **通过删除测试**：说明删掉浅接口后复杂度会集中到哪里，而不是换一层转发。
3. **有明确的新 owner**：概念名（使用 `CONTEXT.md` 的术语，没有就先补术语）、interface 是什么、
   interface 后面藏住什么、调用方只需知道什么。
4. **有旧路下线方案**：旧实现、旧入口、旧调用点清单和数量；只新增 owner、不删旧路的，不接收。
5. **有测试面**：说明现在缺的是哪类测试，新测试从哪个 interface 驱动，哪些测实现的镜像测试应删除。
6. **和已有决定对齐**：查过 `ARCHITECTURE.md`、`CONTEXT.md` 和内部 ADR。与 ADR 冲突时必须在候选里标出并说明重开理由；
   已被明确拒绝或已由其他 owner 覆盖的，不重复提案。
7. **去重与归并**：同一根因的多个报告条目合并成一条；候选内不混两个无关概念。

报告中的严重度只用于排序，不改变落地标准：

- **Strong**：证据齐全、owner 与旧路清单明确，可直接排期；
- **Worth exploring**：方向成立但 interface / 兼容方案还要设计；
- **Speculative**：只登记，没有当前证据不实施。

## 3. 落地顺序与 WIP

- 按依赖和域排序，不按报告编号东挑一条西挑一条；同一域一次只推进一个 candidate（WIP = 1），
  前一条旧路没清零，不新开同域的下一个 owner。
- 跨层契约类优先补兼容故事，再改接口；内部实现类默认在同一提交里删旧实现。
- 每条候选独立提交；提交前在冻结工作树上跑完整门禁，跑前跑后各记一次 `git status --short`。
- 禁止为了让门禁变绿而跑 `duplication:accept`、放宽规则或改基线，除非拿到用户明确同意。

## 4. 完成定义（DoD）

“新增 owner + 局部测试绿”不算完成。一条候选必须同时交付：

1. **单一 owner**：同一条规则、文案、实现、依赖袋、生命周期只留一处；在 `ARCHITECTURE.md` 里写明 owner 段落。
2. **旧路清零**：旧实现/旧入口在当前候选内删除；确需兼容窗口时按第 5 节处理，不允许无限期并存。
3. **调用点归零**：全仓引用核对结果附在提交/说明里，不能只迁移当前遇到的几处。
4. **测试落在 interface 上**：新测试通过新 interface 驱动；被双实现镜像出来的测试一起删掉，不保留两份实现测试。
5. **单一文案 / 配置来源**：涉及报错、提示、词表、依赖清单的，收进唯一来源（如 i18n 词表、契约导出）。
6. **规则进门禁**：能机械检查的约束在同一候选补进对应门禁（见第 6 节）；确实无法机械检查的，
   在内部 ADR / 工单写明原因和人工检查项。
7. **文档同步**：结构变化改 `ARCHITECTURE.md`；新术语改 `CONTEXT.md`；有取舍的决定补内部 ADR。
   公开文档不链接私有仓。
8. **验证完整**：目标包测试、typecheck、shared barrels/build（如适用），再跑根 `pnpm run check`；
   结果附日志与冻结树状态。

## 5. 兼容窗口规则

默认在同一个候选里删除旧路。只有满足任一条才允许兼容窗口：

- L1↔L3 契约或对外可安装适配器协议需要升版本；
- 跨包发布产物必须先跟随发布节奏；
- 外部适配器/模块作者需要迁移说明。

兼容窗口必须写清五件事，并随候选一起提交：

1. 新版本号或契约标识（例如 `ADAPTER_SET_API_VERSION` 升版，`SUPPORTED_*` 同时列出新旧版本）；
2. 旧形状在新版本里怎么处理（忽略、适配、拒绝要明确），不能静默丢行为；
3. 新调用方只许走新入口，并加门禁或扫描防止回流；
4. 窗口的关闭条件与责任人/工单（不能写“以后再说”）；
5. 旧版与新版各有一条契约测试。

窗口期内的入口只允许保留在公开契约允许注释的成员上或文档里，内部代码不加解释性注释。

## 6. 防回流门禁矩阵

每条候选落地时，按下表判断是否补门禁；能不靠人记的，一律进自动检查：

| 问题类型 | 落地手段 |
|---|---|
| 双实现 / 双 owner | 删除旧实现与镜像测试；`ARCHITECTURE.md` 登记 owner；必要时加 arch 规则禁止反向依赖 |
| barrel 打包导出死代码 | `barrels.mjs --check` 校验显式名字表与零引用导出 |
| 契约外第二份方法表 / 形状嗅探 | 收进契约导出或形状模块；补契约测试与 arch/selfcheck 规则 |
| 镜像依赖袋 | 能力分组运行对象；内部只收能力组或 `Pick`，不再新增平铺字段清单 |
| 手写生命周期 / 最新票序号 | 收进共享 `Lifetime` 类 owner；补 selfcheck 判据禁止新增手写形态 |
| 文案双源 / 报错分叉 | 收进词表或单一裁决模块；跑 `check:copy:strict` 与 i18n 测试 |
| 重复代码块 | 抽共享模块或删掉旧实现；不新增 `.jscpd-baseline.json` 条目 |
| 幽灵契约 / 未注入回退文案多份 | 收窄契约；回退件与文案只留一份，补兼容版本测试 |

规则：**架构优化不能只带来一份报告，至少要让下一次检查能自动拦住同类退化。**

## 7. 流程：从评审到收尾

1. **固定基线与复扫**：按第 1 节读当前源码与已落地登记；旧报告条目逐条在当前 HEAD 复核，
   已解决/失效的直接关闭，不再带入排期。
2. **候选报告**：按外部评审技能把候选写到系统临时目录的 HTML，不写进仓库；每张卡包含文件、问题、
   方案、收益、前后图和严重度；附“旧路删除清单”与“验收口径”。
3. **Grilling**：选定候选后先谈约束、依赖、interface 形状、interface 后藏什么、哪些测试保留；
   术语定稿写 `CONTEXT.md`；取舍写内部 ADR；被拒绝且理由对后续评审有用的，记录拒绝原因，避免再提。
4. **单条落地**：按第 4 节实现与验证；若发现候选需要拆分，拆成独立候选，不把半成品挂在主线上。
5. **收尾登记**：把候选状态标为已落地 / 已关闭 / 明确不做，记录 owner、门禁、ADR、提交；
   未完成项不得只留“复核未落地”。
6. **下一轮扫描**：先看上一轮收尾登记和当前 owner 列表，只报仍成立且未处置的问题。

候选状态台账字段（放在内部工单里）：`id`、`baseline(HEAD)`、`evidence(file:line)`、`owner`、
`old-path-removal`、`gate`、`ADR`、`commit`、`status(open|accepted|landed|closed|rejected)`、`reason`。

## 8. 批次收尾判据

一个批次只有在下面全部满足时才能宣布结束：

- 该批候选全部落地，或已有明确关闭/拒绝结论；
- 每个已落地候选的旧入口在源码中零调用，兼容窗口要么关闭，要么有明确关闭条件；
- `ARCHITECTURE.md`、`CONTEXT.md`、内部 ADR/工单已同步；
- 能机械检查的约束已进门禁；
- 冻结工作树上完整 `pnpm run check` 通过，工作树干净；
- 用同一套规范做一次增量复扫：没有新的 Strong 候选，Worth 候选逐条有状态，Speculative 只登记。

当前仓库基线（`62a09b98f`，2027-01-01）上，本批 17 条 Strong 已全部按第 4～8 节收尾，工作树干净，冻结树上 `pnpm run check` 20 步全绿；增量复扫没有新的 Strong 候选。

## 9. 本批收尾台账（2027-01-01，基线 62a09b98f）

### 9.1 Strong（全部 landed，旧路清零）

| id | owner / 主题 | commit | ADR | status |
|---|---|---|---|---|
| 01 | 市场索引仓库 git 原语单一 owner | `cfb13adff` | ARCHITECTURE owner 段 | landed |
| 02 | needs 供给面谓词收进契约导出 | `411016a93` | ARCHITECTURE owner 段 | landed |
| 03 | 工坊首会话单一 owner | `8f77aa890` | ARCHITECTURE owner 段 | landed |
| 04 | 共享 `createLifetime` 生命周期 owner | `5147eef74` | ADR-0449 | landed |
| 05 | 看板拖拽状态机 `board-drag` | `f158591aa` | ARCHITECTURE owner 段 | landed |
| 06 | 发布请求与审批共用 `publish-rule` | `e56f79105` | ARCHITECTURE owner 段 | landed |
| 07 | 时间接缝铺满（timer / clock） | `24ac51291` | ARCHITECTURE owner 段 | landed |
| 08 | 发布包名册单一模块 | `6b675ae9f` | ARCHITECTURE owner 段 | landed |
| 09 | `DataReader` 收窄为 `read + plan`，适配器协议 v3 兼容窗 | `0bc29373e` | ADR-0461 | landed |
| 10 | 安装失败文案收进词表单一来源 | `b364d84bf` | ARCHITECTURE owner 段 | landed |
| 11 | 供给结果收成带名字的回复契约 | `19ebb339f` | ARCHITECTURE owner 段 | landed |
| 12 | 写入失败信封单一契约 | `83a32567d` | ARCHITECTURE owner 段 | landed |
| 13 | 删除无人读取的 `host.lock` 与失实启动效果 | `3e0a15267` | — | landed |
| 14 | 页面脚本读路径收进 `scriptedPage` 深模块 | `b26c8d14c` | ARCHITECTURE owner 段 | landed |
| 15 | `host-internal/base` 拆成 19 个按概念具名入口，死导出清零 | `62a09b98f` | ADR-0462 | landed |
| 16 | 市场写路径收拢为单一 `MarketWriteRuntime` | `7b158b4fb` | ARCHITECTURE owner 段 | landed |
| 17 | 六个模块级单例收进运行时对象 | `52fd1bdc2` | ARCHITECTURE owner 段 | landed |

收尾复核：17 条合计 17 个独立提交；每条都曾在冻结树上通过完整 `pnpm run check`（04 / 09 / 15 日志分别在 `/tmp/gate-04.log`、`/tmp/gate-09d.log`、`/tmp/gate-15c.log`）；最终 HEAD `62a09b98f` 上 `git status --short` 为空、核心 selfcheck 222/222、module-tools selfcheck 167/167、重复代码 4.65% 无新增克隆、`check:release-artifacts` 720 份产物通过。

### 9.2 Worth（逐条 open，保留候选不阻塞收尾）

| id | 主题 | status | reason |
|---|---|---|---|
| 18 | 同形接口第三波（7 对） | open | Worth；需要逐对确认 owner，未升级为 Strong |
| 19 | 页面可见性监听收成一个模块 | open | Worth；四处监听仍在，保留候选 |
| 20 | 录制阶段 `PHASE_WORD` 两份 | open | Worth；两份词表仍在 |
| 21 | `cordis.patch.yml` 路径单一 owner | open | Worth；仍有局部路径拼接 |
| 22 | 市场行：一份事实、三套状态词表 | open | Worth；状态词表仍分散 |
| 23 | 市场行 WeakMap 种子 finalize | open | Worth；与 ADR-0203 相关，保留现状 |
| 24 | 宿主启动胶水进 ctx 闭包 | open | Worth；需要拆分判定与副作用，留待下批 |
| 25 | 启动检查 26 键匿名选项袋 | open | Worth；启动检查 seam 尚未收窄 |
| 26 | `workbench:self` 与自更新目标判定重复 | open | Worth；8 个文件仍有散点 |
| 27 | 侧栏折叠全局类名广播 | open | Worth；`wb-collapsed` 仍在样式里 |
| 28 | 共享 HTTP 运行时宽而浅枢纽 | open | Worth；`http.ts` 仍有 481 行 |
| 29 | 页面响应规格契约与探测两份 | open | Worth；两处响应规格尚未合并 |
| 30 | `installed-module.ts` 六概念混住 | open | Worth；仍 475 行 / 17 导出 |
| 31 | ARCHITECTURE owner 表旧 rightbar 路径 | open | Worth；文档路径仍有 history 改名残留 |
| 32 | 设置行乐观覆盖四份手写 | open | Worth；四处回退逻辑仍在 |
| 33 | 工具家族表 Runtime unknown 强转 | open | Worth；类型擦除仍在 |
| 34 | 路由表不拥有路径到载荷 | open | Worth；宿主 / 浏览器两组注册仍各说各的 |
| 35 | `pnpm-workspace.yaml` 负责方 | open | Worth；仍缺单一 owner |
| 36 | 工坊骨架工具链版本表手抄 | open | Worth；版本表仍手抄 |
| 37 | 发布判据 `release.mjs` 1245 行 | open | Worth；用例与夹具同住一 module |
| 38 | `design-docs.mjs` 生成与判据两半 | open | Worth；仍需拆分 |
| 39 | 录制阶段同步 page → store 两份 | open | Worth；两份同步规则仍在 |
| 40 | 启动闸门 `gate-dom` 缺节点描述测试 | open | Worth；`gate-dom` 306 行仍无直接测试 |

### 9.3 Speculative（仅登记，不排期）

| id | 主题 | status | reason |
|---|---|---|---|
| 41 | 散落小同文（cacheFlag / envValue / ENOENT 清理） | open | Speculative；仅登记 |
| 42 | 工具输出文本渲染两份 | open | Speculative；仅登记 |
| 43 | @ 引用回填重试循环 | open | Speculative；仅登记 |
| 44 | 旧审批口径与 writeTool 文本解析 | open | Speculative；仅登记 |
| 45 | kit 与 primitives 的 `--file / --files` 判据 | open | Speculative；仅登记 |
| 46 | relativeTime 四兄弟两套分档 | open | Speculative；仅登记 |
| 47 | 覆盖率门禁看不到 core 一半源码 | open | Speculative；仅登记 |
| 48 | React 订阅接缝 35 处 direct useSyncExternalStore | open | Speculative；仅登记 |

### 9.4 增量复扫结论

按第 1、2、8 节在当前 HEAD `62a09b98f` 复核：旧条目的 5 条 Strong 遗留（01 / 04 / 09 / 15 / 16）均已落地且旧入口零调用；`host-internal/base` 已删除且 `barrels --check` 拒绝死导出 / 漏登记；`createLifetime` 自检禁手写旗标；`DataReader` v3 契约与 v2 关闭条件已登记到 ADR-0461 与工单；`MarketWriteRuntime` 单一 owner。当前源码重新抽样（`host-internal` 顶级项 19 / arch 上限 20、核心最大生产文件 530 行且 M03 通过、selfcheck 与 arch 全绿、重复代码无新增克隆）没有发现满足第 2 节七条门槛的新 Strong 候选。Worth 逐条有状态、Speculative 只登记，本批满足第 8 节收尾判据。后续评审从本台账与当前 owner 表出发，只接受仍成立且未处置的候选；不得把本台账里的 Worth / Speculative 当作新问题重复报告。
