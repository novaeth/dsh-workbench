# 自动检查（门禁）

`check` 只看十七条判据（不含构建与测试）；发布前的自动检查（`workbench_diy_gate` → `release --gate`）是构建 / 类型 / 测试 / 自检 / 模块检查 / 设计检查六项，结果 15 分钟内有效；源码、产物、工具链变动或工作台重启后重新运行。

`release` / `publish` 用 `check --package <本包>`：单模块检查项只跑本包，兄弟模块问题不挡；模块标识重复、供应来源冲突、工作台源码点名模块仍按全工作区校验。整仓状态用仓库根不带 `--package` 的 `check`。

| 判据 | 检查 / 修法 |
|---|---|
| `contracts` | 清单 ↔ 代码 ↔ `design.json` 漂移；站点引用 / 未用 / origins / 信封。修：`unit` 重名换名；`dsh.workbenchFaces` 两个源码入口；至少保留 `build` / `typecheck` / `test` / `selfcheck` 四个脚本（模板共 10 个）；`private: true`；`tools` 与 `registerTools()` 一致；`design.json` 对键名；生成物过期运行 `sync`；配方只写 `site`，站点表不多不少，`host.origins` 由站点推导 |
| `protocol` | `dsh.workbench` 版本 / 形状 / 多余键。修：补 `"apiVersion": 3`；`unit` / `title` / `card` / `tools` / `host` 写全（名字 `{ zh, en }`；无卡片 `null`、无工具 `[]`）；删协议外键（`faces` 在 `dsh.workbenchFaces`；不写 `scope`） |
| `combo` | 工作台模块声明了 `dsh.bundle`（私有包跳过）。修：删 `dsh.bundle`；装载只走 profile 依赖 + `wb-<unit>` 行 |
| `bundles` | 运行时互串：浏览器产物含 node 内置 / 宿主产物含 DOM、react。修：不 import 对方那侧 |
| `source` | 非种子 `@deepseek-ai/*`；宿主碰 dsh 浏览器包；`@/` 指工作台；根入口取运行值；客户端引 `/host`；手写进程 / PATH / 文件锁 / 状态原子写（import 首选库放行）。修：宿主只用 Node 侧；种子词仅在 client 可达文件；`@/` 只指自己 `src/`；运行值浏览器走 `kit`、宿主走 `shared/host`；进程 / 锁 / 状态写交工作台 |
| `wording` | `messages` 的上屏文案含口语词（看看 / 弄得 / 没能…）、内部词（声明 / 宿主 / 投影 / 探测…），或整句是空话（操作成功 / 请稍后重试）。修：按 [COPY.md](COPY.md) 的「原因写什么」改写；词表在 `@dsh-workbench/module-tools` 的 `src/copy-terms.mjs`，判据只读构建产物，改完先 build |
| `seam` | 子进程绕过 `deps.seam` / 直接用 `child_process`；清单 `writes` 与请求不一致。修：走 `deps.seam.run({ scope: 'unit' \| 'workspace', command })`；清单补 `host.writes` |
| `primitives` | 声明 `external` 但产物无物证（原语被内联）。修：`dsh.client.external` 声明；devDependency 精确版对齐；产物中为 `require(...)` |
| `kit` | 用了 peer 下限工作台没有的成员（首帧 `Element type is invalid`）。修：只用 peer 范围内成员；下限抬到实际使用版 |
| `cards` | 八种工作台侧输入 × `zh` / `en` 下崩溃 / 空白 / 脏值。修：五种状态可画；外层 `Card`；卡片用到的文案键双语齐（名字走清单 `title`）；不断言具体态（归 `plugin.test.ts`） |
| `standalone` | 依赖工作台源码才能构建。修：不引用工作台源码；`tsconfig.paths` 用相对路径 |
| `markers` | 私有源 / 私网地址 / 内网域名进入公开包。修：不进包；配置落模块配置面；组织词表由 `DSH_WB_INTERNAL_MARKERS` 提供 |
| `alias` | `@/` 指向工作台源码。修：`@/` 只指自己 `src/` |
| `style` | 模块定义 `.wb-*`；手写行 / 操作区 / 表单（F1–F4）；`--dsw-*` / `--wb-*` 不在现读令牌清单。修：样式走 `*.module.css`（无 `wb-` 前缀）；借工作台类用 `:global(.wb-…)`；行 / 操作区用 `FormRow(s)` / `FormActions`，表单用 `Form`（[KIT.md](KIT.md)「5 表单三层：面 → 行 → 控件」）；F4：裸 `<form` 或手写 `wb-formRow` / `wb-formRows` / `wb-field`；令牌名读令牌声明 |
| `arch` | 结构：巨文件 / 反向依赖 / 跨运行时 / 表外目录 / 模型无测试 / 测试住 `__tests__`；覆盖率（M03–M06）恒开启，缺基线即红；依赖白名单（含 execa / which / proper-lockfile / write-file-atomic / dayjs / zod）+ `shell-quote` / `shelljs` / `zx` deny；能力首选 dayjs / structuredClone / URLSearchParams / zod（日期已是硬门禁）。修：见「第十二条」 |
| `lint` | 语法：`as any` / `console` / `debugger` / 颜色字面量 / `!important` / 直接读 `process.platform` / `versions.electron` / `dshDesktop` / `navigator.userAgent` / react-hooks / 空 catch / 未使用的 catch 参数。修：见「第十三条」；确实要忽略的写在那一行 `// eslint-disable-next-line no-empty` 并说明原因 |

## 运行范围

用 `pnpm exec dsh-wb-module …`；命令、`--only` 判据名与模板参数看 `--help` / `check --list`。`check` 不跑 `pnpm test`，状态、换算与边界测试自行运行。`check:duplication` 用 jscpd 扫 `src` / `scripts`（配置 `.jscpd.json`），`duplicates` 判据在 `check` 里运行它；`duplication:report` 把 HTML / JSON 出到 `coverage/duplication/`。「不适用」不等于「通过」（`standalone` 需要工作台源码在场，`markers` 只扫公开包）；汇总行列未检查项。站点审查：字面 origin 应放进 `host.sites`（`contracts` 只警告）；站点表与配方一一对应；安装预览站点即模块实际读写站点。

## 第十二条 `arch`

只检查带 `arch.config.mjs` 的模块；无文件 = 不适用（skip）。

```js
import { moduleArch } from '@dsh-workbench/module-tools/arch';
export default moduleArch();
```

报错 `<包名>: <文件>:<行> <说明>（<规则>）—— <hint>`；仅 `error` 阻断（`warn` 提示），配置 import / 语法错也红。规则（`S01` 表外目录、`S21` 反向依赖、`S23` 跨运行时、`S16` 超长、`S84` 测试不在 `__tests__`、`M08` 无测试、`M03` 零覆盖、`M04` 覆盖率、`M05` 改动文件有覆盖、`M06` 报告新鲜、`D12` 刻度外值、`D09` `!important`、`D17` 未使用类）与修法以报错行尾 hint 为准。覆盖率恒开启（`coverage: false` 被忽略），非 `moduleArch()` 配置与缺基线同红；基线用 `check --only arch --update-coverage` 抬高；`exceptions` 每条带 `reason`；层序表与 `dsh.workbenchFaces` 所指两个面不可调。

## 第十三条 `lint`

只检查带 `eslint.config.mjs` 的模块；无文件 = 不适用。`rootDir` 固定 typescript-eslint 的 `tsconfigRootDir`（不传会报 `No tsconfigRootDir was set…`）。

```js
import { moduleLint } from '@dsh-workbench/module-tools/lint';
export default moduleLint({ rootDir: import.meta.dirname });
```

仅 `error` 算红，`warn` 计数；聚合最多 40 条，`--only lint` 全列；配置无法加载也红。规则（`no-explicit-any` / `no-console` / `no-debugger` / `no-restricted-syntax` / `react-hooks/*` / `no-unused-vars`）与修法以报错原文为准；平台差异宿主读 `deps.surface`、浏览器读 `kit.hooks.usePlatform()`。放宽用 `moduleLint({ ignores, rules })` 或按目录追加一块：

```js
export default [
  ...moduleLint({ rootDir: import.meta.dirname, rules: { 'no-console': 'off' } }),
  { files: ['src/legacy/**'], rules: { '@typescript-eslint/no-explicit-any': 'off' } },
];
```

不改规则集：检查项把 `moduleLint()` 整份 8 块与配置逐块比（名字 / `files` / `rules`；`/overrides`、`/root` 不比），全局 ignores 按超集比；少块、重名、改规则值、`export default []`、`.filter(…)` 均红。`lint --fix` 自动修项，`check` 不改文件。

## 怀疑门禁

骨架刚 `init`、未改动就失败，说明是模板或工具的问题，与模块无关。
