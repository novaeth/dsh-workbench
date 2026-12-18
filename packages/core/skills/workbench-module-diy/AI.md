# AI：要模型就用 `deps.ai`

模块要模型判断时只有这一个入口：不用 `ctx.get('llm')`，不自己拼内容块或存图片（`ctx.get('llm')` 只是应急入口）。

## 1 怎么选

四个入口：`ask` 回文本、`askJson` 回结构化对象、`askRich` 回文本加用量、`agent` 起子 agent；签名、字段与默认值见 `AiPort` / `AiRequest`。除 `prompt` 外全部可选；`askJson` 保证返回对象（schema 紧凑描述附在提示词末尾，先解析再校验，不合格自动重试一次，仍不合格抛 `schema-mismatch`，`details.raw` 有原始输出）。模型默认用工作台设置里「模块用的模型」，没选跟 dsh 默认；覆盖传 `model: { provider, model }`。

## 2 图片：直接传入，不自行编码

`images` 给绝对路径、data URL 或 `Uint8Array`；工作台经 `saveImage` 存为持久附件再送模型，模块不接触附件引用类型。不要按 OpenAI 的 `image_url` 自拼内容块——dsh 适配器只认 `{ type: 'image', attachment }`，其余会被静默丢弃，模型会回答看不到图。先问能力再降级：

```ts
if (!deps.ai.supports('images')) return reject('请人工核对扫描件');
```

`supports('images')` 只答「这份运行时能不能送图」（有没有附件服务），不答「选中模型是否支持图片」；模型不支持时只有调用后才知道（`provider` 或回答里说看不到）。

## 3 长任务里的模型步骤

```ts
const runs = deps.longTasks.define({
  key: 'myunit/batch', stoppable: false,
  stages: [{ id: 'review', title: '模型初审', run: async (ctx) => {
    ctx.log('模型初审');
    return deps.ai.askJson({ prompt, images, schema, signal: ctx.signal });
  } }],
});
```

`signal` 一路传到模型调用：用户点停止时立即中止（错误码 `aborted`）。要进度传 `onStep`。

## 4 流程里的模型步骤

```ts
{ id: 'review', title: '初审', ai: {
  prompt: { $ref: 'steps.fetch' }, images: { $ref: 'steps.pages' },
  schema: { type: 'object', properties: { verdict: { type: 'string' } } } } }
```

结果进 `steps.<id>`：有 `schema` 得对象，否则文本。`check` 在「这份运行时没有模型」时开始前就拒绝。字段与 `AiRequest` 同名：`prompt` / `images` / `schema` / `temperature` / `timeoutMs`（前两个用 `FlowValue` 求值）；模型覆盖写 `provider` / `model`。

## 5 agent（需要工具时使用）

```ts
await deps.ai.agent({ prompt: '查一下这份合同的对赌条款',
  agent: { tools: { allow: ['read', 'grep'], deny: ['shell'] }, maxTurns: 4 /* 现在报 unsupported-option */ } });
```

- 开销远高于 `ask`（起子 agent，带工具与独立上下文）；能用 `ask` 就不用 `agent`。`tools.provide` 可临时提供自己的函数（桥接工具，调用后回收）。
- `budget: { ms }` 超时后确实中止并报 `budget-exceeded`；`budget.tokens` 报 `unsupported-option`。
- 带 `schema` 时返回该对象的 JSON 文本；结论不符直接报 `schema-mismatch`。要对象本身用 `askJson`。`images` 三种给法同 `ask`（先存附件再交子 agent）。
- 未实现的配置（`maxTurns` / `maxToolCalls` / `onTool` / `context` / `delivery` / `approval` / `session`）一律报 `unsupported-option`，不装作生效。

## 6 错误码

`no-model` / `unsupported-input` / `unsupported-option` / `schema-mismatch` / `aborted` / `timeout` / `provider` / `budget-exceeded`。码表只增不删：认不出的码按失败处理，不当作成功；新信息在 `details`。

## 7 测试

不伪造 `ctx`：把 `deps.ai` 换成假实现（它本身就是端口）。替换这一层时按仓库契约测试 `packages/shared/src/host/ai/__tests__/contract.test.ts` 验收（不在公共入口导出）。

```ts
const ai: AiPort = {
  version: 1, supports: () => true, registerAdapter: () => () => {},
  ask: async () => '好', askRich: async () => ({ text: '好' }),
  askJson: async () => ({ ok: true }), agent: async () => '好',
};
```
