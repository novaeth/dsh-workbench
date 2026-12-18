# kit：选型、组合、最小写法

`check --only kit` 列出**当前安装的工作台提供的**成员；逐件用法在 `.d.ts` 的 JSDoc。本文件只给跨件规则与最小示例。全部从 `kit.components` / `kit.hooks` / `kit.lib` / `kit.api`（`@dsh-workbench/core/client`）取；示例中 `h = createElement`（从 `react` 引）。优先用 kit：随工作台换主题与语言。

## 1 卡片工作台

- `Card`：标题 + 刷新 + 内容，面板每格都用它：`h(Card, { t: props.t, title: t('myunit.cardTitle'), refreshing: resource.phase === 'loading', onRefresh: props.onRefresh }, body)`。
- `CardHead` 自拼卡头时用（`platformHref` 给一个即出 ↗）；`CardAnchor` 是锚点 `#wb-card-<unit>`，不写不删；`CardBoundary` 作错误边界，不自己 try/catch 渲染。

## 2 状态

五态：待机 / 加载中 / 就绪 / 就绪但空 / 读不到。

| 场景 | 用 |
|---|---|
| 有内容 | `StateBlock`（标题 + `hint` + 正文） |
| 需要先选择 / 加载中 / 读不到 | `CenteredState` |
| 就绪但空 | `EmptyState` |
| 加载中且结构已知 | `SkeletonRows` |
| 一句说明 / 报错 | `Note`（`tone: 'problem'`） |

```tsx
h(CenteredState, { icon: null, title: t('myunit.loading'), hint: t('myunit.loadingHint'), compact: true })
h(CenteredState, { icon: null, title: t('myunit.errorTitle'), detail: `${code}: ${message}`, hint: t('myunit.errorHint'), compact: true })
h(EmptyState, { text: t('myunit.empty'), compact: true })
h(StateBlock, { title: rows.title, hint: `3 条 · ${when}`, resolving: t('myunit.rows') }, table)
```

读不到：`detail` 放原始错误码与原文，不显示 0。要先判断有没有阻断用 `kit.lib.blockerOf({ error, capability, t })`（能力闸优先，都干净回 `undefined`）。

卡片正文动作统一放**右下角**（`StateBlock.actions`、`FormActions`、`BlockerState` 的 notice / inline）；`重试` 用 outline，一个 primary 只给推进动作（安装 / 登录 / 打开）。卡头只留刷新 / 设置图标钮；整张卡替换的阻断屏（图标 + 话 + 按钮）居中。`EmptyState` 默认带插画，纯文字给 `icon: null`，换图标给 `icon: h(Icon*, { size })`。

### 2.1 阻断（登录 / 权限 / 能力未安装）

`UnitBlocker` 把读口错误或能力读数直接转成统一阻断屏（登录、权限、缺插件、版本旧）：不自己拼 `blockerOfError` + `BlockerState`，也不自己写登录钮。

```tsx
h(UnitBlocker, { t, error: resource.error, platform: t('myunit.platform'), onRetry: reload,
  busy: resource.phase === 'loading', flush: true })
h(UnitBlocker, { t, capability: gate.capability, onRetry: reload })
```

`error` 与 `capability` 都给时能力读数优先；两者都干净时不画东西，可直接放卡片体里；`loginUrl` 只在 `auth-required` 且错误没带 `helpUrl` 时补登录地址。

## 3 行与记录

- `Rows` + `Row`：键值行（不手写 `ul` / `li` / div 行）：`h(Rows, null, ...items.map((one) => h(Row, { key: one.name, label: one.name, value: `${size} · ${when}` })))`。
- `ActivityBlock` / `ActivityLine` / `ActivityAction`：活动记录（时间用它）。
- `LongTaskRow` / `LongTaskSection`：长任务行与自接线版（六态见 [TOOLS.md](TOOLS.md)，进度与停止见 [LONG-TASK.md](LONG-TASK.md)）；`needs-human` 传 `intervention`；`stop` 要宿主认 signal。进度由外壳从阶段树叶子派生，模块不写 `plan`。
- `ApprovalDetail` / `ApprovalPlan`：审批屏两格，形状见 [DESIGN.md](DESIGN.md)「3 用 ASCII 沟通」末节。
- 路径显示：`shortenPath` 缩主目录（各平台都认），`pathBase` 取末段（`/` 与 `\` 都认）。

## 4 表单

`Form` 管整张表单：字段、校验时机、错误位置、首错聚焦、操作区。

```tsx
h(Form<{ branch: string }>, {
  fields: [{
    key: 'branch', label: t('myunit.branch'), value: draft.branch, onChange: onBranch,
    validate: (v) => (v === '' ? t('myunit.branchRequired') : undefined),
    control: (b) => h(TextField, { id: b.id, name: b.name, invalid: b.invalid,
      disabled: b.disabled, value: b.value, onChange: (e) => b.onChange(e.currentTarget.value) }),
  }],
  submit: { label: t('myunit.save'), busyLabel: t('myunit.saving') },
  onSubmit: save,
})
```

规则：`Form<Values>` 固定键与值类型；值与 `onChange` 同格；`visible: false` 的键在 `Values` 中可选；`validate` 同步纯函数、第二参为整张值表；控件只经 `control` 提供。

控件：`Field`（未进 `FormRow` 时包标签与说明）· `TextField`（`invalid`）· `ChoiceGroup`（`multi`）· `SelectField`（常规下拉；`variant: 'ghost'` 无边框；非原生 select）· `SaveBar`（取消 / 保存）。不手写 `<button>` / `<input>` / `<select>`；`<textarea>` 例外。

`FormActions`：操作区；`primary` 靠右、`danger` 在其左、每区一个 `primary`、窄屏折行，`busy` 带 `Spinner`。不写 `gap` / `margin` / 顺序，不借 `.wb-formActions` 槽类（F3 红）；`danger` 仅标破坏性，二次确认归调用点。`ConfirmBar`：键值走 `Rows`，错误走 `Note tone="problem"`，动作走 `FormActions`，是否询问归调用点。

## 4′ hooks

| 场景 | 用 |
|---|---|
| 卡片一次读（同 key 合流 / 事实订阅 / 上报） | `useApiResource`（非 hook 为 `requestResource`，用后必须 `release`） |
| 写后重取 / 听事实变化 | `useFactInvalidate` · `useFactRevision` · `subscribeFactRevision`（非 hook 要退订） |
| 最短忙态 | `useVisibleBusy`（`busyView` / `heldPhase`） |
| 整张卡片起步（gate + 忙 + 探针 + 上报 + blocker） | `useUnitBoard`（`read(gated)` 内调 `useApiResource`） |
| 单点 / 整表能力门 | `useCapabilityGate` / `useCapabilityMap` |
| 写（组件内不 fetch）/ 长任务 | `useHostWrite`；长任务由外壳从阶段树派生，不轮询；嵌一块用 `LongTaskSection`；是否在跑用 `longTaskIsLive` |
| 平台事实 | `usePlatform`：client 有 primaryModifier；host 有 fileManager（finder / explorer / none） |

取数链见 [LINKAGE.md](LINKAGE.md)「8 宿主侧实现」；配置见 [PANEL.md](PANEL.md)「5 配置清单」。

## 4″ 初始化与配置

先用 `useUnitSetup` + `SetupShell`，写法与失败 / 编辑规则见 [SETUP.md](SETUP.md)。

## 5 表单三层：面 → 行 → 控件

一张表单一个 `Form`；不另设操作区（`Form` 组 `[...extra, ...cancel, submit(primary)]`）。`FormRows` + `FormRow` + `FormActions` 仅用于非整表场景：单行嵌入、工具栏、卡头按钮。

```tsx
h(FormRows, null,
  h(FormRow, { label: t('myunit.mode'), htmlFor: 'myunit-mode', hint: t('myunit.modeHint') },
    h(SelectField, { id: 'myunit-mode', value, options, onChange: setMode })))
```

- 标签归 `FormRow`（默认左置；`layout: 'stacked'` 堆叠）；进了 `FormRow` 不再给控件 `label` / `hint`，`hint` 与 `problem` 二选一、错误优先。
- 行是 `<div>`，`<label>` 只包标签文字；要点标签聚焦 / 展开控件，给 `FormRow.htmlFor` 与控件 `id` 同值（`Form` 按 `field.key` 自动接成 `wb-form-<key>`）；不给 `htmlFor` 就只是排布。
- 错误：位置与外观归 `FormRow.problem` + 控件 `invalid`；校验逻辑留在模块（纯函数 + 文案，交给 `validate`）；"是否提交过"与首错聚焦归 `Form`。
- 选择：候选多 / 需搜索 / 需分组 / 可能读不到 → `SelectField`；候选少 / 要全览 / 多选 → `ChoiceGroup`；loading 一律 `Spinner`。
- 尺寸：字段控件默认 28；行距与标签列宽归 `FormRow(s)`；控件宽度归控件槽，非行子项自动通栏。

反例：手写标签行（F1）、自管行距（F2）、裸 `<form>` / 手写行槽类（F4）。时点：`Form` / `ConfirmBar` 需工作台发版含它们后把 peer 下限抬到该版。

## 6 其他

- `Link`：唯一外链（`h(Link, { href, children })`），不去箭头、文案不带 `→`、不手写 `<a>`。
- `SettingsSection` / `Stack` / `BlockerState` / `Tip`：设置节 / 竖排 / 阻断屏 / Tooltip（纯图必须有它或 `aria-label`）。
- 图标：`IconPanelScreen` / `IconModuleMark` / `IconNpm` / `IconOpencli`；其余从 dsh `Icon*Regular` 取，不自绘。
- 真机无法构造的状态：`src/components/__tests__/OverviewCard.test.ts` 覆盖五态。

## 7 规则

1. 调用点只给数据与语义；外观类名只允许布局槽（通栏、外边距、网格位置）。
2. 字号与颜色走 kit 与令牌。令牌名现查不猜：用 `workbench_diy_surface` 查，或读已安装的 dsh 与工作台令牌声明；`--dsw-…` 连浅 / 深值。刻度外字面值在模块 `DEVELOPING.md` 说明（[PANEL.md](PANEL.md)「6 界面规则」）。
3. 自写 CSS 只写布局（flex / grid / gap / 对齐）。

## 8 需要 kit 没有的标准控件

查 `workbench_diy_surface` 或 `check --only primitives`（`--all` / `--json` / `--file <名>`）；写入 `dsh.client.external` 加 `@deepseek-ai/dsh-client-ui-primitives`，`devDependencies` 用与工作台一致的精确版，改后 `pnpm install`。边界见 [PANEL.md](PANEL.md)「9 kit 不够时」。
