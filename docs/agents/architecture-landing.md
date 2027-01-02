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

当前仓库基线（`190fb35c9`，2027-01-02）上，本批 39 条候选已全部按第 4～8 节落地并收尾，工作树干净，收尾冻结树上 `pnpm run check` 20 步全绿；下一轮扫描从本台账与当前 owner 表出发。

2027-01-02 第二批（基线 `09961c44c`）的 38 个主题（B01–B38）也已按同一规范落地并收尾，最终代码 HEAD `6e3e87aae`，工作树干净，收尾文档改动后冻结树上 `pnpm run check` 20 步全绿；下一轮扫描从本台账与当前 owner 表出发。

## 9. 本批收尾台账（2027-01-02，基线 5f71a8573）

本批 39 条全部 landed：01–08 Strong、09–24 Worth、25–39 Speculative；每条候选一个独立提交、一份独立内部 ADR，提交前均在冻结工作树上通过完整 `pnpm run check`（20 步）。最终 HEAD `190fb35c9`，工作树干净；结构化台账见 `private-docs/.scratch/architecture/2027-01-02-landing-closeout.md`。

| id | 等级 | 主题 | commit | ADR | status |
|---|---|---|---|---|---|
| 01 | Strong | 日志前缀收回唯一 owner `hostLogOf` | `346e3fe60` | ADR-0468 | landed |
| 02 | Strong | 同形接口第五波归并到各自 owner | `dfdbb06a5` | ADR-0469 | landed |
| 03 | Strong | 输出截尾规则收进 shared output-tail | `eb592422b` | ADR-0470 | landed |
| 04 | Strong | 宿主时钟接缝补满 hostSide 盲区 | `8634bfbc6` | ADR-0471 | landed |
| 05 | Strong | 手写 deadline 重试改走 wait owner | `7af179bc9` | ADR-0472 | landed |
| 06 | Strong | 依赖落后判定收进 `needBehindOf` | `1b09818f9` | ADR-0473 | landed |
| 07 | Strong | 最新票序号收进 `createLatestTicketSequence` | `2a98ddfab` | ADR-0474 | landed |
| 08 | Strong | `DSH_WB_PNPM` 覆盖值收进 pnpm-command owner | `971363c7b` | ADR-0475 | landed |
| 09 | Worth | 发现页 core peer 兼容判定收回 core-peer owner | `5895279e1` | ADR-0476 | landed |
| 10 | Worth | 值守卫本地副本收回 shared guards | `752edb530` | ADR-0477 | landed |
| 11 | Worth | 自更新两处 profile 清单 reader 收回 `profileManifestOf` | `8c3794a34` | ADR-0478 | landed |
| 12 | Worth | 诊断日志 UTC 日分区键收进 `diagDayOf` | `9bfece1ef` | ADR-0479 | landed |
| 13 | Worth | 页面门禁占用判定收回 hold-refusal owner | `9ebec0a6f` | ADR-0480 | landed |
| 14 | Worth | 状态点档位以 dsh `StateDotState` 为上游 | `c15698e88` | ADR-0481 | landed |
| 15 | Worth | `Deployment` 联合收回 shared contract | `d3b047a45` | ADR-0482 | landed |
| 16 | Worth | JSON 文件读取收口到 `readJsonValue` / `readJsonObject` | `71231d22c` | ADR-0483 | landed |
| 17 | Worth | preflight 路径与协议字面量统一 owner | `65564190e` | ADR-0484 | landed |
| 18 | Worth | README 四节标题改走 shared contract | `d7199078a` | ADR-0485 | landed |
| 19 | Worth | 错误文案统一走 guards，messageOf 门禁扩面 | `bf29911ac` | ADR-0486 | landed |
| 20 | Worth | closed / finished 守卫收回 createLifetime 与 onceOf | `140ccc9bb` | ADR-0487 | landed |
| 21 | Worth | git 失败分类漏网正则收回 `gitFailureKindOf` | `cd4ee652d` | ADR-0488 | landed |
| 22 | Worth | selfcheck 豁免表统一形状并校验真实命中 | `e5d36fcf6` | ADR-0489 | landed |
| 23 | Worth | unit / id 参数族收回 `diy-unit-param` | `51a74961c` | ADR-0490 | landed |
| 24 | Worth | 更正 ARCHITECTURE 的 vitest 假集合与长任务说明 | `c6ce9d311` | ADR-0491 | landed |
| 25 | Speculative | 时刻文案统一走 `clockOf` / `clockStampOf` | `2e24a7083` | ADR-0492 | landed |
| 26 | Speculative | `JsonSchemaProblem` 文案统一走 `problemSentenceOf` | `b831f79f6` | ADR-0493 | landed |
| 27 | Speculative | claim 阻塞规则统一走 `claimBlockOf` | `632246b3d` | ADR-0494 | landed |
| 28 | Speculative | 清理无引用导出并加 selfcheck 判据 | `80115df1c` | ADR-0495 | landed |
| 29 | Speculative | 进页补探收进 `useProbeOnEnter` | `d81979c2e` | ADR-0496 | landed |
| 30 | Speculative | 删除 `SegmentedTabsSm` 过期强转 | `bf68efa87` | ADR-0497 | landed |
| 31 | Speculative | opencli-status 频道版本改走 `channelVersionOf` | `a84373e58` | ADR-0498 | landed |
| 32 | Speculative | 散落同体小函数与同句守卫收进各自 owner | `493b199f4` | ADR-0499 | landed |
| 33 | Speculative | 浏览器扩展 manifest 版本读取收进 shared | `6e10fa45b` | ADR-0500 | landed |
| 34 | Speculative | facts 路由映射改用协议常量 | `8e7bdd356` | ADR-0501 | landed |
| 35 | Speculative | 市场需更新工作台信号改认 `MarketNotice` 枚举 | `6b9eed9e8` | ADR-0502 | landed |
| 36 | Speculative | 工作区稳定短键统一走 `workspaceKey` | `d9ac26cde` | ADR-0503 | landed |
| 37 | Speculative | e2e 等待、提示监听与欢迎关闭收敛到 verify | `a9cba8327` | ADR-0504 | landed |
| 38 | Speculative | shared 目标拆解与展示名统一走 market-shared-target | `dc2511d9a` | ADR-0505 | landed |
| 39 | Speculative | vitest 适配器回填按 fallback 自有键 | `190fb35c9` | ADR-0506 | landed |

### 9.1 收尾核对

- 旧路清零：39 条候选涉及的旧 helper、旧副本、手抄名单与旧导出均已在同一条提交内删除或改为别名；后续由对应 selfcheck / 契约测试 / barrel 生成器守住。
- 门禁：每条候选各自通过完整 `pnpm run check` 20 步（日志 `/tmp/gate-01.log` … `/tmp/gate-39.log` 同批记录），跑前跑后 `git status --short` 一致；收尾 docs 提交前在冻结树上再次通过完整门禁。
- ADR：private-docs `docs/adr/0468-*` … `0506-*` 共 39 份，与候选编号一一对应。
- 增量复扫：本批候选来自最近十个审查会话报告汇总；收尾登记后下一轮扫描从本台账与当前 owner 表出发。

## 10. 第二批收尾台账（2027-01-02，基线 09961c44c）

本批来自十场只读扫描汇总（62 候选 → 39 个主题）：38 个主题全部 landed（Strong 8 / Worth 18 / Speculative 12；B17 并入 B06），W-10 关闭，未落地 0。每条主题一个独立 `refactor:` 提交与一份内部 ADR（0507–0544；B17 另有补记 0523）；提交前均在冻结工作树上通过完整 `pnpm run check`（20 步）。最终代码 HEAD `6e3e87aae`，收尾文档改动后冻结树门禁全绿（`/tmp/gate-closeout.log`）；结构化台账见 `private-docs/.scratch/architecture/2027-01-02-b-closeout.md`。

| id | 强度 | 主题 | commit | ADR | status |
|---|---|---|---|---|---|
| B01 | Strong | JSON 文件读取二次收口（read-json owner 补档 + 调用点迁移 + 门禁） | `8bc29ec04` | ADR-0507 | landed |
| B02 | Strong | 家目录 / 工作台根 / profile 解析收口（data-root owner + S75 扩面） | `c6591fdff` | ADR-0508 | landed |
| B03 | Strong | 同形接口残余（第六波，剔除 DiscoverFilterState 一对） | `8cec0b376` | ADR-0509 | landed |
| B04 | Strong | messageOf 门禁扩面到 scripts / bin | `c44bf92c4` | ADR-0510 | landed |
| B05 | Strong | 值守卫判据按形状扩面（内联 77 处 + 别名副本 16 文件） | `48f370bfc` | ADR-0511 | landed |
| B06 | Strong | 时间口径（时钟接缝 new Date + module-tools ISO + epochOf 下沉） | `1008e6edb` | ADR-0512 | landed |
| B07 | Strong | 通道协议契约两端对齐（常量 + --timeout） | `8913c611b` | ADR-0513 | landed |
| B08 | Strong | 市场测试文件搬回 market/__tests__（77 文件：75 测试 + 2 夹具） | `136f8ce7e` | ADR-0514 | landed |
| B09 | Worth | 门禁扫描面 / 受检包名册 / selfcheck helper | `4011e6b43` | ADR-0515 | landed |
| B10 | Worth | 测试夹具 owner（Translate 桩 / deferred / 定时器） | `c0b730e26` | ADR-0516 | landed |
| B11 | Worth | 带时限等待竞速原语 | `90942d8d9` | ADR-0517 | landed |
| B12 | Worth | pnpm 命令串解析 / argv 拆分 | `c042a5dc7` | ADR-0518 | landed |
| B13 | Worth | 删文件容忍 ENOENT 副本收回 fs-write | `05bf5490f` | ADR-0519 | landed |
| B14 | Worth | 55 个仅测试使用的导出收窄 | `c8b7b9c5e` | ADR-0520 | landed |
| B15 | Worth | DIY 录制 read 轮询改 pollUntil | `4fa72eca3` | ADR-0521 | landed |
| B16 | Worth | module-tools 跨包约定手抄字面量 | `7deb99f0e` | ADR-0522 | landed |
| B17 | Worth | module-tools 接 shared runtime（ISO / JSON） | `1008e6edb` | ADR-0523 | landed |
| B18 | Worth | 发布型 bin need 判定三份 | `6accd604c` | ADR-0524 | landed |
| B19 | Worth | 内核契约供应商字段规则两份 | `ac7033596` | ADR-0525 | landed |
| B20 | Worth | 加模块结果态 4 消费者 | `11ee23c09` | ADR-0526 | landed |
| B21 | Worth | 发现页来源标签 URL / 协议判定 | `c2d3419cb` | ADR-0527 | landed |
| B22 | Worth | 双语 {zh,en} 类型 9 份声明 | `adaf2a381` | ADR-0528 | landed |
| B23 | Worth | hold 拒绝码联合 | `1302d794e` | ADR-0529 | landed |
| B24 | Worth | launcher-guard semver 双实现 | `59b3d15b1` | ADR-0530 | landed |
| B25 | Worth | 对外 ARCHITECTURE.md 清理（§13 归属台账 + ADR 引用 / §10 门禁 / selfcheck 细节迁 private-docs） | `1be6f6930 + 23d9c23d5` | ADR-0531 | landed |
| B26 | Worth | shell 引号规则两份手写副本 | `21ecdf9fe` | ADR-0532 | landed |
| B27 | Spec | CardView section 名单三份 | `8843dd52b` | ADR-0533 | landed |
| B28 | Spec | 同体小函数残余（envValue / shortOf / abortError / readText / cacheFlag / isTestSource / 清记录） | `da59344f0` | ADR-0534 | landed |
| B29 | Spec | e2e 欢迎弹窗第二助手 | `da9ea130a` | ADR-0535 | landed |
| B30 | Spec | installToolResultEffects 仅测试在调 | `5b7c586c2` | ADR-0536 | landed |
| B31 | Spec | escapeRegExp 4 处 | `d8e63c3a3` | ADR-0537 | landed |
| B32 | Spec | ApiResponse 成功分支 as unknown as T | `eaea27427` | ADR-0538 | landed |
| B33 | Spec | 可订阅快照原语 5 套接口 | `958d7b92a` | ADR-0539 | landed |
| B34 | Spec | diag 路由 6 处拼串 | `5281c8d65` | ADR-0540 | landed |
| B35 | Spec | 默认命令输出上限 8MB 两份 | `5a9a392d8` | ADR-0541 | landed |
| B36 | Spec | 目录遍历 30+ 份本地 walk | `b7a147d09` | ADR-0542 | landed |
| B37 | Spec | plugin-dir 裸 console.warn | `7c06e9cbe` | ADR-0543 | landed |
| B38 | Spec | registerPromptText 8 位置参数转接头 | `6e3e87aae` | ADR-0544 | landed |

### 10.1 关闭与未落地

- W-10 默认 npm 源 / 公网主机表：closed（#06 已判否，官方 npm 源字面量各包用途不同，不是同一规则；本轮复核不满足单一来源门槛）。
- S-03 中 `DiscoverFilterState ↔ MarketEntryFilterState` 一对：前轮已判否，剔除出 B03。
- B17 module-tools 接 shared runtime：复核无剩余改动，并入 B06（`1008e6edb` / ADR 0512），另补 ADR 0523 留档。

### 10.2 收尾核对

- 旧路清零：B36 全仓 30+ 份本地 walk 改为 `walkFiles` 单一 owner（`packages/shared/src/host/runtime/fs/walk.ts`），`sourceFilesOf` / `moduleSources` 复用同一 owner；B37 `plugin-dir` 日志改走 `logLineOf` 并补宿主侧 console 首参判据；B38 删除 `registerPromptText` 位置参数转接头，3 处调用直入具名 `PromptSectionOptions`。
- 门禁：B36 增补 `directory-walk` 能力登记与 `walk` 单测，B37 增补 `log-prefix` 第二条检查与单测；其余机械约束沿用对应 ADR / selfcheck 判据。
- 文档边界：B25 已把归属台账与内部细节移出对外 `ARCHITECTURE.md`（ADR 0531），本批收尾不向公开架构文档写回内部台账 / ADR；内部细节补记在 `private-docs/docs/architecture-internals.md`。
