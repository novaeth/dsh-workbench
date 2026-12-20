# @dsh-workbench/module-fixture · 作者文档

这份讲它演示了什么、文件怎么分层、开发与自动检查（门禁）。私有包，只给真实宿主的一致性捕获用，不发布、不进模块市场。

一个真实的模块包样本：两个面各注册一次，卡片挂长任务区，没有工具、没有数据源、不声明写入域。
它存在的意义是让一致性捕获对着一个真包跑，而不是对着夹具跑。

## 它演示了什么

| 东西 | 在哪 | 说明 |
|---|---|---|
| 模块声明 | `package.json` 的 `dsh.workbench` | `apiVersion: 3`、模块标识 `fixture`、中英名字、一张卡（只有排序位）、零工具、清单不声明要注入的服务（`host.inject: []`）、不声明写入域（`host.writes: []`） |
| 宿主面 | `src/host.ts` | 把 `{ unit: 'fixture', mount }` 注册进工作台的 `workbenchUnits`；`routes` 空、`registerTools` 空 |
| 浏览器面 | `src/client.tsx` | 把 `{ unit, messages, card, steps }` 注册进工作台；卡片用 kit 的 `Card` 与 `LongTaskSection` |
| 文案 | `src/client.tsx` 里的 `messages` | zh / en 两份字典，键名以前缀分域；没有单独的文案文件 |
| 测试 | `src/__tests__/host.test.ts` | 断言包名、注入面与宿主面的注册函数 |

两个面的 `apply` 都只从上下文取 `workbenchUnits` —— 工作台交出来的那个服务。拿不到服务时打一条
warn 就退，不会把整个 entry 拖挂。

## 文件

```text
src/
  host.ts        宿主面：注册模块
  client.tsx     浏览器面：注册卡片与长任务步骤
  __tests__/host.test.ts 宿主面的注册测试
scripts/smoke.mjs  构建后冒烟：校验清单里的 unit 是 fixture
arch.config.mjs    一行：moduleArch()
eslint.config.mjs  两行：moduleLint()
client.js          构建产物（随仓提交；dist/ 不进 git）
```

## 开发与自动检查（门禁）

```bash
pnpm install
pnpm build     # dist/host.js + client.js
pnpm test      # 单元测试
pnpm check     # 十五条模块检查项（判据）：接口约定 / 产物边界 / 源码边界 / 命令执行入口 / 卡片渲染 / arch / lint …
pnpm selfcheck # build + 冒烟校验清单
```

## 谁在用它

`packages/testkit` 的真实宿主捕获：起一份真工作台，装入这个包与 `module-hello`，把宿主列出的模块与版本记下来当基准。
改动两个面或声明时，捕获要重新运行一遍。

## 相关文档

| 想了解 | 读 |
|---|---|
| 最小可安装模块样本 | [module-hello](../module-hello/DEVELOPING.md) |
| 模块怎么写、怎么装、怎么验收 | [DIY 指引](../core/skills/workbench-module-diy/SKILL.md) |
| 构建、接线、注册的细节 | [BUILD.md](../core/skills/workbench-module-diy/BUILD.md) · [WIRING.md](../core/skills/workbench-module-diy/WIRING.md) |
| 十七条检查项、模板、设计记录（底稿） | [module-tools](../module-tools/README.md) |
| 接口约定类型与共享组件 | [shared](../shared/README.md) |
