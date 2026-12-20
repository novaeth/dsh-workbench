# @dsh-workbench/module-hello · 作者文档

终端用户看 [README.md](README.md)；这份讲它演示了什么、文件怎么分层、开发与自动检查（门禁）。

工作台里**最小的可安装模块**：安装后面板多一张卡片，卸载后消失。它同时是模块包的样板 ——
两个面各注册一次、卡片只有一个标题、没有工具、没有数据源，别的一概不掺。

拿来试装试卸载最省事；想知道一个模块**必须**有什么，看它的文件比看文档快。

## 装

```bash
# 装进工作台的 profile（实例名按你自己的来，默认 workbench）
dsh plugin --profile workbench add @dsh-workbench/module-hello
```

也可以在 `:3081` 的「工作台模块市场」里找到它安装。安装完面板多一张「示例模块」卡片，
标题下两行字，刷新按钮接好了但没有数据源 —— 按了只会重画。

卸载：市场里卸载，或 `dsh plugin --profile workbench remove @dsh-workbench/module-hello`。

## 它演示了什么

| 东西 | 在哪 | 说明 |
|---|---|---|
| 模块声明 | `package.json` 的 `dsh.workbench` | `apiVersion: 3`、模块标识 `hello`、中英名字、一张卡（只有排序位）、零工具、不注入工作台服务、不声明写入域（`host.writes: []`，也就不用命令执行入口） |
| 宿主面 | `src/host.ts` | 把 `{ unit: 'hello', mount }` 注册进工作台的 `workbenchUnits`；`routes` 空、`registerTools` 空 |
| 浏览器面 | `src/client.tsx` | 把 `{ unit, messages, card }` 注册进工作台；卡片用 kit 的 `Card` |
| 文案 | `src/messages.ts` | zh / en 两份字典，键名以前缀分域 |
| 接线 | profile 的 `cordis.patch.yml` 里的一行 | 市场安装时写 `wb-hello` 行；包里不再带组合补丁 |
| 测试 | `src/__tests__/plugin.test.ts` | 断言插件名、注入面、两个面各注册一次 |

两个面都只 `inject: ['workbenchUnits']` —— 工作台交出来的那个服务。宿主侧拿不到服务时打一条
warn 就退，不会把整个 entry 拖挂。

## 文件

```text
src/
  host.ts        宿主面：注册模块
  client.tsx     浏览器面：注册卡片
  messages.ts    文案（zh / en）
  __tests__/plugin.test.ts 两个面的注册测试
scripts/smoke.mjs  构建后冒烟：产物能 require、导出齐全
arch.config.mjs    一行：moduleArch()
eslint.config.mjs  两行：moduleLint()
client.js          构建产物（随仓提交，npm 包要带；dist/ 不进 git）
```

## 开发与自动检查（门禁）

```bash
pnpm install
pnpm build     # dist/host.js + client.js
pnpm test      # 单元测试
pnpm check     # 十五条模块检查项（判据）：接口约定 / 产物边界 / 源码边界 / 命令执行入口 / 卡片渲染 / arch / lint …
pnpm selfcheck # build + 产物冒烟
```

改了想马上看效果：重新 `pnpm build` 后刷新页面；宿主侧热换，不用重装。

## 创建自己的模块

从工具链开始，不要从这份复制：

```bash
pnpm exec dsh-wb-module init my-unit --template diy
```

`diy` 模板有真数据源、五种状态（五态）卡片和填好的设计记录（底稿）。完整流程见
[模块 DIY 指引](../core/skills/workbench-module-diy/SKILL.md)，
检查项与工具见 [module-tools](../module-tools/README.md)。

## 相关文档

| 想了解 | 读 |
|---|---|
| 模块怎么写、怎么装、怎么验收 | [DIY 指引](../core/skills/workbench-module-diy/SKILL.md) |
| 构建、接线、注册的细节 | [BUILD.md](../core/skills/workbench-module-diy/BUILD.md) · [WIRING.md](../core/skills/workbench-module-diy/WIRING.md) |
| 十七条检查项、模板、设计记录（底稿） | [module-tools](../module-tools/README.md) |
| 接口约定类型与共享组件 | [shared](../shared/README.md) |
