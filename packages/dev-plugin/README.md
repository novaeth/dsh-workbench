# @dsh-workbench/dev-plugin（私有）

dev 期 dsh 夹具插件。不发布。

夹具里的市场动作元数据（verb / kind / landing / journal target）只查 shared 的 provision 规格表，不另写一份（ADR-0256）。
夹具的市场活动终态与结果共用 shared 的 `isTerminalActivityStatus` / `activityOutcomeOf`（ADR-0270）：module / plugin 结果归一为 installed / removed（update 不产出 updated），workbench 目标只在 succeeded 时为 ok，spec 目标按包名拆出 `@scope/pkg@1.2.3`，migrating / dismissing 跟随真实宿主。

## 它做什么

- 宿主侧：用 dsh webServer 的 exact 路由接管 /workbench/api/* 里需要假的端点；
  没接管的请求继续落到真工作台前缀处理器。
- 浏览器侧：侧栏的面板列表里有一项「调试场景」，点开是 dsh MenuSurface（portal 到 body）的浮层面板，点外部/按 Esc 关闭，按落点分组、默认折叠（当前场景所在组自动展开并高亮），展开状态在关闭/重开之间保留；行用 dsh Button；启动页场景右上角还有一个 dev-only 的「退出启动页」，卡在 gate 里也能切回真宿主；右上角「重置」切回真宿主（市场状态矩阵 / 市场读失败 / 工作台 / 模块市场 / 面板 / 面板配置 / 添加模块 / 启动页 / 通用）；也可用 ?wbScene=… 直接进某屏，应用后地址栏会清掉（当前场景在服务端）；「真实」把接管全部摘掉。
- 默认不接管：dev 起来仍是真宿主；选场景才激活。

## 场景

src/host/scenes/ 一个文件对应页面上的一组：market-matrix / market-read-failure / market-slow / market-workbench / market / panel / panel-config / add-module / boot-gate / long-task，
另有 `market-audit.ts` 一组「审计复现」（见下），共 168 个场景（由旧 dev-fixtures 反建 + 审计验收补充），每条显式带 `group`。scenes.ts 只负责拼起来变成 World；每屏都过 validateWorld。
「市场进行中」补 journal 进度与终态（待重启 / 未确认 / 中断 / 确认中 / 插件更新），另有一条 `market-legacy-journal`：快照里那条记录只有 kind/status/result（没有 verb/outcome），用来盯旧 journal 读取与「不补弹历史 toast」。
「电脑卡 · 网络慢」是慢机 / 慢网的独立一组：工作台自更新（排队 / 进行中 / 待重启）、安装 / 更新 / 卸载（排队 / 进行中 17–45 秒 / 落地确认 / 待重启 / 成功），
以及交叉（安装 + 更新、更新 + 卸载、自更新 + 安装 + 检测、三个动作同屏、确认中、插件更新、成功 + 进行中）；每条都走成功路径，不摆失败；
慢只由 `startedAt` 与 `serverNow` 的真实差值（>15 秒）判出来，不写死文案。
`slow-live` 是**可交互**的那条：写行为走 `writes.provision = { kind: 'live', ms: 20000 }`，点安装 / 更新 / 卸载 / 更新工作台会真的等 20 秒，
期间快照带 `working` activity（客户端每 1.5 秒轮询一次），到点改世界并回 `change`；面板上看到的是现场进度，不是预先摆好的静态态。
「市场状态矩阵」一行一个场景；工作台那一行的状态（待重启 / 待迁移 / 重启会回退）与它的失败卡（损坏 / 自更新失败 / 重装失败）落在「工作台」组；清单读不出共用一条（`panel-manifests-failed`），市场侧另用 `market-unreadable` 表示逐条读不出。
「市场读失败」专补快照读口：连不上（回的不是 JSON）、超时（回超时信封，不用真等）、回了错误（HTTP 503）、操作记录损坏，
分别对应市场页顶部那张失败卡与那行提示；路由故障走 World 的 `faults`，已装清单与快照路由同样认。
客户端快照读 2 分钟 abort；超时态用静态信封演，不真挂 2 分钟。
「长任务」把六态（运行中 / 等人 / 等待登录 / 完成 / 失败 / 停止）与进度、干预回执、链接、看过/没看过、分组计数穷举成一组场景；
「官方与自定义」是左栏档位的对照：同一份数据在「官方」和「自定义」各看一遍——底栏「工作台任务」行的位置与换行（「调试」那行只在调试进行中出现）、市场入口的「有新版本」是行尾标签（自定义、宽栏）还是图标上的点（官方）。档位在工作台设置里改「会话列表」，保存后整页刷新；两个档位都能打开「调试场景」。切档位会让夹具插件随 profile 一起重载、回到「真宿主」，切完重新选一次场景。
另有几屏专攻结构：嵌套两层与「4 个子阶段自动折叠」（`long-task-tree`）、重试次数 / 跳过 / 失败落在子阶段（`long-task-retry-skip`）、
产出与链接超 5 条的上限（`long-task-overflow`）、只有标题或只有一个动作的裸干预（`long-task-bare-need`）、
同 target 跨两个工作区（`long-task-multi-workspace`）。看板上那张「夹具模块」卡片里画的是同一单元的长任务区
（`LongTaskSection`，与模块作者摆进自己卡片的那份同源），底部「工作台任务」入口的徽标取最重一档。
行的 `current` / `intervention` / `why` 不手写：夹具与真宿主共用 `longTaskRowOf` 从快照推导。
右栏详情是客户端内存态，场景换了就会清掉；要预览「这一趟已经没了」，场景可以带 `detail: { unit, id }`——
切换时夹具把它写进 `?wbLongTask=unit:id`，工作台启动时按这个参数打开详情（`long-task-detail-gone` 用的就是这条）。
卡片把 `workspace` 传 `null`：场景里的工作区是假的（`/repo`、`/repo-two`），浏览器的当前工作区仍是真宿主那一份，
按工作区过滤会把每一行都筛掉，卡片就只剩一个空壳。
`面板` 是清单读取中、八张卡、崩卡、卡片内层；`面板配置` 是浮层里的行、开关、徽标、拖动与插件。

## 审计复现

「审计复现」是 2026-12-05 市场中间态审计报告专组，一屏一条，**动作由你来点**：夹具按**修复后**的宿主时间线把「操作 → 进行中 → 落地 → 终态（成功 / 失败 / 取消 / 待重启 / 未确认 / 刷新后）」整段演出来，用来验收修复，没有预置的静态中间态。

- `audit-uninstall-lock`（P0-1）：点 jenkins 的「卸载」并确认 → 行短暂「正在卸载…」，约 1 秒后消失；argocd 的按钮与开关随之解锁，不留幽灵行。
- `audit-dependency-lock`（P0-2）：点 cmdb 的「更新依赖」→ 「正在更新…」与 15 秒慢文案可见；约 2 秒后依赖到最新、整栏解锁。
- `audit-failed-success`（P0-3）：点 cmdb 的「更新」→ 约 2.5 秒失败卡出现且不再与进度并存；F5 后失败卡仍在。
- `audit-cancel-install`（P0-3 / 3.3）：添加模块点安装后立刻点「取消安装」→ 按钮「正在取消…」，结果屏「已取消」，模块不会出现在清单。
- `audit-restart-spec`（P0-4）：添加模块安装到需要重启 → 行显示「未生效 · 重启后生效」，侧栏徽标也提示。
- `audit-landing-timeout`（3.1）：点更新、快照每次 2.5 秒 → 读不再被轮询打断，进度照常推进，不出现 `transport` 失败卡。
- `audit-unconfirmed`（3.1）：点更新 → 约 8 秒后行仍留在已安装，只标「状态未知」。
- `audit-working-forever`（3.2）：点更新、写请求不返回 → 界面一直进行中；宿主 10 分钟后把它标成中断（这条要等 10 分钟，或看单测）。
- `audit-poll-abort`（3.2）：点更新、快照每次 2.5 秒 → 1.5 秒轮询不再 abort 读，15 秒慢文案出现，30 秒回包后完成。
- `audit-restart-update`（P2）：点更新到「待重启」→ 更新按钮不再出现。
- `audit-two-failures`（3.1）：两行各失败一次 → 打开任一行详情都能看到它自己的失败卡。
- `audit-update-all`（3.5）：插件区「全部更新」→ 一失败一成功，失败那行留下错误卡（不再被下一次点击吞掉）；第二笔落地前按钮不可点。
- `audit-build-approval`（3.5 / 批准）：点「更新」→ 宿主已 journaled 的 build-blocked 仍留本地「允许并更新」卡（待批准名单 esbuild），刷新后只剩普通失败行。
- `audit-batch-all-ok`（3.5 / 批量）：两个插件都成功 → 只出一条「已更新 2 个」，中途不弹单条。
- `audit-bin-origin`（3.3 / 依赖）：更新 bin 依赖（`shared:bin:gitops`）→ 进度与失败按 origin 挂回 cmdb 行，不落到不存在的依赖行。
- `audit-reinstall-toast`（3.5 / 词表）：版本不一致的行点「重新安装」→ 成功 toast 说「已重新安装」，不是「已更新」。
- `audit-self-update-swap`（工作台自更新）：点工作台行的「更新」→ 约 1 秒 profile 已经指到新版、marker 落「待重启」，可命令还在等 app 重启：行上只许留「新版本已就绪，重启 {host} 后生效」那一句，右边不许再转「正在更新…」；约 3.5 秒命令回包、落地读还没确认，仍旧只留那句；约 6 秒落地读落实。「进度」与「重启后生效」永远不同时出现。

场景可以带 `flows`：键是动作名（也可写成 `动作:unit/name/id` 精确到一行），值是 `{ target, kind, landing, phases }`。
每个 phase 用 `at`（相对触发的毫秒数）定时间点，能改 activity 状态、加落地读、记待重启、改 World、回写包；
带 `respond` 的那一步发出写请求的 HTTP 回包，没有 `respond` 就一直挂着（`audit-working-forever` 用的就是这条）；
`onCancel` 的那一步在收到 `cancel-install` 时执行。改完 dev-plugin 要重建并重启工作台才会生效：
`pnpm --filter @dsh-workbench/dev-plugin run build`。

## 真慢动作

夹具不跑真命令，安装 / 更新 / 卸载的「慢」要在真宿主上造：

```bash
DSH_WB_SLOW_COMMAND_MS=20000 pnpm run dev
```

设了这条之后，每次安装计划真正执行前都先等 20 秒（[market-install-run.ts](../core/src/modules/panels/model/market-transaction/market-install-run.ts)）；
journal、进度、5 分钟超时、清单变化都还是真的。想更接近网络慢，再叠加系统级限速或慢 registry；不设就是 0，不影响正常开发。

## 已知限制

- core 的 /workbench/events 不能覆盖；浏览器里切场景成功后整页 reload，确保市场等 fact 缓存重新取数；非浏览器环境退回推一帧新 epoch；
- prefs/panels 用更深的 exact 路径接管；prefs 其余键仍走真宿主。

## 命令

pnpm --filter @dsh-workbench/dev-plugin run build
pnpm --filter @dsh-workbench/dev-plugin test
