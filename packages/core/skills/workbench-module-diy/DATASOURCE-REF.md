# 数据源参考：calls、多跳 plan、执行体

配方一节的延伸；只在需要并发多接口、多跳计划或了解执行体时读。

## 同一次读打多条接口：`calls`

一个 refresh 换 token，再并发取余额、用量、订阅……不要拆成 N 条配方各调一次：一条配方 + 一格 `calls`，一次换 token、并发打，结果按键回、每格各自成败：

```json
{
  "key": "wallet",
  "recipe": { "origin": "https://x.example.com",
              "auth": { "source": { "kind": "endpoint", "url": "/api/user/auth/refresh",
                                    "method": "POST", "body": {}, "path": "data.access_token" },
                        "place": { "in": "header", "name": "authorization", "prefix": "Bearer " } },
              "request": { "method": "GET", "path": "/api/subscription/self" } },
  "calls": {
    "balance": { "path": "/api/wallet/balance", "response": { "path": "data.balance" } },
    "usage": { "query": { "days": 7 } }
  }
}
```

`sync` 多生成 `DATASOURCE_CALLS.wallet`；代码里 `data.requestMany(DATASOURCE.wallet, DATASOURCE_CALLS.wallet)`。`calls` 键就是结果名；配方里的 `path` / `query` / `headers` / `response` 是每条默认值，`calls` 同名格覆盖；一次最多 8 条。`calls` 必须配 `recipe`，`design check` 逐格校验；`requestMany` 也只读 GET，写仍逐条走 `submit`。配方另有可选 `session`（默认 `workbench-read`）与 `timeoutMs`（默认 25 秒）。

## 多跳：后一步要用前一步的结果

「先换 session / CSRF 再查询」用 `data.plan` 写成计划，不写脚本：

```ts
const out = await data.plan({
  origin: 'https://oa.example.com',
  loginUrl: 'https://oa.example.com/',
  authLoss: { path: 'errorCode', equals: '002', messagePath: 'msg' },
  steps: [
    { name: 'key', request: { method: 'POST', path: '/api/split', contentType: 'form', body: { scope: 'doing' } },
      response: { kind: 'json', path: 'sessionkey' } },
    { name: 'rows', request: { method: 'POST', path: '/api/rows', body: { dataKey: '{{key}}' } },
      response: { kind: 'json', path: 'datas' } },
  ],
}, { signal });
```

规则：

- `plan` 是必备成员（没实现报 `missing-member`）；类型从 `@dsh-workbench/core/contract` 取。
- `{{步骤名}}` / `{{步骤名.路径}}` 可用在 path / query / headers / body；只许向前引用。重名、空 `path`、非法 `kind`、`origin` 带 path 都是构建期错误（先用 `planProblemOf` 自检）；一次最多 32 步，`timeoutMs` 在 1s..120s。
- `response.kind`：`json` / `text` / `bytes`（`{ base64, size, contentType }`，`saveAs` 落附件）/ `html`（`selector` + `fields`）；失败后未执行的步骤标 `skipped`；引用或 `response.path` 取不到也算失败。
- `authLoss` 命中（如 OA `errorCode: "002"`）整支失败并回 `auth` + `helpUrl`；没有它只认 401 / 跳登录页（403 归「没有权限」）。
- `signal` 中断页面读；同 `session` 串行（排队 30s），不同 `session` 并行；默认不导航，要导航传 `{ open: true }`。`request.path` 只能是站内路径（完整 URL 或 `//` 开头会被拒）。
- **循环 / HTML**：`repeat: { over: '1..{{total}}', max: 20 }`（`total` 是前面某步名）；`while: { path: 'hasNext', equals: false, max: 20 }`；`response: { kind: 'html', selector: 'table tr', fields: { title: 'td' } }`。
- **写计划**：`submitPlan(plan, { idempotencyKey, confirm })`；`confirm(step, index)` 返回 true 才写（长任务传 `() => true`）；GET / 分页不收，失败不重试；幂等键要非空字符串。二进制解析、重编码图片、复杂 DOM 仍归 `custom`。

`opencli` 只用于探测；日常读应是一条固定、低成本、可解释的调用（配方就是那条，`eval` 只在探测与 `custom` 里出现）。配方执行体由工作台决定：凭据来源是 `cookie` / `cookieValue` 时，工作台可能用宿主侧公共通道（Node fetch + 浏览器 cookie jar）而不是页面脚本；两者形状、错误码、三态一样。
