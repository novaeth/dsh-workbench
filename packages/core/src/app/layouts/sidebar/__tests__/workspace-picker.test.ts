import { describe, expect, it } from 'vitest';
import { dictionaries, type Translate } from '@dsh-workbench/shared';
import type { EnvironmentView, WorkspaceView } from '@dsh-workbench/shared';
import type { Attention, WorkspaceAttention } from '@/modules/sessions';
import {
  workspacePickerInitialState,
  workspacePickerReduce,
  workspacePickerSceneOf,
  type WorkspacePickerOrder,
  type WorkspacePickerSceneInput,
  type WorkspacePickerUngrouped,
} from '../workspace-state/workspace-picker';

const t: Translate = (key, params) => {
  const text = (dictionaries.zh as Record<string, string>)[key] ?? key;
  if (params === undefined) return text;
  return Object.keys(params).reduce(
    (out, name) => out.replaceAll('{' + name + '}', String(params[name])),
    text,
  );
};

const at = (workspaceId: string, path: string, title?: string, defaultEnvironmentId = 'env'): WorkspaceView => {
  const parts = path.split('/').filter((part) => part !== '');
  return {
    workspaceId,
    defaultEnvironmentId,
    path,
    title: title ?? parts[parts.length - 1] ?? '',
    sessionIds: [],
    createdAt: 0,
    updatedAt: 0,
  };
};

const PROJECT_A = at('w-a', '/Users/you/项目/团队/team-app');
const PROJECT_B = at('w-b', '/Users/you/项目/个人/dsh-workbench', 'dsh工作台');
const DEFAULT = at('w-default', '/Users/you/Documents/default-workspace', 'default-workspace');
const WORKSHOP = at('w-workshop', '/Users/you/.dsh/workbench/diy', '工作台DIY');

const attentionOf = (entries: Record<string, WorkspaceAttention> = {}): Attention => ({
  byWorkspace: new Map(Object.entries(entries)),
  elsewhere: null,
  overall: null,
});

const warning: WorkspaceAttention = { severity: 'warning', count: 1 };
const done: WorkspaceAttention = { severity: 'done', count: 1 };
const ongoing: WorkspaceAttention = { severity: 'ongoing', count: 1 };

const ordering = (
  attention: Record<string, WorkspaceAttention> = {},
  recency: Record<string, number> = {},
): WorkspacePickerOrder => ({
  attention: new Map(Object.entries(attention)),
  recency: new Map(Object.entries(recency)),
});

const openState = (order: WorkspacePickerOrder): ReturnType<typeof workspacePickerInitialState> =>
  workspacePickerReduce(workspacePickerInitialState(0), { type: 'open-change', open: true, order });

type SceneOverrides = Partial<Omit<WorkspacePickerSceneInput, 'items'>> & {
  readonly items: readonly WorkspaceView[];
};

function sceneOf(overrides: SceneOverrides) {
  const state = overrides.state ?? workspacePickerInitialState(0);
  return workspacePickerSceneOf({
    items: overrides.items,
    state,
    current: overrides.current ?? null,
    attention: overrides.attention ?? attentionOf(),
    recency: overrides.recency ?? new Map(),
    environments: overrides.environments ?? [],
    compact: overrides.compact ?? false,
    loading: overrides.loading ?? false,
    t: overrides.t ?? t,
    menuWorkspaceId: overrides.menuWorkspaceId ?? null,
    ungrouped: overrides.ungrouped,
  });
}

const ungroupedOf = (overrides: Partial<WorkspacePickerUngrouped> = {}): WorkspacePickerUngrouped => ({
  id: 'ungrouped',
  label: '未分组',
  present: true,
  active: false,
  ...overrides,
});

const env = (environmentId: string, folders: readonly string[]): EnvironmentView => ({
  environmentId,
  resources: folders.map((path) => ({ kind: 'dir', path })),
  createdAt: '',
  updatedAt: '',
});

describe('workspacePickerReduce：打开冻结、关闭释放与关闭信号', () => {
  it('初始状态', () => {
    expect(workspacePickerInitialState(7)).toEqual({
      open: false,
      hoverId: null,
      triggerHover: false,
      frozenOrder: null,
      seenPickerClose: 7,
    });
  });

  it('打开时记下冻结的排序键', () => {
    const order = ordering({ 'w-a': warning }, { 'w-a': 3 });
    const state = openState(order);
    expect(state.open).toBe(true);
    expect(state.frozenOrder).toBe(order);
  });

  it('关闭时释放冻结的排序键', () => {
    const opened = openState(ordering({ 'w-a': warning }));
    const closed = workspacePickerReduce(opened, { type: 'open-change', open: false, order: ordering() });
    expect(closed.open).toBe(false);
    expect(closed.frozenOrder).toBeNull();
  });

  it('重复的打开 / 关闭不换新状态', () => {
    const initial = workspacePickerInitialState(0);
    expect(workspacePickerReduce(initial, { type: 'open-change', open: false, order: ordering() })).toBe(initial);
    const opened = openState(ordering());
    expect(workspacePickerReduce(opened, { type: 'open-change', open: true, order: ordering() })).toBe(opened);
  });

  it('hover 与 triggerHover 跟着意图走', () => {
    const initial = workspacePickerInitialState(0);
    const hovered = workspacePickerReduce(initial, { type: 'hover', hoverId: 'w-a' });
    expect(hovered.hoverId).toBe('w-a');
    expect(workspacePickerReduce(hovered, { type: 'hover', hoverId: 'w-a' })).toBe(hovered);
    expect(workspacePickerReduce(hovered, { type: 'hover', hoverId: null }).hoverId).toBeNull();
    const trigger = workspacePickerReduce(initial, { type: 'trigger-hover', triggerHover: true });
    expect(trigger.triggerHover).toBe(true);
    expect(workspacePickerReduce(trigger, { type: 'trigger-hover', triggerHover: true })).toBe(trigger);
  });

  it('pickerClose 只在数字变化时关闭一次，并释放冻结顺序', () => {
    let state = openState(ordering({ 'w-a': warning }));
    state = { ...state, seenPickerClose: 3 };
    expect(workspacePickerReduce(state, { type: 'picker-close', pickerClose: 3 })).toBe(state);
    const closed = workspacePickerReduce(state, { type: 'picker-close', pickerClose: 4 });
    expect(closed.open).toBe(false);
    expect(closed.frozenOrder).toBeNull();
    expect(closed.seenPickerClose).toBe(4);
    expect(workspacePickerReduce(closed, { type: 'picker-close', pickerClose: 4 })).toBe(closed);
  });
});

describe('workspacePickerSceneOf：分区与排序', () => {
  it('用户项目 / 默认工作区 / 工坊各归各的，顺序固定为 项目 → 默认 → 工坊', () => {
    const scene = sceneOf({ items: [WORKSHOP, DEFAULT, PROJECT_A, PROJECT_B] });
    expect(scene.rows.map((row) => row.value)).toEqual(['w-a', 'w-b', 'w-default', 'w-workshop']);
    expect(scene.rows.map((row) => row.group)).toEqual(['工作区', '工作区', '其他', '工坊']);
  });

  it('只有项目时即使条目多也不画分组标题', () => {
    const items = [
      at('w1', '/a/one'),
      at('w2', '/a/two'),
      at('w3', '/a/three'),
      at('w4', '/a/four'),
    ];
    const scene = sceneOf({ items });
    expect(scene.rows.every((row) => row.group === undefined)).toBe(true);
  });

  it('条目少于四条时不摆标题', () => {
    const scene = sceneOf({ items: [PROJECT_A, DEFAULT, WORKSHOP] });
    expect(scene.rows.map((row) => row.group)).toEqual([undefined, undefined, undefined]);
    expect(scene.rows.map((row) => row.value)).toEqual(['w-a', 'w-default', 'w-workshop']);
  });

  it('默认工作区按身份识别：改别名或搬到别处的 default-workspace 仍在默认那一段', () => {
    const renamed = at('w-renamed', DEFAULT.path, '文档暂存');
    const moved = at('w-moved', '/Users/you/elsewhere/default-workspace', '别处的项目');
    const scene = sceneOf({
      items: [PROJECT_A, PROJECT_B, at('w-p3', '/a/p3'), renamed, moved],
    });
    expect(scene.rows.find((row) => row.value === 'w-renamed')?.group).toBe('其他');
    expect(scene.rows.find((row) => row.value === 'w-moved')?.group).toBe('其他');
  });

  it('工坊优先于默认工作区：同一条不会被分到两段里', () => {
    const both = at('w-both', WORKSHOP.path, 'default-workspace');
    const scene = sceneOf({ items: [PROJECT_A, PROJECT_B, at('w-p3', '/a/p3'), both] });
    expect(scene.rows.find((row) => row.value === 'w-both')?.group).toBe('工坊');
    expect(scene.rows.some((row) => row.group === '其他')).toBe(false);
  });

  it('工坊目录只是次要文件夹：按 environment 仍归工坊那一段', () => {
    const project = at('w-app', '/a/app');
    const secondary = at('w-shop', '/a/app', 'app', 'env-shop');
    const environments = [env('env-shop', ['/a/app', WORKSHOP.path])];
    const scene = sceneOf({ items: [secondary, project], environments });
    expect(scene.rows.map((row) => row.value)).toEqual(['w-app', 'w-shop']);
  });

  it('组内按 待审批 → 通知 → 在跑 → 无状态 排', () => {
    const items = [at('w-idle', '/a/idle'), at('w-run', '/a/run'), at('w-done', '/a/done'), at('w-warn', '/a/warn')];
    const scene = sceneOf({
      items,
      attention: attentionOf({ 'w-warn': warning, 'w-done': done, 'w-run': ongoing }),
    });
    expect(scene.rows.map((row) => row.value)).toEqual(['w-warn', 'w-done', 'w-run', 'w-idle']);
  });

  it('同档按最近活动降序，再退宿主顺序', () => {
    const items = [at('w-b', '/a/b'), at('w-a', '/a/a'), at('w-c', '/a/c')];
    const scene = sceneOf({
      items,
      recency: new Map([
        ['w-b', 5],
        ['w-a', 5],
        ['w-c', 9],
      ]),
    });
    expect(scene.rows.map((row) => row.value)).toEqual(['w-c', 'w-b', 'w-a']);
  });

  it('档位优先于最近活动', () => {
    const items = [at('w-idle', '/a/idle'), at('w-run', '/a/run')];
    const scene = sceneOf({
      items,
      attention: attentionOf({ 'w-run': ongoing }),
      recency: new Map([
        ['w-idle', 9],
        ['w-run', 1],
      ]),
    });
    expect(scene.rows.map((row) => row.value)).toEqual(['w-run', 'w-idle']);
  });

  it('只有待审批（rank 0）那一段整段上浮，通知与在跑不搬组', () => {
    const items = [PROJECT_A, PROJECT_B, DEFAULT, WORKSHOP];
    const lifted = sceneOf({ items, attention: attentionOf({ 'w-default': warning }) });
    expect(lifted.rows.map((row) => row.group)).toEqual(['其他', '工作区', '工作区', '工坊']);
    const notified = sceneOf({ items, attention: attentionOf({ 'w-default': done }) });
    expect(notified.rows.map((row) => row.group)).toEqual(['工作区', '工作区', '其他', '工坊']);
    const running = sceneOf({ items, attention: attentionOf({ 'w-workshop': ongoing }) });
    expect(running.rows.map((row) => row.group)).toEqual(['工作区', '工作区', '其他', '工坊']);
  });

  it('多段同时有 pending 时保持固定段序', () => {
    const items = [PROJECT_A, PROJECT_B, DEFAULT, WORKSHOP];
    const scene = sceneOf({
      items,
      attention: attentionOf({ 'w-b': warning, 'w-default': warning, 'w-workshop': warning }),
    });
    expect(scene.rows.map((row) => row.value)).toEqual(['w-b', 'w-a', 'w-default', 'w-workshop']);
    expect(scene.rows.map((row) => row.group)).toEqual(['工作区', '工作区', '其他', '工坊']);
  });
});

describe('workspacePickerSceneOf：打开冻结排序键，圆点读实时 attention', () => {
  it('冻结期间沿用打开时的排序，关闭后实时顺序生效', () => {
    const items = [at('w-a', '/a/a'), at('w-b', '/a/b')];
    const frozen = openState(ordering({}, { 'w-a': 2, 'w-b': 1 }));
    const frozenScene = sceneOf({
      items,
      state: frozen,
      attention: attentionOf({ 'w-b': warning }),
      recency: new Map([
        ['w-b', 9],
        ['w-a', 1],
      ]),
    });
    expect(frozenScene.rows.map((row) => row.value)).toEqual(['w-a', 'w-b']);
    expect(frozenScene.rows.find((row) => row.value === 'w-b')?.attention).toEqual(warning);
    const liveScene = sceneOf({
      items,
      state: workspacePickerReduce(frozen, { type: 'open-change', open: false, order: ordering() }),
      attention: attentionOf({ 'w-b': warning }),
      recency: new Map([
        ['w-b', 9],
        ['w-a', 1],
      ]),
    });
    expect(liveScene.rows.map((row) => row.value)).toEqual(['w-b', 'w-a']);
  });
});

describe('workspacePickerSceneOf：reveal 与 currentId', () => {
  it('有结果就取最高优先级，在跑不算，当前工作区只是兜底', () => {
    const current = at('w-current', '/a/current');
    const running = at('w-running', '/a/running');
    const finished = at('w-finished', '/a/finished');
    const scene = sceneOf({
      items: [current, running, finished],
      current,
      attention: attentionOf({ 'w-running': ongoing, 'w-finished': done }),
    });
    expect(scene.revealId).toBe('w-finished');
    const fallback = sceneOf({
      items: [current, running],
      current,
      attention: attentionOf({ 'w-running': ongoing }),
    });
    expect(fallback.revealId).toBe('w-current');
    const none = sceneOf({ items: [running], current: null });
    expect(none.revealId).toBeNull();
  });

  it('当前是未分组时 currentId 与 revealId 都指向未分组', () => {
    const scene = sceneOf({
      items: [PROJECT_A, at('w-done', '/a/done')],
      current: PROJECT_A,
      attention: attentionOf({ 'w-done': done }),
      ungrouped: ungroupedOf({ active: true }),
    });
    expect(scene.currentId).toBe('ungrouped');
    expect(scene.revealId).toBe('ungrouped');
    expect(scene.rows.find((row) => row.value === 'w-a')?.current).toBe(false);
  });

  it('未分组不活跃时 currentId 仍是当前工作区', () => {
    const scene = sceneOf({
      items: [PROJECT_A],
      current: PROJECT_A,
      ungrouped: ungroupedOf({ active: false }),
    });
    expect(scene.currentId).toBe('w-a');
    expect(scene.rows.map((row) => row.value)).toEqual(['w-a', 'ungrouped']);
  });
});

describe('workspacePickerSceneOf：trigger 可见性、tooltip 与右键菜单', () => {
  const base = { items: [PROJECT_A, PROJECT_B], current: PROJECT_A };

  it('compact / open / loading 时不出触发器，正常时指向当前工作区', () => {
    expect(sceneOf({ ...base, compact: true }).trigger.workspace).toBeNull();
    expect(sceneOf({ ...base, loading: true }).trigger.workspace).toBeNull();
    expect(sceneOf({ ...base, state: openState(ordering()) }).trigger.workspace).toBeNull();
    expect(sceneOf(base).trigger.workspace).toEqual(PROJECT_A);
    expect(sceneOf({ ...base, loading: true }).trigger.menuOpen).toBe(false);
    expect(sceneOf({ ...base, loading: true }).trigger.actionActive).toBe(false);
  });

  it('当前是未分组时隐藏触发器，tooltip 用未分组 label', () => {
    const scene = sceneOf({ ...base, ungrouped: ungroupedOf({ active: true, label: '未分组会话' }) });
    expect(scene.trigger.workspace).toBeNull();
    expect(scene.trigger.tooltip).toBe('未分组会话');
  });

  it('tooltip 用当前工作区的文件夹与工坊提示，没有当前时为空', () => {
    const environments = [env('env', ['/Users/you/项目/团队/team-app', WORKSHOP.path])];
    const scene = sceneOf({ ...base, environments });
    expect(scene.trigger.tooltip).toContain(t('project.folders.main', { path: PROJECT_A.path }));
    expect(scene.trigger.tooltip).toContain(t('project.folders.other', { path: WORKSHOP.path }));
    expect(scene.trigger.tooltip).toContain(dictionaries.zh['project.workshop.notMain']);
    expect(sceneOf({ ...base, current: null }).trigger.tooltip).toBe('');
  });

  it('菜单开着或 triggerHover 时 action 激活，菜单开在当前工作区时 menuOpen 为真', () => {
    expect(sceneOf(base).trigger.actionActive).toBe(false);
    expect(sceneOf({ ...base, menuWorkspaceId: 'w-b' }).trigger.menuOpen).toBe(false);
    const menuCurrent = sceneOf({ ...base, menuWorkspaceId: 'w-a' });
    expect(menuCurrent.trigger.menuOpen).toBe(true);
    expect(menuCurrent.trigger.actionActive).toBe(true);
    const hover = workspacePickerReduce(workspacePickerInitialState(0), { type: 'trigger-hover', triggerHover: true });
    expect(sceneOf({ ...base, state: hover }).trigger.actionActive).toBe(true);
  });

  it('右键菜单在 compact / loading / 未分组活跃时禁用，打开列表时仍可用', () => {
    expect(sceneOf(base).trigger.contextMenu).toBe(true);
    expect(sceneOf({ ...base, state: openState(ordering()) }).trigger.contextMenu).toBe(true);
    expect(sceneOf({ ...base, compact: true }).trigger.contextMenu).toBe(false);
    expect(sceneOf({ ...base, loading: true }).trigger.contextMenu).toBe(false);
    expect(sceneOf({ ...base, ungrouped: ungroupedOf({ active: true }) }).trigger.contextMenu).toBe(false);
  });
});

describe('workspacePickerSceneOf：行计划与未分组行', () => {
  it('工作区行带上标签、tooltip、当前与高亮、action 可见性与菜单开关', () => {
    const state = workspacePickerReduce(workspacePickerInitialState(0), { type: 'hover', hoverId: 'w-b' });
    const scene = sceneOf({
      items: [PROJECT_A, PROJECT_B],
      current: PROJECT_A,
      menuWorkspaceId: 'w-a',
      state,
      attention: attentionOf({ 'w-b': done }),
    });
    const rowA = scene.rows.find((row) => row.value === 'w-a');
    const rowB = scene.rows.find((row) => row.value === 'w-b');
    expect(rowA).toMatchObject({
      value: 'w-a',
      workspaceId: 'w-a',
      kind: 'workspace',
      attention: null,
      label: { dir: 'team-app', name: '' },
      current: true,
      reveal: false,
      actionVisible: true,
      menuOpen: true,
    });
    expect(rowA?.tooltip).toContain(t('project.folders.main', { path: PROJECT_A.path }));
    expect(rowB).toMatchObject({
      value: 'w-b',
      kind: 'workspace',
      attention: done,
      label: { dir: 'dsh-workbench', name: 'dsh工作台' },
      current: false,
      reveal: true,
      actionVisible: true,
      menuOpen: false,
    });
  });

  it('action 只在 hover 或菜单开时出现，未分组行永远没有 action 与菜单', () => {
    const idle = sceneOf({ items: [PROJECT_A], ungrouped: ungroupedOf() });
    expect(idle.rows[0]?.actionVisible).toBe(false);
    expect(idle.rows[0]?.menuOpen).toBe(false);
    const ungrouped = idle.rows.find((row) => row.kind === 'ungrouped');
    expect(ungrouped).toMatchObject({
      value: 'ungrouped',
      kind: 'ungrouped',
      attention: null,
      label: { dir: '未分组', name: '' },
      tooltip: '',
      actionVisible: false,
      menuOpen: false,
    });
    const hovered = workspacePickerReduce(workspacePickerInitialState(0), { type: 'hover', hoverId: 'w-a' });
    expect(sceneOf({ items: [PROJECT_A], state: hovered }).rows[0]?.actionVisible).toBe(true);
  });

  it('未分组行插在默认工作区那一组的末尾，沿用同组标题', () => {
    const items = [PROJECT_A, PROJECT_B, DEFAULT, WORKSHOP];
    const scene = sceneOf({ items, ungrouped: ungroupedOf() });
    expect(scene.rows.map((row) => row.value)).toEqual([
      'w-a',
      'w-b',
      'w-default',
      'ungrouped',
      'w-workshop',
    ]);
    expect(scene.rows.map((row) => row.group)).toEqual([
      '工作区',
      '工作区',
      '其他',
      '其他',
      '工坊',
    ]);
  });

  it('没有默认工作区时未分组行追加在末尾，title 不画组', () => {
    const items = [PROJECT_A, PROJECT_B, WORKSHOP];
    const scene = sceneOf({ items, ungrouped: ungroupedOf() });
    expect(scene.rows.map((row) => row.value)).toEqual(['w-a', 'w-b', 'w-workshop', 'ungrouped']);
    expect(scene.rows[3]?.group).toBeUndefined();
    const untitled = sceneOf({ items: [PROJECT_A, DEFAULT], ungrouped: ungroupedOf() });
    expect(untitled.rows.map((row) => row.group)).toEqual([undefined, undefined, undefined]);
  });

  it('默认工作区行把本地名称放进备注，自定义别名作为备注，目录名仍是主标签', () => {
    const scene = sceneOf({ items: [PROJECT_A, PROJECT_B, DEFAULT, WORKSHOP] });
    expect(scene.rows.find((row) => row.value === 'w-default')?.label).toEqual({
      dir: 'default-workspace',
      name: '默认工作区',
    });
    expect(scene.rows.find((row) => row.value === 'w-b')?.label).toEqual({
      dir: 'dsh-workbench',
      name: 'dsh工作台',
    });
    expect(scene.valueLabels.get('w-default')).toEqual({ dir: 'default-workspace', name: '默认工作区' });
    expect(scene.valueLabels.get('w-a')).toEqual({ dir: 'team-app', name: '' });
  });
});

describe('workspacePickerSceneOf：matches 搜索过滤', () => {
  const items = [PROJECT_A, PROJECT_B, DEFAULT];
  const environments = [env('env', ['/w/main', '/w/packages/extra'])];
  const multi = [
    at('w-demo', '/w/main', '演示', 'env'),
    at('w-other', '/w/other', '别的', 'env-other'),
    DEFAULT,
  ];

  it('覆盖目录名、别名、路径与默认工作区本地名称，大小写不敏感', () => {
    const scene = sceneOf({ items, environments });
    expect(scene.matches('w-b', 'DSH-WORKBENCH')).toBe(true);
    expect(scene.matches('w-b', '工作台')).toBe(true);
    expect(scene.matches('w-a', '团队/team')).toBe(true);
    expect(scene.matches('w-default', '默认工作区')).toBe(true);
    expect(scene.matches('w-a', 'zzz')).toBe(false);
  });

  it('覆盖 environment 的全部文件夹路径与 basename，空查询命中全部工作区', () => {
    const scene = sceneOf({ items: multi, environments });
    expect(scene.matches('w-demo', 'packages/extra')).toBe(true);
    expect(scene.matches('w-demo', 'extra')).toBe(true);
    expect(scene.matches('w-demo', 'w/main')).toBe(true);
    expect(scene.matches('w-other', 'packages/extra')).toBe(false);
    expect(scene.matches('w-demo', '   ')).toBe(true);
  });

  it('未分组行按 label 过滤，只在 present 时命中', () => {
    const present = sceneOf({ items: [PROJECT_A], ungrouped: ungroupedOf({ label: 'Scratch 会话' }) });
    expect(present.matches('ungrouped', 'SCRATCH')).toBe(true);
    expect(present.matches('ungrouped', 'scratch 会话')).toBe(true);
    expect(present.matches('ungrouped', 'team')).toBe(false);
    const absent = sceneOf({ items: [PROJECT_A] });
    expect(absent.matches('ungrouped', 'scratch')).toBe(false);
    expect(absent.matches('missing', '')).toBe(false);
  });
});
