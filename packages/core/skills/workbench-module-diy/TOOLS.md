# agent 能力：划分、入参返回、审批

步骤 2 的参考。

## 1 能力划分

| 情况 | 处理 |
|---|---|
| 同一件事、同一份数据，只是要不要展开明细 | 一件事 + 一个"展开"选项 |
| 动作或后果不同（看 vs 改） | 拆开 |
| 用户反复做、每次都要批准 | 封成一个动作（一个按钮 + 一件事），不拆成多个小工具 |
| 用户反复做、步骤多、要等 / 重试 | 固化成一条 workflow（[WORKFLOW.md](WORKFLOW.md)），不拆成多个小工具 |

先定：用户会怎么对 agent 说？

## 2 入参

语言口径见 [COPY.md](COPY.md) §5–§6。

能力 = 真实调用（参数 JSON）+ 真实返回正文（照抄）+ schema；能连平台就运行一次。

- 字段名用人和 agent 都懂的话，不用平台内部名。
- 默认值、取值范围、给错时的修法都写明。
- 上限写清；要多少给多少，不悄悄截；截断写清截了什么、完整版在哪。
- 有前置依赖就在描述里说明调用顺序（"先调 X"）。
- 保留会改变行为的信息：默认只预览、需要批准、不可连续发起、中断后可以继续。

## 3 返回

- 只放 agent 推不出的事实：口径 + 数字 / 每行 + 平台链接 + "要明细该调哪个能力"。
- 删掉口径复述、"这是最后一批"；总数读不到就说读不到，不用当前页冒充。
- 每页可续：续取标识 + 剩余量 + 下一批取法。
- 长编号按字符串保留。

## 4 全场景（每格必填，写真实返回或真实报错原文）

| 情况 | 内容 |
|---|---|
| 正常 | 口径 + 数字 / 行 + 链接 |
| 没有 | 说"没有"并给依据（不是报错）+ 下一步 |
| 分不清是哪一份 | 列出候选让用户选；不猜、不退回默认 |
| 参数错 / 超上限 | 指名字段与合法值 / 拒绝并给上限 |
| 能力未安装完成 | 缺哪件 + 去哪安装 |
| 要登录 / 超时 | 分开报 + 重试或去登录 |
| 下一批 / 截断 | 本页内容 + 续取方式 / 截了什么、多少、完整版在哪 |
| 没有当前项目 | 说明按哪个项目取数 |

## 5 写操作：两步

1. 预览：说清四行事实，等用户确认。
2. 执行：确认后动平台，回报结果。

第一步在对话里这样展示（第二步由审批屏的标题与四行回答，按钮承担「拒绝 / 允许一次」，见 [DESIGN.md](DESIGN.md) §3）：

```
┌─ 将要提交 ─────────────────────────────────┐
│ 修改项   #2024-0815                        │
│ 修改后   已通过                            │
│ 目标位置 订单平台 · 预发环境                │
│ 影响范围 1 单；可撤销（撤回审核）           │
└────────────────────────────────────────────┘
```

- 值现读；读不到写「读不到」并说明还差什么，不猜、不写 0。
- 只说这次发生什么，不写「这个操作会改数据」。

一个动作一条链路：用户点击按钮与 agent 调用是同一件事；重复发起要幂等（先查是否已有，进行中则续看）。
用户自行触发的入口无需审批：显示确认条（做什么 + 取消 / 执行），按下后显示「正在执行…」，失败原因留在条内。

## 6 审批范围

命中任一就审批：① 改平台；② 改本机（安装 / 卸载 / 更新）；③ 改面板（添加 / 收起 / 排序 / 清空）。

审批内容必须是本次具体后果：对象、值 / 版本、环境、影响数量；不写"会写数据"。
说不出后果就不发起审批：停止，把原因交给 agent。

### 6.1 声明写法（缺一个 `contracts` 判据红）

清单 `tools[]` 一条（`writes: true` + `key`），宿主面用 `writeTool({ approval, parse, run })` 声明，
客户端给 `approval.plan`。

- `key` 用 lowerCamelCase；执行 `dsh-wb-module sync` 生成 `src/declared-tools.ts`，代码里使用
  `DECLARED_TOOLS.rebuild.name`。工具名字面量只保留在清单里一处；键名错误会导致编译错误，生成物过期或又出现字面量都会失败。
- `parse` 先判参数：缺字段 / 值不对就 `deny`，**不弹卡**；`run` 只拿 `parse` 的结果，拿不到原始参数。
- `approval`：`read` 不问；`ask` 给 `headline`（动作 + 对象，≤15 字，无「允许吗」）与
  `question` / `fallback`（zh / en；缺省取 `headline` 那一对）；`deny` 给理由。`writes: true` 未认领 = deny。
- 写工具只有 `writeTool` 这一条路：旧声明形式运行时仍能安装、仍能运行，但
  `@dsh-workbench/module-tools@1.7.0` 起判据失败（发不了新版本），按上面的写法重写后才能发。
- `approval.plan` 四行：`object` / `change` / `target` / `impact`，其余见 `ApprovalPlanData`；说不清就 `null` + `deny`。
- `approval.render` 可选：接管详情区；空/抛错退回四行表。
- `approvalDetail` 只给无 `headline` 的旧模块；没有材料返回 `{ blocked }`。

## 7 审批全场景

| 情况 | 用户看到 | agent 得到 |
|---|---|---|
| 预览 | 不弹 | 预览内容 |
| 执行且材料齐 | 标题 + 四行 + 两个按钮 | 等待回答 |
| 材料不齐 / 项目不符 / 能力关闭 | 不弹 | 停止原因 / 项目说明 |
| 拒绝 / 批准后中途变化 | 关闭 / 当时那份材料 | 拒绝或失败原因，可照做 |
| 本轮中断 / 后台 | 消失 / 不弹 | 本轮结束 / 自动禁止 |
| 连发多件 | 逐条询问 | 逐条等待 |

按钮与弹窗由工作台提供；模块定标题与四行，或交 `approval.render` 自定义详情。

## 8 外部供给

`needs` 声明能力依赖；工作台按 `kind` 探测安装，状态见 `workbench_modules_list`。

四种 `kind`：`bin`（本机命令）/ `extension`（运行时插件）/ `lib`（共用 npm 依赖）/ `env`（环境变量）。
每条必写 `purpose`（给用户看的那半句）；`required: false` 只降级、不挡卡片。

```jsonc
"needs": [
  {
    "kind": "extension",
    "runtime": "opencli",
    "name": "acme-workflow",
    "commands": ["acme-read", "acme-write"],
    "purpose": "读写工单",
    "sources": [
      { "kind": "npm", "package": "opencli-plugin-acme", "registryEnv": "ACME_REGISTRY" },
      { "kind": "git", "url": "git@internal:plugin-acme.git" },
      { "kind": "local", "env": "ACME_PLUGIN_PATH" }
    ]
  },
  {
    "kind": "lib",
    "name": "opencli-workflow",
    "version": "^1.1.25",
    "runs": ["opencli"],
    "purpose": "发布编排"
  },
  {
    "kind": "bin",
    "name": "acme",
    "purpose": "平台命令",
    "install": { "kind": "command", "line": "brew install acme/tap/cli", "platforms": ["darwin"] },
    "docs": "https://internal/acme-cli"
  },
  { "kind": "env", "name": "ACME_TOKEN", "purpose": "访问令牌", "secret": true }
]
```

- `sources` 按顺序尝试（本地 → 私有 → 公共）。没写 `sources` 表示「我自己安装，你只判断」：工作台只探测，不代为安装。
- 想让 `bin` 支持一键安装，就写 `install.line`（一条能直接粘贴到终端的命令，可用 `platforms` 限定平台）；
  不写就只显示「缺这条命令」，按钮都不会有。`docs` 是给人和 agent 看的补充链接。
  跨平台要么按 `darwin` / `linux` / `win32` 各写一条 `install.platforms`，要么只写你那一个平台并说明；
  不要让 Windows 用户看到 `brew install`。`install.kind: "npm"` 时，由工作台装进隔离运行时并接入 PATH。
  这种 npm 安装来源也算依赖：工作台把它摊成一条同名 `lib` 一起比对与计数（依赖页会多那一行，卸载时按引用计数留着）。
  摊出来那条跟着 `bin` 的作用域走：默认 `runtime` 时它是**必需**的（命令只可能来自那个包，包不在就是真缺依赖）。
  要钉版本就写 `install.version`（版本或范围）；不写表示不钉版本，只保证命令在。
  命令不是 npm 包时（`gh`、`kubectl` 这类），写 `install.kind: "release"`：`repo`（owner/name）、钉住的 `version`、
  `assets`（`darwin-arm64` / `linux-x64` / `win32-x64` 各用哪一份资产名，`${version}` 会被换掉）、
  `bin`（归档里哪个文件是命令，运行时那边要 `bin/gh` 这种相对路径），可选的 `sha256`（校验和文件名）。
  工作台下载、校验、解包，落到运行时 bin 目录，装完就是「我们的那份」。
  走内网镜像就再写一个 `base`（如 `https://mirror.example/acme`）：下载与校验和都从 `<base>/releases/download/<tag>/` 取，默认才是 GitHub。资产名一项项写，**不要指望模板猜中**
  （真实发布产物的命名是 `gh_2.106.0_macOS_arm64.zip` / `..._linux_amd64.tar.gz` 这种，大小写和 amd64 各不相同）。
- `bin` 默认只认**工作台运行时里的那一份**（`~/.dsh/workbench` 下的入口、opencli、隔离 libs、工具链，以及
  Desktop 自带 runtime）：机器上另装的同名命令不算，这样「装模块」才等于「装好」。
  确实要用户自己负责（`gh`、`kubectl` 这类通用工具）才写 `scope: "machine"`，那时 `command -v` 在整条 PATH 上找得到的都算。
  两者必须自洽：`install.kind: "command"`（一行 shell 装到系统）只配 `machine`；`install.kind: "npm"` 只配默认的 `runtime`，
  写错了声明期就红。
- `lib` 自行启动运行时的命令（例如发布编排库自己调用 `execFile('opencli')`）时，就写 `runs: ["opencli"]`：
  工作台把手上那份「运行 opencli」的执行器注入进去（库侧约定暴露 `setOpencliRunner`），
  这样编排与面板使用同一份 opencli（同一套插件、同一份登录状态）。不写 `runs` 时，按库自己的 PATH 查找。
  库版本太旧、没有 `setOpencliRunner` 时，工作台只记一条 warn，仍按 PATH 运行；用 `version` 限定那一版即可。
- `extension` 的 `sources[].kind` 只有 `npm` / `git` / `local`；`lib` 只认 `npm`。
  未知 `kind` 或 `source.kind` 会失败；need 里未知字段只警告，`x-` 前缀忽略。
- 未安装完成的文案由模块写：`deps.libInstallCommand({ need, source })` 拼好源与缓存目录，
  原样输出；放进失败态。
- `contracts` 判据：`apiVersion` 必须是 3；`needs` 走同一份 `NEED_KINDS` 注册表校验（`purpose` 必填、
  `bin`/`env` 不许带 `sources`（`bin` 需要代为安装就写 `install`）、`lib` 只认 npm 源）；
  声明了 `lib` 必须用 `deps.libInstallCommand`。
  未知 `runtime` 不报错：探针给「这个运行时工作台还不认识」的 `unchecked`，等 provider 补上。

## 9 长任务

耗时几十秒以上做成长任务：`mount` deps 的 `longTasks` 是宿主给的入口。

`deps.longTasks.define({ key, stoppable, stages })` 声明任务；每个 stage 写 `{ id, title, run }`：
`run` 的 resolve = 完成、throw = 失败、`ctx.need(intervention)` = 等人、`ctx.skip()` = 跳过。
`ctx.child(id, title)` 挂自定义子阶段；要调 flow 就用 `flowInto(ctx, flow, { actions, host: deps.flow })`，
flow 的步骤会自动成为这个阶段的子节点。`start({ workspace, target, payload?, session? })` 起一趟；
快照从注册表的 `snapshot` / `current` / `recent` 读。

- 产出、链接、日志、干预都挂在产生它的阶段上：`ctx.artifact` / `ctx.link` / `ctx.log` / `ctx.need`。
- 同一 URL 只出现一次：产物优先，链接去重；事件链接随事件行，不再复制进阶段 links。
- 没有整趟级写入口（无 `ctx.root`）：要「整趟的结果」就挂最后一步。回执值只回给模块、不进快照。
- 干预必须有 `hint` / `actions` / `fields` 之一（只有 `title` 抛错）；旧路径用 `ctx.need(intervention, { recheck })`。
- 等人可以自动继续：`waitForHuman(ctx, intervention, { check })`，入口、默认值与三个档位见 [WAIT.md](WAIT.md)。
- 停止：`stoppable: true` 且 `run` 看 `ctx.signal`；外壳只对声明可停的任务画停止钮，agent 工具也据此拒绝。
- 列表 / 卡片 / 详情都由外壳从阶段树派生：模块不写 `view`、不轮询。
- `contracts` 查 `define` 的 key / stoppable / stages；`workbench_long_tasks_list` 与 stop 仍共用宿主那一份读口。
- 左栏点与底部「工作台任务」也读阶段树；收尾行被看到后调 `seen`。

## 9.1 多步流程（workflow）

多步、需要等待、需要重试、需要取消、以后还要运行 → 先按 [WORKFLOW.md](WORKFLOW.md) 询问用户是否固化。

- 固化 = 宿主半侧的 `FlowDefinition`（类型从 `@dsh-workbench/core/contract` 取）+ `deps.flow.run` + §9 的长任务 + `registerTools`。
- 一次性 = 直接使用现有工具 / 命令执行，不建模块。
- 写平台的 flow 工具在清单里 `writes: true` + `needsApproval`；运行前给出对象 / 影响。
- `deps.flow.check(flow, actions)` 先过；动作里用 `ctx.need(intervention)` 报人工干预节点，`ctx.log` 报进度。
- **agent 节点**：子 agent 读与判断，不写平台；结果进 `steps.<id>`；由看板按钮发起时会附带用户当前会话。见 [WORKFLOW.md](WORKFLOW.md) §4。
- flow 的运行时只走 `deps.flow`，类型只走 `@dsh-workbench/core/contract`；不要为 flow 直接 import `@dsh-workbench/shared/host`。
- 不要在 flow 里存凭据；不要把一次性任务静默固化。
- 工具描述写「运行已固化的 <标题> 流程」；不要用它新建 flow。

## 12 按工作区 / 模式收窄工具

工具是机器级的；不同项目需要不同工具。不要运行时返回"此项目不可用"—— 从清单移除。
`gate: { deniedTools(context), subscribe(listener) }` 挂进 `mount` 返回值：

- `deniedTools({ workspace, preset })` 返回该会话不存在的工具名（与 `registerTools()` 一致；二者可为 `null`）。
  `subscribe` 在状态变化时通知工作台重算；不接则等重启。
- 两个轴：`workspace` = 用户在看哪个项目；`preset` = 该会话被授权做什么。工作台两者都用。
  模块工具按工作区是否有这个模块收窄；DIY 族按模式收窄。
- 工作台双重执行：清单不出现 + 调用时拒。

"哪些工作区出现"由用户用 `workbench_panels_show` / `panels_hide` 控制，卡片与全部工具同判；`deniedTools` 可选。