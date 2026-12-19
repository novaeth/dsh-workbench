# 长任务与多步流程（workflow）

耗时几十秒以上做成长任务：`mount(deps)` 的 `longTasks` 是宿主给的入口。

六种状态（六态）：运行中 / 停止中 / 待处理 / 已停止 / 已完成 / 失败（`needs-human` 是待处理）。

`deps.longTasks.define({ key, stoppable, stages })` 声明任务；每个 stage 写 `{ id, title, run }`：`run` 的 resolve = 完成、throw = 失败、`ctx.need(intervention)` = 等人、`ctx.skip()` = 跳过。`ctx.child(id, title)` 挂自定义子阶段；要调 flow 就用 `flowInto(ctx, flow, { actions, host: deps.flow })`，flow 的步骤自动成为该阶段的子节点。`start({ workspace, target, payload?, session? })` 起一趟；快照从注册表的 `snapshot` / `current` / `recent` 读。

- 产出、链接、日志、干预都挂在产生它的阶段上：`ctx.artifact` / `ctx.link` / `ctx.log` / `ctx.need`。
- 同一 URL 只出现一次：产物优先，链接去重；事件链接随事件行，不复制进阶段 links。
- 没有整趟级写入口（无 `ctx.root`）：要「整趟的结果」就挂最后一步。回执值只回给模块，不进快照。
- 干预必须有 `hint` / `actions` / `fields` 之一（只有 `title` 抛错）；旧路径用 `ctx.need(intervention, { recheck })`。
- 等待可自动继续：`waitForHuman(ctx, intervention, { check })`；入口、默认值与三种等待见 [WAIT.md](WAIT.md)。
- 停止：`stoppable: true` 且 `run` 看 `ctx.signal`；工作台只对声明可停的任务画停止钮，agent 工具也据此拒绝。
- 列表 / 卡片 / 详情都由工作台从阶段树派生：模块不写 `view`、不轮询。
- `contracts` 查 `define` 的 key / stoppable / stages；`workbench_long_tasks_list` 与 stop 仍共用宿主那一份读口。左栏点与「工作台任务」也读阶段树；结束的行被看到后调 `seen`。

## 多步流程（workflow）

多步、要等待、要重试、要取消、以后还要运行 → 先按 [WORKFLOW.md](WORKFLOW.md) 问用户是否固化。

- 固化 = 宿主半侧的 `FlowDefinition`（类型从 `@dsh-workbench/core/contract` 取）+ `deps.flow.run` + 长任务 + `registerTools`。一次性 = 直接用现有工具 / 命令执行，不建模块。
- 写平台的 flow 工具在清单里 `writes: true` + `needsApproval`；运行前给出对象 / 影响。`deps.flow.check(flow, actions)` 先过；动作里用 `ctx.need(intervention)` 报人工干预节点，`ctx.log` 报进度。
- **agent 节点**：子 agent 读与判断，不写平台；结果进 `steps.<id>`；由看板按钮发起时会附带用户当前会话。见 [WORKFLOW-REF.md](WORKFLOW-REF.md)「4 agent 节点」。
- flow 运行时只走 `deps.flow`，类型只走 `@dsh-workbench/core/contract`；不为 flow 直接 import `@dsh-workbench/shared/host`。不在 flow 里存凭据；不把一次性任务静默固化。
- 工具描述写「运行已固化的 <标题> 流程」；不用它新建 flow。
