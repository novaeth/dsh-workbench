# 运行子进程：命令执行入口（`deps.seam`）

模块要在宿主侧运行命令（构建、git、打包……）时，使用 `mount(deps)` 的 `deps.seam`。`ctx.get('shell')` / `ctx.get('workbenchShell')` / `ctx.get('seam')`、`runShell` / `shellOf` 与裸 `child_process` 都不给模块用，`check --only seam` 会失败。

先在清单里声明写入域（只认两档）：

```json
{ "host": { "inject": [], "writes": ["unit"] } }
```

| 档 | 可写在哪 | 什么时候给 |
|---|---|---|
| `unit` | `<运行时根>/units/<unit>/`（模块自己的数据目录；`HOME`、npm/pnpm 缓存与日志也注入这里） | 声明了常开、不审批 |
| `workspace` | 当前会话的工作区 | 声明了才给；调用时还要带会话对象 |

字段、默认值与错误码见 `UnitSeamRequest`。不写 `writes`（或写 `[]`）= 不拿门面：`deps.seam` 是 `undefined`，按可选处理。

读站点数据的模块声明 `host.sites`（短名 → 站点事实），`host.origins` 由它推导；显式 `origins` 仍可写：

```json
{
  "host": {
    "inject": [],
    "sites": {
      "oa": {
        "origin": "https://oa.example.com",
        "loginUrl": "https://oa.example.com/login",
        "authLoss": { "path": "errorCode", "equals": "002" }
      }
    }
  }
}
```

声明后 `deps.data` 的 HTTP / 配方 / 计划只放行这些站点（站点 origin 并集 + 显式 origins）；未声明的 origin 直接回 `invalid-request`；path / registry 安装预检会列出「会读取这些站」。配方与计划只写 `site: 'oa'`，运行时由宿主解析 origin / 登录页 / 过期信号 / 会话 / 超时。无 URL 的 `browser` 脚本与 `command` 读不在 origin 校验范围。不写 = 兼容旧模块，仍放行；写 `[]` = 一个都不许。

写计划放在 `writes: true` 工具的 `execute` 里（审批门在工具层先过）：

```ts
const out = await deps.data.submitPlan(plan, { idempotencyKey: input.idempotencyKey, confirm: () => true });
```

`confirm` 返回 false 就停；`onStep` 可把每步推成长任务行。`submitPlan` 不重复审批；长任务已经用户确认后才启动，里面的写计划直接 `confirm: () => true`，不要逐步再弹审批；要额外确认是产品自己的选择，不是 `submitPlan` 的默认要求。

登录丢失可先用 `authLossOf(value)` 判：401、`status:false` + 登录/超时文案、跳 `/login`（403 算没权限）；`status:false` 单独不算，避免把业务错误误判为登录。

```ts
const result = await deps.seam?.run({
  scope: 'unit',
  command: 'git rev-parse --short HEAD',
  timeoutMs: 10_000,
});
if (result === undefined || result.exitCode !== 0) {
  return { ok: false, text: '这条命令未成功执行' };
}
```

- `workspace` 档只给有会话的调用点（工具）；路由 / 动作没有会话，不要请求这一档。
- 一条命令只声明一个写入域；要写两棵树就在步骤边界拆成两次调用。
- 请求没声明的档在启动进程前就失败（`SeamError` 的 `scope-not-declared` / `workspace-unknown`），不要吞掉。
- 这层门面是**接口约定 + 自动检查 + 定位来源**，不是进程隔离：模块宿主代码与工作台同进程；真正的安全边界仍是「是否安装模块 + 审批」。
