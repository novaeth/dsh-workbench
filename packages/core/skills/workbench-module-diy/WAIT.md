# 等待可以自动继续

长任务停在等人时，把「怎么判断人处理完了」交给工作台，模块不写定时器、不写 abort、也不同时发两次探测。

~~~ts
const result = await waitForHuman(context, intervention, {
  check: (signal) => loggedIn(signal),
});
~~~

`waitForHuman` 与相关类型从 `@dsh-workbench/shared/host` 取。工作台负责预检、按间隔复查、同一时间只发一次
探测、探测超时后丢弃本次探测、连续出错后降级，以及停止 / 失败 / 结束时的清理；处理完（或按「我已处理」、
交回执）才继续。

## 干预

和 `ctx.need` 同一套 `PresentationIntervention`，同样必须有 `hint` / `actions` / `fields` 之一
（只有 `title` 直接抛错）。带 `fields` 时必须同时给 `answer`；回执值只回给模块，不进快照。

## 选项

| 成员 | 默认 | 说明 |
|---|---|---|
| `check` | 无 | `(signal) => boolean \| Promise<boolean>`；抛错算一次错误。不给就是纯手动 |
| `everyMs` | 3000 | 250..60000。第 n 次复查前等 `min(everyMs × 2^(n-1), 60000)`；给函数则按 `f(n)` 取值并钳制，不再翻倍 |
| `checkTimeoutMs` | 10000 | 单次探测自己的上限，与间隔无关 |
| `maxMs` | 0 | 只对自动等待；0 表示不按时间降级 |
| `onTimeout` | `manual` | 到期后：`manual` 转手动 / `return` 按已过期结束 / `fail` 抛错 |
| `errorsBeforeManual` | 5 | 连续探测错误达到这个数就转手动 |
| `idleStopMs` | 0 | 只对自动等待；0 表示关闭 |
| `answer` | 无 | 回执回调；有 `fields` 时必须给 |

## 三种等待

- **自动**：给了 `check` 且没有 `fields`。人处理完自动继续。
- **纯手动**：没给 `check`。只有「我已处理」（`confirm`）与回执两个出口。
- **转手动**：自动等待连续出错、超时或空闲超时后转为纯手动，等人按「我已处理」。

## 什么时候立即抛错

`HumanWaitUnavailableError`，用 `reason` 区分：

- `no-bridge`：flow 不在长任务桥下（裸 `flow.run`）。
- `forEach`：在 forEach 步骤里——那里没有阶段可挂等待。
- `unknown-step`：节点已结束、还没跑、已经在等、整趟已结束，或者 `bind` 到了当前路径以外。

## 等待期间

`ctx.log` / `ctx.artifact` / `ctx.link` 照常，等待不会因此消失。`ctx.need` / `ctx.skip` / `ctx.child` 会抛错；
flow 侧这些抛错会被事件桥吞掉，表现是静默，所以别在等待期间调它们。

`context.signal` 在整趟被停时中止；停止后等待立即以 `AbortError` 结束，整趟不会一直停在「停止中」。

## flow

`createFlowTask` 起的 flow 会自动拿到端口，动作里直接 `waitForHuman(context, ...)`；
`ctx.child(...)` 子组上的 flow 也能用，等待落在子组节点上。