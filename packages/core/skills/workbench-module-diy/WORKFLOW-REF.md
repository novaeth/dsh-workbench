# Workflow 参考：写法、形状与 agent 节点

只在要固化 workflow、写 flow 代码或用 agent 节点时读；先看 [WORKFLOW.md](WORKFLOW.md) 的第 1、2 节。

## 3 怎么写

只走宿主 kit（`mount(deps)` 的 `deps.flow`）与 `@dsh-workbench/core/contract` 的类型：`FlowDefinition` / `FlowStep` / `FlowValue` / `FlowPredicate` 从包取；调 `deps.flow.createActions()` / `deps.flow.check()` / `deps.flow.run()`。完整工具与长任务签名见 [LONG-TASK.md](LONG-TASK.md)。

```ts
import type { FlowDefinition, UnitModuleFace } from '@dsh-workbench/core/contract';

const flow: FlowDefinition = {
  id: 'release',
  title: '发布',
  target: { $ref: 'in.env' },
  steps: [
    { id: 'read', action: 'read' },
    { id: 'wait', action: 'wait',
      poll: { everyMs: 5000, maxMs: 300000, until: { $eq: [{ $ref: 'value.state' }, { $lit: 'done' }] } } },
  ],
};

export const face: UnitModuleFace = {
  unit: 'release',
  mount(deps) {
    const actions = deps.flow.createActions();
    actions.register('read', async () => ({ ok: true }));
    actions.register('wait', async () => ({ state: 'done' }));
    return { routes: {}, registerTools: () => [] };
  },
};
```

在模块 `mount` 里：

- **优先用 `createFlowTask({ key, flow, actions, flowHost: deps.flow, longTasks: deps.longTasks, tool })`**（`@dsh-workbench/shared/host`）：它做 `flow.check`、建长任务注册表，返回 `{ runs, start, tool }`；`tool.execute` 与 `start` 共用同一实现，`runId` 参数自动支持「只看那条」。
- 长任务用 `deps.longTasks.define({ key, stoppable, stages })`；阶段里调 flow 用 `flowInto(ctx, flow, { actions, host: deps.flow })`，步骤自动成为子节点；只有要自定义多阶段树才手写 `define`。
- `registerTools()`：**调用时才注册**，返回一组清理函数（卸载 / 热换时逐个调，不是"注册函数数组"）；里面 `tools.register(tool)`，`execute` 里 `start` 或 `runs.start`，返回 `{ ok, runId, status, text }`，再按 `runId` 查。清单 `dsh.workbench.tools` 每条必须在这里有同名注册；没有工具就 `() => []`。
- 写平台的工具：清单 `writes: true` + `needsApproval`（含 `headline`）+ 客户端 `approval.plan`；动作里不自己再问。校验：`deps.flow.check(flow, actions)` 有问题先修，不安装。
- **数据步骤**：`{ id, title?, data: RequestPlan, when?, retry? }`，内联 plan；结果摊平为 `{ key, rows }` 挂到 `steps.<id>`，失败时 `failedStep` 指向该步。不支持 `poll` / `forEach`；`plan` 失败即该步失败，auth 自动进 `needs-human`（带登录链接）并在原地重试。plan 写法见 [DATASOURCE.md](DATASOURCE.md)；分页、HTML 表格写在 plan 里。
- **等人可以自动继续**：动作里 `await waitForHuman(context, intervention, { check })`（`@dsh-workbench/shared/host`）；`check` 返回「处理完了没有」，只给它就按默认节奏复查；要回执就用 `fields` + `answer`（此时不跑自动探测）。不在长任务桥下的裸 run、`forEach` 步骤、节点已结束都立即抛错；干预只有 `title` 也直接抛。

可运行样板：`dsh-wb-module init --template diy` 生成的模块里那把 `__UNIT___run`（`createFlowTask` 把工具 + 长任务 + 动作路由收成一份实现）。

### v0.1 能用的形状

| 需要 | 写法 |
|---|---|
| 等 / 轮询 / 超时继续 | `poll: { everyMs, maxMs, until }`；`poll.onTimeout: 'continue'`，后面用 `when: { $not: { $exists: … } }`；不限时 `maxMs: 0` |
| 逐项 / 子流程 / 多跳读 | `forEach` 与 `poll` 同步；`{ id, flow: subFlow, with }` 结果在 `steps.<id>`；`{ id, data: RequestPlan }` 结果在 `steps.<id>`，默认先打开 origin（`open: false` 可关） |
| 提前结束 / 步骤链接 / 行尾链接 | `flow.stopWhen`；`ctx.log('…', [{ href, text }])` 每步 ≤3、只认 `http(s)`；长任务快照 `links`（≤3）与卡片覆盖按 `href` 合并去重 |
| 产出 | 长任务快照 `artifacts`（`{ text, href?, sha?, meta? }`，≤3），详情单列「产出」，不写入 `links` |
| 步骤归并 | 同一 `stepId` 只留一行（结果覆盖进行中），`attempt` 记第几次；不传 `stepId` 逐条平铺 |
| 人工干预 / 登录 | `ctx.need(intervention)`（`title` 说清做什么，可带 `hint` / `actions`）停到 `needs-human`；要「我处理完了」按钮给 `{ recheck }`，要回执表单给 `fields` + `submitLabel` + `answer(values)`（值不进快照）。登录是等待阶段动作：`ctx.need({ title, actions: [{ kind: 'open-url', url }] })`，flow 的 `needs-login` 事件也被桥翻成同样干预节点 |

分支（`already_merged` / `can_merge` / `REVIEW_WAITING`）写在动作里；flow 只保留稳定的外层顺序。

## 4 agent 节点（读与判断）

流程可有一类步骤让子 agent 读、判断、起草；它**不写平台**。

```ts
{ id: 'review', title: '评审', agent: { prompt: { $ref: 'steps.diff' }, schema: {
  type: 'object', properties: { verdict: { type: 'string' }, reasons: { type: 'array', items: { type: 'string' } } },
  required: ['verdict'] } } }
```

- **什么时候用**：这次能不能发、构建为什么失败、这批工单怎么分诊、变更有没有风险、起草评论或发布说明。判断依据：**这步做错了，用户要「重新执行」还是「说明原因」**——后者才是 agent；要「代为执行」就用动作步骤 + 审批。
- **结果进 `steps.<id>`**：没 `schema` 是一段文本（最后一条回复），有 `schema` 是那个对象；后续用 `$ref: steps.review.verdict` 取。`ok` 行带摘要（结果首行，≤40 字）。
- **输入**：`prompt` 是值表达式，从 `in` / 前面 `steps` / `forEach` 的 `item` 取；子 agent 是全新会话，看不到聊天记录，**prompt 必须自包含**。
- **不能做**：不写平台（`writes: true` 的工具它调不了）、不问人、不委派、不排日程、不等轮询；要人处理就让结论进 `when`，下一步在动作里 `ctx.need(intervention)` 停住。`provider` / `model` / `preset` 可单步覆盖；`name` 给子会话起名（`forEach` 里别写，会撞名）；一条 run 默认最多 16 次 agent 调用（`forEach` 与重试都算），超了该步失败。
- **会话**：agent 节点借用本次运行的会话作父 agent；工具发起的流程自带会话；看板按钮发起时工作台把**当前对话**一并传入，子 agent 挂在它下、trace 可见；宿主侧无会话（直接调动作接口）才为本次运行建临时会话，完成后结束。

`ctx.need` 停在 `needs-human` 时，工作台自动向发起会话发一条「在等你处理」通知（hold，按 run 去重），flow 侧无需处理；`waitForHuman` 同样发，但说明处理完不用回工作台、会自动继续。
