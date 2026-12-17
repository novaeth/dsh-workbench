# 等人

长任务停在等人时，把「怎么判断人处理完了」交给外壳，模块不写定时器、不写 abort、不做单飞。

~~~ts
const result = await waitForHuman(context, intervention, {
  check: (signal) => loggedIn(signal),
});
~~~

`waitForHuman` 与相关类型从 `@dsh-workbench/shared/host` 取。外壳做预检、定时复查、退避、单飞、
探测超时摘除、连续错误降级，以及停止 / 失败 / 收尾时的清理；处理完（或人工确认、交回执）才往下走。

## 干预

和 `ctx.need` 同一套 `PresentationIntervention`，同样必须有 `hint` / `actions` / `fields` 之一
（只有 `title` 直接抛错）。带 `fields` 时必须同时给 `answer`；回执值只回给模块，不进快照。

## 选项

| 成员 | 默认 | 说明 |
|---|---|---|
| `check` | 无 | `(signal) => boolean \| Promise<boolean>`；抛错算一次错误。不给就是纯手动 |
| `everyMs` | 3000 | 250..60000。第 n 拍 `min(everyMs × 2^(n-1), 60000)`；给函数则按 `f(n)` 取值并钳制，不再翻倍 |
| `checkTimeoutMs` | 10000 | 单拍探测自己的上限，与间隔无关 |
| `maxMs` | 0 | 只对自动等待；0 表示不按时间降级 |
| `onTimeout` | `manual` | 到期怎么办：`manual` 降级 / `return` 结束当已过期 / `fail` 抛错 |
| `errorsBeforeManual` | 5 | 连续探测错误达到后降级为手动 |
| `idleStopMs` | 0 | 只对自动等待；0 关闭 |
| `answer` | 无 | 回执回调；有 `fields` 时必须给 |

## 三个档位

- **自动**：给了 `check` 且没有 `fields`。人处理完自己继续。
- **纯手动**：没给 `check`。只有「我已处理」（`confirm`）与回执两个出口。
- **降级**：自动等待连续出错、超时或空闲兜底到期后转手动，等人点「我已处理」。

## 什么时候立即抛错

`HumanWaitUnavailableError`，用 `reason` 区分：

- `no-bridge`：flow 不在长任务桥下（裸 `flow.run`）。
- `forEach`：在 forEach 步骤里——那里没有阶段可挂等待。
- `unknown-step`：节点已终态、还没跑、已经在等、整趟已收尾，或者 `bind` 到了当前路径以外。

## 等待期间

`ctx.log` / `ctx.artifact` / `ctx.link` 照常，等待不会因此消失。`ctx.need` / `ctx.skip` / `ctx.child` 会抛错；
flow 侧这些抛错会被事件桥吞掉，表现是静默，所以别在等待期间调它们。

`context.signal` 在整趟被停时中止；停止后等待立即以 `AbortError` 结束，整趟不会卡在「停止中」。

## flow

`createFlowTask` 起的 flow 会自动拿到端口，动作里直接 `waitForHuman(context, ...)`；
`ctx.child(...)` 子组上的 flow 也能用，等待落在子组节点上。