# 接工作台：依赖、禁区、安装、热换

[BUILD.md](BUILD.md) 的后半。发布见 [PUBLISH.md](PUBLISH.md)；运行子进程见 [SEAM.md](SEAM.md)；设计见 [DESIGN.md](DESIGN.md) / [STEPS.md](STEPS.md)；自动检查（门禁）见 [REVIEW.md](REVIEW.md)。

## 1 依赖

| 需要 | 来源 |
|---|---|
| 工作台侧纯函数 / 常量 | 优先 `deps`（`HostKit`）；声明与说明读 `UnitMountDeps` / `HostKit` 的 JSDoc，定位用 `workbench_diy_surface`；顶层常量仍从 `@dsh-workbench/shared/host` 取（`dependencies`） |
| 平台信息（deployment / 能力 / 工具链） | `deps.surface`（`HostSurface`），工具闭包里用；不读 `process.platform` |
| 让模型查看 / 提炼 / 起子 agent | `deps.ai`（`AiPort`）：[AI.md](AI.md)；不自己 `ctx.get('llm')`、不存图片 |
| 读站点数据 | `deps.data`：单跳 `request(recipe)`，多跳 `plan({ steps })`，二进制 / DOM 才写脚本：[DATASOURCE.md](DATASOURCE.md) |
| 浏览器平台事实（Desktop / web、hostOs、能力） | `kit.hooks.usePlatform()`：client 现算（`primaryModifier`），host 来自 health（`fileManager`，没读到按未知处理） |
| 浏览器侧 hooks / 组件 / 图标 / 文案工具 | `@dsh-workbench/core/client` 的 `kit` |
| kit 没有的 dsh 控件 / 图标 | `@deepseek-ai/dsh-client-ui-primitives`（`dsh.client.external` + 精确版 devDependency；[KIT.md](KIT.md)「8 需要 kit 没有的标准控件」） |
| 类型 | `import type` |
| 工作台 | `@dsh-workbench/core`（peer，安装时比版本） |

成员清单用命令取：`check --only kit`（当前安装工作台的真实产物）、`check --only primitives`（dsh 原语导出、与 kit 求交、需写进 `package.json` 的两行）。

共享包入口按运行时分离（`source` 判据）：

- 根入口只许 `import type`。浏览器侧取运行值会打包进第二份实例；宿主侧取运行值会使 `dist/host.js` 拉入 dsh 浏览器件。浏览器运行值走 `kit`，宿主运行值走 `@dsh-workbench/shared/host`。
- 契约类型（`Translate` / `ApiError`…）从根入口取，允许。

单例只能一份：kit 的 hooks 与容器组件不得复制进模块，否则表现为"agent 改完面板不自动刷新"。

## 2 会被门禁拦的写法

| 写法 | 结果 |
|---|---|
| DOM + CSS 重画 dsh 已有控件（按钮、弹窗、输入框、图标） | 第二份材质与交互；先从 `kit` 取 |
| `import '@deepseek-ai/dsh-client-ui-primitives'` | 允许，需三处齐：仅浏览器侧、`dsh.client.external` 声明、产物中为 `require`（否则被内联，`primitives` 红） |
| `import '@/shared/…'`、`../../core/src/…` | `@/` 只指自己 `src/`；跨包用包名 |
| 公开包写内网地址 / 域名 / 企业名 | `markers` 红 |

纪律：样式走 `*.module.css`，类名不带 `wb-` 前缀（借工作台类写 `:global(.wb-…)`）；`src/**` 零注释；用户说明写 `README.md`，作者说明写 `DEVELOPING.md` 或 spec。

## 3 安装、添加到看板

`workbench_diy_install`（`unit=<id>`）：只识别当前工作区创建的模块；安装后在当前工作区面板中打开，不弹审批。

- 只需安装一次。包名已在配置中时再调会提示已安装；迭代开发用 `workbench_diy_build`。
- 安装不等于添加到看板；返回提示尚未打开时，等生效后再调 `workbench_diy_show`（只做添加到看板）。
- 状态不明时问 `workbench_diy_status`（`unit=…`）：是否已安装 / 面板是否识别 / 项目内是否已打开 / 产物是否齐全 / 源码是否新于产物 / 下一步。不自行拼合面板、配置、目录三处信息；故障见 [LIFECYCLE.md](LIFECYCLE.md)。

DIY 族仅在选了 DIY 模式的会话出现（按模式，不按工作区）；全表见 [FAMILY.md](FAMILY.md)。普通项目安装用 `workbench_modules_install` / `workbench_modules_uninstall`。

## 4 热换

安装后不再重复安装。改源码后调用 `workbench_diy_build`（`unit=…`）：

- 它在宿主侧跑 `dsh-wb-module build --no-push`：产物写进模块目录，投放记录由宿主写进 `$DSH_WORKBENCH_HOME/diy/outbox/<unit>.json`，宿主读到后重新对账；不弹审批。
- 不在 shell 手跑 `dsh-wb-module build`：投放目录在工作台数据树下、会话工作区外，会被沙箱拦成 EPERM，再回头要权限。独立开发或 CI 里跑 CLI 带 `--no-push`，自己决定产物落地。
- 宿主侧 → `dist/host.js`：秒级热换，不重启、不刷新。客户端侧 → `client.js`：构建后刷新页面；`*.module.css` 同样经构建与刷新生效。
- 改 `package.json` 的 `dsh.client` / `exports["./client"]`：需重启（安装声明变更）。
- 模块放在自己的工作区（不在工坊）也生效：工具把写入域收窄到模块目录，不弹审批。

未生效、缺推送与必须重启的处理见 [LIFECYCLE.md](LIFECYCLE.md)。
