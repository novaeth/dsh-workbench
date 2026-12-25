# 数据源：探一条读，再固化

用户只说"我要看 X"，不提供接口；干净机器上没有现成 skill。步骤是探查，不是查手册。

## 判域

| 情况 | 域 |
|---|---|
| 用户已在浏览器登录过该系统 | DIY：用 opencli 复用登录探（下文五步） |
| 要新凭据（账号 / 密钥 / token） | 工程：停，说清谁配什么 |

判断依据是"要不要新凭据"，不是"要不要接新平台"。其余去向见 [SKILL.md](SKILL.md) 的分诊表。

## 第 0 段：站点表

顺序：**站点清单 → 站点探测 → 站点表 → 接口探测 → 功能**。站点表见 [SITES.md](SITES.md)；填完运行 `check --only contracts`，通过再探。

## 五步

1. **问入口**："你平时在哪个网页 / 软件里看这个？"记下入口，不问"用 deploy 还是 jenkins"。把需求翻成站点 / 系统关键词是你的工作。

2. **按四层找数据**：
   ① **opencli 自带侦察兵**：`workbench_diy_recon`（`keyword=…` 或 `url`）返回可用能力：站点、命令、`strategy`（PUBLIC / COOKIE / INTERCEPT / UI）、是否需要用户 Chrome 登录、可直接复用的命令。**命中即复用，不安装、不审批**。官方发现指引：`opencli skills read opencli-usage`。一个词可能带出多组（如 `arxiv` 带 `hf`、`semanticscholar`），逐一查看；优先 `public`，`cookie` / `ui` / `intercept` 先确认登录。一个模块可有多条读（可跨站点）：`design.json` 用 `reads[]` 一条一行，每条写参数 / 凭据 / 未登录 / 超时，卡片按条给失败态。
   ② **这台机器另外安装的插件**：recon 一并列出（隔离运行时 `~/.opencli/clis/` 的用户 adapter 站点；旧版仍是插件目录）；参数用 `--help` 或 `workbench_diy_spec`（`command='<site> <name>'`）取 `--help -f json` 原文。
   ③ **官方有、这台机器没有** → 在模块清单 `needs` 里声明 `kind: "extension"`（工作台按当前 CLI 版本装成插件或用户 adapter 站点）；安装改这台机器且执行第三方代码 → 需审批，优先内网或官方源。不要调用已删除的 `opencli plugin install`。
   ④ **都没有** → 开发：一次性探用下文 eval；长期使用则编写 adapter（`opencli skills read opencli-adapter-author`，失效用 `opencli-autofix`）。

   **探**：`workbench_diy_eval`（`read=<地址>, args=["<回 JSON 的脚本>"]`；无接口给 `css=<选择器>` 走固定 DOM 读，返回 `{entries:[{text}]}`）。它复用用户浏览器登录，失败归一成阻断屏错误码；两阶段流程、重启重试、平台码映射都在工具内。目标：找到承载数据的位置（列表页或其后的 XHR），记 URL、参数、凭据来源。

   - 不知道数据在哪：先执行 `performance.getEntriesByType('resource')`，筛选 `/api/`、`.json`。有 → 接口读；无但页面有整块表格 → DOM 读。判断一次即可。
   - `opencli` 随工作台预装（隔离运行时在 `$DSH_HOME/workbench/opencli/`，启动检查时安装，不碰 `~/.opencli`）；隔离运行时未装完时工具报错，请转述原文，不猜 URL。
   - 脚本约定：不在站点 → `not-on-site`；登录过期 → `not-logged-in`；没权限 → `forbidden`；成功 → `{ ok: true, ...数据 }`。
   - 新 session 的 `eval` 会静默开 `about:blank`（后台容器窗，不抢焦点）；脚本第一行判 `location.origin`，不在站点则 `open` 该页，等约 1 秒再 eval。shell 里运行 opencli 不要自行拼命令前缀：环境变量用宿主 shell 的 env 覆盖（`env` 是叠加，POSIX / pwsh 通用）。
   - 读与屏用不同会话：`data.read({ kind: 'browser' })` 默认读会话 `workbench-read`；`workbench` 是查看 / 操作族的屏会话。同名会把用户当前页面导航走；需独立标签就传 `session: "<unit>"`。
   - DOM 读取用 `workbench_diy_find` 探、固化用 `data.read({ kind: 'browser', url, script })`；不用 `querySelectorAll`（HTML 用 `DOMParser`）。
   - 刚重启时桥接未就绪：首次读报命令无法执行，等一秒重读；超时不重试。

3. **试一条最小读**：先证明能拿到，再写模块。记录：结构化字段结构；未登录时的返回结构；超时 / 网络不可达的结构。产出必须是一条可重复的命令或请求。

4. **落配方**：把探明结果填成 `design.json` 里这条读的 `recipe`：`site`（短名）、`request`、`auth`、`response`（json / text，取哪一格）。站点事实从站点表来，信封见 [SITES.md](SITES.md)；`key` 用 lowerCamelCase。配方与「哪条读 / 参数 / 凭据 / 未登录 / 超时 / 当时调用原文」并存：前两格给人看，后一格给工作台用。形状见下面「配方」。

5. **固化进模块**：运行 `dsh-wb-module sync`，生成 `src/datasource.ts` 与 `src/sites.ts`；宿主半侧 `mount({ data })` 只写一行 `data.request(DATASOURCE.<key>, overrides?)`（读）或 `data.submit(...)`（写，在工具里）。路由把 `DataResult` 摊平成 `{ ok: true, ...data }` / `{ ok: false, error }`，卡片只依赖这条路由。写操作走 [WRITES.md](WRITES.md)。

## 配方

```json
{
  "key": "balance",
  "recipe": {
    "site": "x",
    "request": { "method": "GET", "path": "/api/balance", "query": { "scope": "self" } },
    "response": { "kind": "json", "path": "balance" }
  },
  "read": "GET /api/balance（登录态 cookie）",
  "params": "scope 固定 self",
  "credentials": "复用浏览器登录：同源 cookie",
  "notLoggedIn": "站点表 authLoss 命中 → 阻断屏，code auth，helpUrl 指登录页",
  "timeout": "25 秒；超时归 timeout，不替换整张卡片的文案"
}
```

宿主侧：

```ts
routes: {
  'x/balance': async () => {
    const result = await data.request<Balance>(DATASOURCE.balance);
    return result.ok ? { ok: true, ...result.data } : result;
  },
}
```

配方（后两种不写 recipe）：

| 配方 | 什么时候用 | `auth` |
|---|---|---|
| 公开 | 不要登录 | `{ kind: 'none' }` |
| cookie | 同源接口，cookie 就够 | 省略（默认） |
| cookie + CSRF | 表单类后台 | `source: meta / cookieValue`，`place: header` |
| bearer-refresh | 页面先换 token（如 `/api/auth/refresh`） | `source: endpoint`，`place: header` |
| bearer-page | token 在页面初始 state / storage | `source: global / storage`，`place: header` |
| 多跳 | 后一跳要用前一跳的结果（session / CSRF / cursor） | 不写 recipe，写 `data.plan({ steps })`（见下节） |
| custom | 签名 / WS / 二进制 / DOM | 不写 recipe，写 `custom: { why }`，代码里用 `data.read({ kind: 'browser', script })` |

同一次读打多条接口、多跳计划（后一步用前一步结果）与执行体说明见 [DATASOURCE-REF.md](DATASOURCE-REF.md)。

## 三态

拿不到数据是常态，卡片必须画得出：

| 情况 | 文案 |
|---|---|
| 没登录 / 凭据过期 | "前往 XX 登录"（可点击，指向用户常用入口） |
| 超时 / 网络不通 | "本次未读取到，请稍后重试" |
| 站点改版、字段缺失 | "返回结构与预期不一致" |

任何输入下抛异常或出现 `undefined` / `NaN` 的卡片都会让用户认为卡片无法显示；`check --only cards` 拦这条（[REVIEW.md](REVIEW.md)）。

## 错误码

平台码先映射，不透传：

| code | 用户看到 |
|---|---|
| `auth` + `helpUrl` | "需要登录 XX" + 去登录 + 重试（无 `helpUrl` 直接失败） |
| `timeout` | 细提示 + 重试 |
| `command` / `http` / `parse` | 整张卡片"读不到"+ 重试 |
| `permission-denied` | "没有权限" + 权限页（有 `helpUrl` 时） |
| `invalid-request` / `aborted` / `skipped` | 指出计划哪里不正确 / 用户已停止 / 未运行 |
| `browser` + `helpUrl` | "没有权限" + 权限页 + 重试 |

字段：`message` 标题、`hint` 可照做、`detail` 折叠原文。

## 自动检查（门禁）

- 数据源在宿主半侧；卡片只消费返回。
- 只读路由错误返回 `{ ok: false, error: { code, message, hint? } }`（HTTP 200，工作台转发）。
- 验收走正常 / 空 / 出错三条路；真机上无法构造的状态写清如何触发，并在 `plugin.test.ts` 各喂一遍。
