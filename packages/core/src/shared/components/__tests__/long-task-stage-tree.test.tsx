import { readFileSync } from 'node:fs';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const rt = vi.hoisted(() => ({
  slots: [] as unknown[],
  cursor: 0,
  rerender: null as (() => void) | null,
}));

vi.mock('react', () => {
  const Fragment = Symbol.for('react.fragment');
  const createElement = (
    type: unknown,
    props: Record<string, unknown> | null,
    ...children: unknown[]
  ): unknown => {
    const next: Record<string, unknown> = { ...(props ?? {}) };
    if (children.length === 1) next['children'] = children[0];
    else if (children.length > 1) next['children'] = children;
    return { type, props: next };
  };
  const useState = (initial: unknown): [unknown, (next: unknown) => void] => {
    const index = rt.cursor++;
    if (!(index in rt.slots)) {
      rt.slots[index] = typeof initial === 'function' ? (initial as () => unknown)() : initial;
    }
    const set = (next: unknown): void => {
      rt.slots[index] =
        typeof next === 'function' ? (next as (current: unknown) => unknown)(rt.slots[index]) : next;
      rt.rerender?.();
    };
    return [rt.slots[index], set];
  };
  const useRef = (initial: unknown): { current: unknown } => {
    const index = rt.cursor++;
    if (!(index in rt.slots)) rt.slots[index] = { current: initial };
    return rt.slots[index] as { current: unknown };
  };
  return {
    Fragment,
    createElement,
    useState,
    useRef,
    useMemo: (compute: () => unknown) => compute(),
    useCallback: (callback: unknown) => callback,
    useEffect: () => undefined,
    useLayoutEffect: () => undefined,
    useContext: () => undefined,
    createContext: (value: unknown) => ({ _currentValue: value }),
    Component: class {},
    useSyncExternalStore: (_subscribe: unknown, get: () => unknown) => get(),
  };
});

const clipboard = vi.hoisted(() => vi.fn());

vi.mock('@deepseek-ai/dsh-client-ui-primitives', async (importOriginal) => {
  const actual = await importOriginal<Record<string, unknown>>();
  return { ...actual, writeClipboard: clipboard };
});

import { dictionaries } from '@dsh-workbench/shared';
import type {
  LongTaskSnapshot,
  LongTaskStage,
  LongTaskStageState,
  Translate,
} from '@dsh-workbench/shared';
import { LongTaskStageTree, type LongTaskStageTreeProps } from '../long-task/LongTaskStageTree';

const zh = dictionaries.zh as Record<string, string>;

const t = ((key: string, params?: Record<string, unknown>) => {
  let text = zh[key] ?? key;
  for (const [name, value] of Object.entries(params ?? {})) text = text.replace(`{${name}}`, String(value));
  return text;
}) as unknown as Translate;

const AT = '2026-12-01T10:00:00+08:00';
const END = '2026-12-01T10:05:00+08:00';

interface StageSeed {
  readonly id: string;
  readonly title: string;
  readonly state: LongTaskStageState;
  readonly attempt?: number;
  readonly progress?: { readonly done: number; readonly total: number };
  readonly events?: LongTaskStage['events'];
  readonly artifacts?: LongTaskStage['artifacts'];
  readonly links?: LongTaskStage['links'];
  readonly intervention?: LongTaskStage['intervention'];
  readonly resumable?: boolean;
  readonly answerable?: boolean;
  readonly why?: string;
  readonly children?: readonly LongTaskStage[];
}

function stageOf(seed: StageSeed): LongTaskStage {
  const settled = seed.state === 'done' || seed.state === 'failed' || seed.state === 'stopped';
  const untouched = seed.state === 'pending' || seed.state === 'skipped';
  return {
    id: seed.id,
    title: seed.title,
    state: seed.state,
    attempt: seed.attempt ?? 1,
    progress: seed.progress ?? { done: 0, total: 1 },
    startedAt: untouched ? undefined : AT,
    endedAt: settled ? END : undefined,
    events: seed.events ?? [],
    artifacts: seed.artifacts ?? [],
    links: seed.links ?? [],
    ...(seed.intervention === undefined ? {} : { intervention: seed.intervention }),
    ...(seed.resumable === undefined ? {} : { resumable: seed.resumable }),
    ...(seed.answerable === undefined ? {} : { answerable: seed.answerable }),
    ...(seed.why === undefined ? {} : { why: seed.why }),
    children: seed.children ?? [],
  };
}

function doneChild(key: string, title: string): LongTaskStage {
  return stageOf({ id: `release.${key}`, title, state: 'done', progress: { done: 1, total: 1 } });
}

function baseSnapshot(extra: Partial<LongTaskSnapshot> = {}): LongTaskSnapshot {
  return {
    id: 'run-1',
    key: 'release',
    workspace: '/repo',
    target: '发布 1.5.7',
    headline: '发布 1.5.7',
    status: 'needs-human',
    progress: { done: 4, total: 8 },
    startedAt: AT,
    at: AT,
    seen: false,
    root: {
      events: [
        { at: AT, kind: 'log', text: '这一趟从这里开始' },
        {
          at: AT,
          kind: 'warning',
          text: '磁盘余量偏低',
          links: [{ href: 'https://example.com/disk', text: '查看容量' }],
        },
      ],
      artifacts: [{ text: '变更单', href: 'https://example.com/changelog', meta: '1.5.7' }],
      links: [{ href: 'https://example.com/run', text: '运行记录' }],
    },
    stages: [
      stageOf({
        id: 'release',
        title: '发布 1.5.7',
        state: 'done',
        attempt: 2,
        progress: { done: 4, total: 4 },
        children: [
          doneChild('verify', '校验'),
          doneChild('build', '构建'),
          doneChild('notice', '通知'),
          stageOf({
            id: 'release.publish',
            title: '发布',
            state: 'done',
            artifacts: [{ text: '发布包', href: 'https://example.com/pkg' }],
            links: [{ href: 'https://example.com/pr', text: 'PR' }],
          }),
        ],
      }),
      stageOf({
        id: 'smoke',
        title: '冒烟',
        state: 'running',
        progress: { done: 1, total: 2 },
        events: [{ at: AT, kind: 'log', text: '正在跑冒烟用例' }],
        children: [
          stageOf({ id: 'smoke.api', title: '接口冒烟', state: 'done' }),
          stageOf({ id: 'smoke.ui', title: '界面冒烟', state: 'running' }),
        ],
      }),
      stageOf({
        id: 'login',
        title: '等你登录',
        state: 'waiting',
        resumable: true,
        answerable: true,
        intervention: {
          title: '需要你登录发布台',
          hint: '登录后点「我已处理」',
          actions: [{ kind: 'open-url', url: 'https://example.com/login', label: '打开登录页' }],
          fields: [
            { key: 'token', label: '一次性令牌', required: true },
            { key: 'password', label: '口令', kind: 'secret', required: true },
          ],
          submitLabel: '交回执',
        },
      }),
      stageOf({ id: 'deploy', title: '部署', state: 'failed', why: '部署脚本返回 1' }),
      stageOf({ id: 'cleanup', title: '收尾', state: 'stopped' }),
      stageOf({ id: 'notify', title: '通告', state: 'skipped' }),
    ],
    ...extra,
  };
}

interface ElementNode {
  readonly type: unknown;
  readonly props: Record<string, unknown>;
}

interface Found {
  readonly node: ElementNode;
  readonly ancestors: readonly ElementNode[];
}

function isElement(value: unknown): value is ElementNode {
  return (
    typeof value === 'object' &&
    value !== null &&
    'type' in value &&
    'props' in value &&
    typeof (value as { props: unknown }).props === 'object' &&
    (value as { props: unknown }).props !== null
  );
}

function walk(
  node: unknown,
  visit: (node: ElementNode, ancestors: readonly ElementNode[]) => void,
  ancestors: readonly ElementNode[] = [],
): void {
  if (Array.isArray(node)) {
    for (const item of node) walk(item, visit, ancestors);
    return;
  }
  if (!isElement(node)) return;
  visit(node, ancestors);
  walk(node.props['children'], visit, [...ancestors, node]);
}

function findAll(tree: unknown, match: (node: ElementNode) => boolean): Found[] {
  const out: Found[] = [];
  walk(tree, (node, ancestors) => {
    if (match(node)) out.push({ node, ancestors });
  });
  return out;
}

function textOf(node: unknown): string {
  if (typeof node === 'string') return node;
  if (typeof node === 'number') return String(node);
  if (Array.isArray(node)) return node.map((item) => textOf(item)).join('');
  if (!isElement(node)) return '';
  return textOf(node.props['children']);
}

function ownerStageOf(ancestors: readonly ElementNode[]): string | undefined {
  for (let at = ancestors.length - 1; at >= 0; at -= 1) {
    const id = ancestors[at].props['data-stage-id'];
    if (typeof id === 'string') return id;
  }
  return undefined;
}

interface View {
  readonly refs: Map<string, { readonly scrollIntoView: ReturnType<typeof vi.fn> }>;
  tree: unknown;
}

function mount(props: LongTaskStageTreeProps): View {
  const view: View = { refs: new Map(), tree: null };
  const draw = (): void => {
    rt.cursor = 0;
    view.tree = LongTaskStageTree(props);
  };
  rt.slots = [];
  rt.cursor = 0;
  rt.rerender = draw;
  draw();
  for (const row of findAll(view.tree, (node) => typeof node.props['data-stage-id'] === 'string')) {
    const ref = row.node.props['ref'];
    if (typeof ref !== 'function') continue;
    const id = row.node.props['data-stage-id'] as string;
    const node = { scrollIntoView: vi.fn() };
    (ref as (value: unknown) => void)(node);
    view.refs.set(id, node);
  }
  return view;
}

function stageRows(tree: unknown): Found[] {
  return findAll(tree, (node) => typeof node.props['data-stage-id'] === 'string');
}

function stageRow(tree: unknown, id: string): Found {
  const row = stageRows(tree).find((one) => one.node.props['data-stage-id'] === id);
  if (row === undefined) throw new Error(`没有阶段 ${id}`);
  return row;
}

function stageIds(tree: unknown): string[] {
  return stageRows(tree).map((row) => row.node.props['data-stage-id'] as string);
}

function dotsOf(tree: unknown): Found[] {
  return findAll(tree, (node) => 'data-stage-dot' in node.props);
}

function owned(tree: unknown, stageId: string): Found[] {
  return findAll(tree, () => true).filter((one) => ownerStageOf(one.ancestors) === stageId);
}

function inputsOf(tree: unknown, stageId: string): Found[] {
  return owned(tree, stageId).filter((one) => one.node.type === 'input');
}

function formOf(tree: unknown, stageId: string): Found {
  const form = owned(tree, stageId).find((one) => typeof one.node.props['onSubmit'] === 'function');
  if (form === undefined) throw new Error(`${stageId} 下面没有表单`);
  return form;
}

function submitButtonOf(tree: unknown, stageId: string): Found {
  const foot = owned(tree, stageId).find((one) => one.node.props['data-stage-submit'] === stageId);
  if (foot === undefined) throw new Error(`${stageId} 下面没有提交钮`);
  const button = findAll(foot.node, (node) => node.props['type'] === 'submit')[0];
  if (button === undefined) throw new Error(`${stageId} 的提交钮不是 submit`);
  return button;
}

function gotoButtonOf(tree: unknown): Found {
  const bar = findAll(tree, (node) => typeof node.props['data-stage-goto'] === 'string')[0];
  if (bar === undefined) throw new Error('没有顶部那一行');
  const button = findAll(bar.node, (node) => typeof node.props['onClick'] === 'function')[0];
  if (button === undefined) throw new Error('顶部那一行没有按钮');
  return button;
}

function toggleOf(tree: unknown, stageId: string): Found {
  const toggle = findAll(tree, (node) => node.props['data-stage-toggle'] === stageId)[0];
  if (toggle === undefined) throw new Error(`${stageId} 没有折叠开关`);
  return toggle;
}

function need(found: Found | undefined, label: string): Found {
  if (found === undefined) throw new Error(`没有 ${label}`);
  return found;
}

function click(node: ElementNode): void {
  const onClick = node.props['onClick'];
  if (typeof onClick !== 'function') throw new Error('这一格没有 onClick');
  (onClick as () => void)();
}

function change(node: ElementNode, value: string): void {
  const onChange = node.props['onChange'];
  if (typeof onChange !== 'function') throw new Error('这一格没有 onChange');
  (onChange as (event: unknown) => void)({ currentTarget: { value } });
}

function submit(node: ElementNode): void {
  const onSubmit = node.props['onSubmit'];
  if (typeof onSubmit !== 'function') throw new Error('这一格没有 onSubmit');
  (onSubmit as (event: unknown) => void)({ preventDefault: () => undefined });
}

const TOTAL_STAGES = 12;

beforeEach(() => {
  rt.slots = [];
  rt.cursor = 0;
  rt.rerender = null;
});

describe('阶段树：一个阶段一个点，事件行没有点', () => {
  it('折叠时点只在露出来的阶段上；展开后点等于全部阶段数（含嵌套）', () => {
    const view = mount({ snapshot: baseSnapshot(), t });

    expect(stageIds(view.tree)).toHaveLength(8);
    expect(dotsOf(view.tree)).toHaveLength(8);

    click(toggleOf(view.tree, 'release').node);

    expect(stageIds(view.tree)).toHaveLength(TOTAL_STAGES);
    expect(dotsOf(view.tree)).toHaveLength(TOTAL_STAGES);

    const counts = new Map<string, number>();
    for (const dot of dotsOf(view.tree)) {
      const owner = ownerStageOf(dot.ancestors);
      expect(owner, '点必须长在某个阶段里').toBeDefined();
      counts.set(owner as string, (counts.get(owner as string) ?? 0) + 1);
    }
    for (const id of stageIds(view.tree)) expect(counts.get(id), id).toBe(1);
  });

  it('事件行只有文字、时间和链接，里面一个点都没有', () => {
    const view = mount({ snapshot: baseSnapshot(), t });
    click(toggleOf(view.tree, 'release').node);

    const events = findAll(view.tree, (node) => 'data-stage-event' in node.props);
    expect(events.length).toBeGreaterThanOrEqual(3);
    for (const event of events) {
      expect(findAll(event.node, (node) => 'data-stage-dot' in node.props)).toHaveLength(0);
    }
    expect(textOf(view.tree)).toContain('正在跑冒烟用例');
    expect(textOf(view.tree)).toContain('磁盘余量偏低');
  });

  it('样式里进行中 / 停止 / 跳过都是空心，圆点用 corner-shape: round', () => {
    const css = readFileSync(new URL('../long-task/LongTaskStageTree.module.css', import.meta.url), 'utf8');
    const dotRule = /\.dot \{([^}]*)\}/.exec(css);
    expect(dotRule, '.dot 要有自己的规则').not.toBeNull();
    expect(dotRule?.[1]).toContain('corner-shape: round;');
    expect(dotRule?.[1]).toContain('background: transparent;');
    for (const state of ['running', 'stopped', 'skipped']) {
      const rule = new RegExp(`\\[data-stage-state='${state}'\\] \\.dot \\{([^}]*)\\}`).exec(css);
      expect(rule, state).not.toBeNull();
      expect(rule?.[1], state).toContain('background: transparent;');
    }
    for (const state of ['done', 'failed', 'waiting']) {
      const rule = new RegExp(`\\[data-stage-state='${state}'\\] \\.dot \\{([^}]*)\\}`).exec(css);
      expect(rule, state).not.toBeNull();
      expect(rule?.[1], state).toContain('var(--dsw-alias-state-');
    }
  });
});

describe('阶段树：完成的组收起，活动路径展开', () => {
  it('完成的组超过三个子阶段默认收起，开关带数量；点开露出四个，再点收回去', () => {
    const view = mount({ snapshot: baseSnapshot(), t });

    expect(stageIds(view.tree)).not.toContain('release.verify');
    expect(stageIds(view.tree)).not.toContain('release.publish');

    const collapsed = toggleOf(view.tree, 'release');
    expect(textOf(collapsed.node)).toBe(t('longTask.tree.expand', { count: 4 }));
    expect(collapsed.node.props['aria-expanded']).toBe(false);

    click(collapsed.node);

    for (const id of ['release.verify', 'release.build', 'release.notice', 'release.publish']) {
      expect(stageIds(view.tree)).toContain(id);
    }
    const opened = toggleOf(view.tree, 'release');
    expect(textOf(opened.node)).toBe(t('longTask.tree.collapse'));

    click(opened.node);

    expect(stageIds(view.tree)).not.toContain('release.verify');
  });

  it('活动路径默认展开：进行中的组不收起；完成的组有自己的 x/y 与第 N 次', () => {
    const view = mount({ snapshot: baseSnapshot(), t });

    expect(stageIds(view.tree)).toContain('smoke.api');
    expect(stageIds(view.tree)).toContain('smoke.ui');
    expect(findAll(view.tree, (node) => node.props['data-stage-toggle'] === 'smoke')).toHaveLength(0);

    const release = stageRow(view.tree, 'release');
    expect(textOf(release.node)).toContain('第 2 次');
    expect(textOf(release.node)).toContain('4/4');
    expect(toggleOf(view.tree, 'release').node.props['aria-expanded']).toBe(false);
  });
});

describe('阶段树：卡住的阶段', () => {
  it('等待的表单就在那个阶段里；顶部只有一行「需要你处理 · … [去处理]」，不重复表单', () => {
    const view = mount({ snapshot: baseSnapshot(), t });
    const row = stageRow(view.tree, 'login');
    const cards = findAll(row.node, (node) => node.props['data-stage-need'] === 'login');

    expect(cards).toHaveLength(1);
    expect(findAll(cards[0].node, (node) => typeof node.props['onSubmit'] === 'function')).toHaveLength(1);
    expect(findAll(view.tree, (node) => typeof node.props['onSubmit'] === 'function')).toHaveLength(1);

    const goto = findAll(view.tree, (node) => node.props['data-stage-goto'] === 'login');
    expect(goto).toHaveLength(1);
    expect(textOf(gotoButtonOf(view.tree).node)).toBe('去处理');
    expect(textOf(view.tree)).toContain('需要你处理');
    expect(textOf(view.tree)).toContain('等你登录');
  });

  it('没有等待阶段就没有顶部那一行', () => {
    const snapshot = baseSnapshot();
    const settled = snapshot.stages.map((stage) =>
      stage.state === 'waiting'
        ? {
            ...stage,
            state: 'done' as LongTaskStageState,
            intervention: undefined,
            resumable: false,
            answerable: false,
          }
        : stage,
    );
    const view = mount({ snapshot: { ...snapshot, stages: settled }, t });

    expect(findAll(view.tree, (node) => 'data-stage-goto' in node.props)).toHaveLength(0);
  });

  it('「去处理」滚到等待的那个阶段，block 用 nearest', () => {
    const view = mount({ snapshot: baseSnapshot(), t });
    expect([...view.refs.keys()]).toEqual(['login']);

    click(gotoButtonOf(view.tree).node);

    expect(view.refs.get('login')?.scrollIntoView).toHaveBeenCalledWith({ block: 'nearest' });
  });

  it('失败的原因就写在那一步下面', () => {
    const view = mount({ snapshot: baseSnapshot(), t });
    const row = stageRow(view.tree, 'deploy');
    const why = findAll(row.node, (node) => 'data-stage-why' in node.props);

    expect(why).toHaveLength(1);
    expect(textOf(why[0].node)).toBe('部署脚本返回 1');
    expect(ownerStageOf(why[0].ancestors)).toBe('deploy');
  });

  it('停止标在停住的那一步，跳过的说跳过', () => {
    const view = mount({ snapshot: baseSnapshot(), t });
    const stopped = findAll(view.tree, (node) => 'data-stage-stopped' in node.props);
    const skipped = findAll(view.tree, (node) => 'data-stage-skipped' in node.props);

    expect(stopped).toHaveLength(1);
    expect(textOf(stopped[0].node)).toBe('停在这里');
    expect(ownerStageOf(stopped[0].ancestors)).toBe('cleanup');
    expect(skipped).toHaveLength(1);
    expect(textOf(skipped[0].node)).toBe('跳过');
    expect(ownerStageOf(skipped[0].ancestors)).toBe('notify');
    expect(textOf(stageRow(view.tree, 'notify').node)).toContain('跳过');
  });
});

describe('阶段树：回执与重查按阶段', () => {
  it('必填没填交不出去；填齐后 onAnswer 拿到阶段与字段值', () => {
    const onAnswer = vi.fn();
    const view = mount({ snapshot: baseSnapshot(), t, onAnswer });

    submit(formOf(view.tree, 'login').node);
    expect(onAnswer).not.toHaveBeenCalled();

    const inputs = inputsOf(view.tree, 'login');
    expect(inputs).toHaveLength(2);
    const secret = inputs.find((one) => one.node.props['type'] === 'password');
    expect(secret, 'secret 字段是密码框').toBeDefined();
    expect(submitButtonOf(view.tree, 'login').node.props['disabled']).toBe(true);

    change(need(inputs.find((one) => one.node.props['type'] === 'text'), '令牌输入框').node, 'tok-1');

    expect(submitButtonOf(view.tree, 'login').node.props['disabled']).toBe(true);
    change(
      need(
        inputsOf(view.tree, 'login').find((one) => one.node.props['type'] === 'password'),
        '口令输入框',
      ).node,
      'p@ss',
    );

    expect(submitButtonOf(view.tree, 'login').node.props['disabled']).toBe(false);
    submit(formOf(view.tree, 'login').node);

    expect(onAnswer).toHaveBeenCalledTimes(1);
    expect(onAnswer).toHaveBeenCalledWith('login', { token: 'tok-1', password: 'p@ss' });
  });

  it('recheck 交回阶段 id', () => {
    const onRecheck = vi.fn();
    const view = mount({ snapshot: baseSnapshot(), t, onRecheck });
    const recheck = findAll(view.tree, (node) => node.props['data-stage-recheck'] === 'login');

    expect(recheck).toHaveLength(1);
    const button = findAll(recheck[0].node, (node) => typeof node.props['onClick'] === 'function')[0];
    expect(textOf(button.node)).toBe('我已处理');
    click(button.node);

    expect(onRecheck).toHaveBeenCalledTimes(1);
    expect(onRecheck).toHaveBeenCalledWith('login');
  });
});

describe('阶段树：根上只放整趟的，阶段产出留在阶段里', () => {
  it('根事件与总览都在根部；阶段产出与链接归它自己的阶段', () => {
    const view = mount({ snapshot: baseSnapshot(), t });
    click(toggleOf(view.tree, 'release').node);

    expect(textOf(view.tree)).toContain('总览');
    expect(textOf(view.tree)).toContain('过程');
    expect(textOf(view.tree)).toContain('这一趟从这里开始');

    const rootEvents = findAll(view.tree, (node) => 'data-stage-event' in node.props).filter(
      (one) => ownerStageOf(one.ancestors) === undefined,
    );
    expect(rootEvents.length).toBeGreaterThanOrEqual(2);

    const rootLink = findAll(view.tree, (node) => node.props['href'] === 'https://example.com/run');
    expect(rootLink).toHaveLength(1);
    expect(ownerStageOf(rootLink[0].ancestors)).toBeUndefined();

    const stageLink = findAll(view.tree, (node) => node.props['href'] === 'https://example.com/pr');
    expect(stageLink).toHaveLength(1);
    expect(ownerStageOf(stageLink[0].ancestors)).toBe('release.publish');

    const stageArtifact = findAll(view.tree, (node) => textOf(node) === '发布包').filter(
      (one) => ownerStageOf(one.ancestors) === 'release.publish',
    );
    expect(stageArtifact.length).toBeGreaterThan(0);
  });
});

describe('阶段树：产物与链接的边界', () => {
  it('同一 URL 只出现一次：产物的 href 不再进阶段 links', () => {
    const view = mount({
      snapshot: baseSnapshot({
        stages: [
          stageOf({
            id: 'release',
            title: '发布',
            state: 'done',
            children: [
              stageOf({
                id: 'release.publish',
                title: '发布',
                state: 'done',
                artifacts: [{ text: '发布包', href: 'https://example.com/pkg' }],
                links: [
                  { href: 'https://example.com/pkg', text: '同一地址' },
                  { href: 'https://example.com/pr', text: 'PR' },
                ],
              }),
            ],
          }),
        ],
      }),
      t,
    });

    expect(findAll(view.tree, (node) => node.props['href'] === 'https://example.com/pkg')).toHaveLength(1);
    expect(findAll(view.tree, (node) => textOf(node) === '同一地址')).toHaveLength(0);
    expect(findAll(view.tree, (node) => node.props['href'] === 'https://example.com/pr')).toHaveLength(1);
  });

  it('产物可以复制：名字、sha、取回地址一起进剪贴板', () => {
    clipboard.mockClear();
    const view = mount({ snapshot: baseSnapshot(), t });
    const copy = findAll(view.tree, (node) => textOf(node) === '复制' && typeof node.props['onClick'] === 'function')[0];
    expect(copy).toBeDefined();
    click(copy.node);

    expect(clipboard).toHaveBeenCalledWith('变更单\nhttps://example.com/changelog');
    expect(textOf(view.tree)).toContain('已复制');
  });

  it('超过上限显示还有 N 项', () => {
    const artifacts = Array.from({ length: 7 }, (_, index) => ({ text: `产物 ${String(index + 1)}` }));
    const links = Array.from({ length: 7 }, (_, index) => ({
      href: `https://example.com/${String(index + 1)}`,
      text: `链接 ${String(index + 1)}`,
    }));
    const view = mount({
      snapshot: baseSnapshot({ root: { events: [], artifacts, links } }),
      t,
    });

    expect(textOf(view.tree)).toContain('还有 2 项');
    expect(findAll(view.tree, (node) => textOf(node) === '产物 1').length).toBeGreaterThan(0);
    expect(findAll(view.tree, (node) => textOf(node) === '产物 6')).toHaveLength(0);
  });

  it('总览在阶段树之前', () => {
    const view = mount({ snapshot: baseSnapshot(), t });
    const text = textOf(view.tree);
    expect(text.indexOf('总览')).toBeGreaterThanOrEqual(0);
    expect(text.indexOf('总览')).toBeLessThan(text.indexOf('发布 1.5.7'));
  });

  it('站内相对链接保留，协议相对与危险协议丢弃', () => {
    const view = mount({
      snapshot: baseSnapshot({
        root: {
          events: [],
          artifacts: [],
          links: [
            { href: '/workbench/x', text: '站内' },
            { href: '//evil.test/x', text: '协议相对' },
            { href: 'javascript:alert(1)', text: '脚本' },
          ],
        },
      }),
      t,
    });

    expect(findAll(view.tree, (node) => node.props['href'] === '/workbench/x')).toHaveLength(1);
    expect(findAll(view.tree, (node) => node.props['href'] === '//evil.test/x')).toHaveLength(0);
    expect(findAll(view.tree, (node) => node.props['href'] === 'javascript:alert(1)')).toHaveLength(0);
  });
});