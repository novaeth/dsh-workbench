# 初始化为配置页（`useUnitSetup` + `SetupShell`）

模块要"先配一次、之后进主页"时用它；不自己写相位机、步骤条与保存后重读。

```tsx
const setup = useUnitSetup({
  steps: [
    { id: 'identity', title: t('myunit.step.identity'),
      render: (ctx) => h(IdentityFields, { t, values: ctx.values, onChange: ctx.setValues }),
      canLeave: (values) => values['name'] !== '' },
    { id: 'envs', title: t('myunit.step.envs'),
      render: (ctx) => h(EnvPicker, { t, values: ctx.values, onChange: ctx.setValues }),
      submit: (values) => saveUnitConfig(values) },
  ],
  read: async () => {
    const response = await apiGet(MYUNIT_CONFIG_ROUTE, { path });
    if (!response.ok) throw new Error(response.error.message);
    return { configured: response.config !== null, values: { ...(response.config ?? {}) } };
  },
});

h(SetupShell, {
  setup,
  labels: {
    back: t('myunit.back'), next: t('myunit.next'), finish: t('myunit.finish'),
    save: t('myunit.save'), saving: t('myunit.saving'), cancel: t('myunit.cancel'),
    reading: t('myunit.reading'), failed: t('myunit.failed'),
  },
  renderHome: () => h(HomeBody, { t }),
});
```

- 步骤**动态**：`canLeave` 决定能不能走，`next(values)` 返回下一步 id（`null` = 完成）；不给 `next` 就按数组顺序走。
- 每步要存就挂 `submit`；最后一步 `next` 返回 `null` 时相位到 `ready`，工作台用 `renderHome()` 替换当前页。
- `edit` 模式把同一组步骤摊成一页，底部 `SaveBar` 走 `write(values)`；保存成功回调 `onSaved`。
- 读失败时工作台只给一句失败文案；登录 / 权限阻断在卡里用 `UnitBlocker` 判（工作台不认错误码）。
- `values` 是 `Record<string, unknown>`，字段强转留在模块自己的 type guard 里。
