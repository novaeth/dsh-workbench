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
import { activeStageOf } from '../long-task/long-task-stage-tree-view';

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
  tree: unknown;
}

function mount(props: LongTaskStageTreeProps): View {
  const view: View = { tree: null };
  const draw = (): void => {
    rt.cursor = 0;
    view.tree = LongTaskStageTree(props);
  };
  rt.slots = [];
  rt.cursor = 0;
  rt.rerender = draw;
  draw();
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
    expect(events.length).toBeGreaterThanOrEqual(1);
    for (const event of events) {
      expect(findAll(event.node, (node) => 'data-stage-dot' in node.props)).toHaveLength(0);
    }
    expect(textOf(view.tree)).toContain('正在跑冒烟用例');
  });

  it('★ 点跟标题居中对齐：上边距按「阶段上内距 + (行高 − 点径)/2」算，不写死像素', () => {
    const css = readFileSync(
      new URL('../long-task/LongTaskStageTree.module.css', import.meta.url),
      'utf8',
    );
    const dotRule = /\.dot \{([^}]*)\}/.exec(css);
    expect(dotRule?.[1]).toContain(
      'top: calc(var(--wb-len-6) + (var(--wb-line-18) - var(--wb-len-8)) / 2);',
    );
  });

  it('样式里进行中 / 停止 / 跳过都是空心，圆点用 corner-shape: round', () => {
    const css = readFileSync(new URL('../long-task/LongTaskStageTree.module.css', import.meta.url), 'utf8');
    const dotRule = /\.dot \{([^}]*)\}/.exec(css);
    expect(dotRule, '.dot 要有自己的规则').not.toBeNull();
    expect(dotRule?.[1]).toContain('corner-shape: round;');
    expect(dotRule?.[1]).toContain('background: transparent;');
    for (const state of ['running', 'stopped', 'skipped']) {
      const rule = new RegExp(
        `\\[data-stage-state='${state}'\\] > \\.stageHead > \\.dot \\{([^}]*)\\}`,
      ).exec(css);
      expect(rule, state).not.toBeNull();
      expect(rule?.[1], state).toContain('background: transparent;');
    }
    for (const state of ['done', 'failed', 'waiting']) {
      const rule = new RegExp(
        `\\[data-stage-state='${state}'\\] > \\.stageHead > \\.dot \\{([^}]*)\\}`,
      ).exec(css);
      expect(rule, state).not.toBeNull();
      expect(rule?.[1], state).toContain('var(--dsw-alias-state-');
    }
  });

  it('★★ 状态色只染自己那颗点：子阶段的点不许被父阶段的状态带跑（后代选择器会串色）', () => {
    const css = readFileSync(new URL('../long-task/LongTaskStageTree.module.css', import.meta.url), 'utf8');

    expect(css).not.toMatch(/\[data-stage-state='[a-z]+'\] \.dot/);
    expect(css).toMatch(/\[data-stage-state='running'\] > \.stageHead > \.dot/);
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
  it('等待的表单就在那个阶段里，全树只有这一份表单', () => {
    const view = mount({ snapshot: baseSnapshot(), t });
    const row = stageRow(view.tree, 'login');
    const cards = findAll(row.node, (node) => node.props['data-stage-need'] === 'login');

    expect(cards).toHaveLength(1);
    expect(findAll(cards[0].node, (node) => typeof node.props['onSubmit'] === 'function')).toHaveLength(1);
    expect(findAll(view.tree, (node) => typeof node.props['onSubmit'] === 'function')).toHaveLength(1);
    expect(textOf(view.tree)).toContain('等你登录');
  });

  it('★ 干预里的「打开登录页」和右边同一种按钮：outline + sm，点了才开', () => {
    const onOpenUrl = vi.fn();
    const view = mount({ snapshot: baseSnapshot(), t, onOpenUrl });
    const open = findAll(
      view.tree,
      (node) => textOf(node) === '打开登录页' && typeof node.props['onClick'] === 'function',
    )[0];

    expect(open?.node.props['variant']).toBe('outline');
    expect(open?.node.props['size']).toBe('sm');
    expect(
      findAll(view.tree, (node) => node.props['href'] === 'https://example.com/login'),
    ).toHaveLength(0);

    click(need(open, '打开登录页').node);
    expect(onOpenUrl).toHaveBeenCalledWith('https://example.com/login');
  });

  it('★★ 顶部不再单起一行催你：没有「需要你处理 · … [去处理]」，打开靠自动滚到那一步', () => {
    const view = mount({ snapshot: baseSnapshot(), t });
    expect(findAll(view.tree, (node) => 'data-stage-goto' in node.props)).toHaveLength(0);
    expect(textOf(view.tree)).not.toContain('需要你处理');

    const source = readFileSync(
      new URL('../long-task/LongTaskStageTree.tsx', import.meta.url),
      'utf8',
    );
    expect(source).toContain('activeStageOf(snapshot.stages)');
    expect(source).not.toContain('data-stage-goto');
  });

  it('★★ 滚到顶部而不是中间：让开吸顶头，再空出约两个阶段的高度，block: start', () => {
    const source = readFileSync(
      new URL('../long-task/LongTaskStageTree.tsx', import.meta.url),
      'utf8',
    );
    expect(source).toContain("closest('[data-long-task-detail]')");
    expect(source).toContain("querySelector<HTMLElement>('[data-long-task-head]')");
    expect(source).toContain('.scrollMarginTop =');
    expect(source).toContain("block: 'start'");
    expect(source).toContain('const GAP_ROWS = 2;');
    expect(source).toContain("querySelector<HTMLElement>('[data-stage-head]')");
    expect(source).toContain('GAP_ROWS *');
    expect(source).not.toContain("block: 'center'");
  });

  it('★★ 自动滚的是正在跑的那一步：最深的一个在跑的；没有在跑的退到等你的；都没有就不动', () => {
    expect(activeStageOf(baseSnapshot().stages)?.id).toBe('smoke.ui');

    const waiting = baseSnapshot({
      stages: [
        stageOf({ id: 'login', title: '等你登录', state: 'waiting', intervention: { title: '确认' } }),
      ],
    });
    expect(activeStageOf(waiting.stages)?.id).toBe('login');

    const settled = baseSnapshot({
      stages: [stageOf({ id: 'release', title: '发布', state: 'done' })],
    });
    expect(activeStageOf(settled.stages)).toBeNull();
    expect(activeStageOf([])).toBeNull();
  });

  it('★ 产出与链接不再自己画线：附件块和阶段标题左对齐，只有段间距', () => {
    const css = readFileSync(
      new URL('../long-task/LongTaskStageTree.module.css', import.meta.url),
      'utf8',
    );
    const rule = /\.stageExtras \{([^}]*)\}/.exec(css);
    expect(rule, '.stageExtras 要有自己的规则').not.toBeNull();
    expect(rule?.[1]).not.toContain('border');
    expect(rule?.[1]).not.toContain('padding-left');
    expect(rule?.[1]).not.toContain('margin-left');
    expect(rule?.[1]).toContain('margin-top');
  });

  it('★ 事件文字再长也不把时间挤到下一行：正文吃剩余宽度（flex: 1 1 0），时间 flex: none', () => {
    const css = readFileSync(
      new URL('../long-task/LongTaskStageTree.module.css', import.meta.url),
      'utf8',
    );
    expect(css).toMatch(/\.eventText \{[^}]*flex: 1 1 0/);
    expect(css).toMatch(/\.eventAt \{[^}]*flex: none/);
    expect(css).toMatch(/\.eventText \{[^}]*overflow-wrap: anywhere/);
  });

  it('★★ 失败原因不跟事件重复：一模一样的 warning 事件不画，带「第 N 次失败」前缀的留下', () => {
    const view = mount({
      snapshot: baseSnapshot({
        stages: [
          stageOf({
            id: 'deploy',
            title: '部署',
            state: 'failed',
            why: '部署脚本返回 1',
            events: [
              { at: AT, kind: 'warning', text: '部署脚本返回 1' },
              { at: AT, kind: 'warning', text: '第 2 次失败：部署脚本返回 1' },
            ],
          }),
        ],
      }),
      t,
    });
    const text = textOf(view.tree);

    expect(text.match(/部署脚本返回 1/g)).toHaveLength(2);
    expect(text).toContain('第 2 次失败：部署脚本返回 1');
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

describe('阶段树：产出与链接只归阶段', () => {
  it('事件行没有归属时不存在：每一行事件都挂在某个阶段下', () => {
    const view = mount({ snapshot: baseSnapshot(), t });
    click(toggleOf(view.tree, 'release').node);

    for (const event of findAll(view.tree, (node) => 'data-stage-event' in node.props)) {
      expect(ownerStageOf(event.ancestors)).toBeDefined();
    }
  });

  it('阶段产出与链接归它自己的阶段', () => {
    const view = mount({ snapshot: baseSnapshot(), t });
    click(toggleOf(view.tree, 'release').node);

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
    click(toggleOf(view.tree, 'release').node);
    const copy = findAll(view.tree, (node) => textOf(node) === '复制' && typeof node.props['onClick'] === 'function')[0];
    expect(copy).toBeDefined();
    click(copy.node);

    expect(clipboard).toHaveBeenCalledWith('发布包\nhttps://example.com/pkg');
    expect(textOf(view.tree)).toContain('已复制');
  });

  it('★★ 裸干预（只有标题）补一句兜底：告诉人去会话里问或等它继续，卡片不至于点了没反应', () => {
    const view = mount({
      snapshot: baseSnapshot({
        stages: [
          stageOf({ id: 'gray', title: '灰度发布', state: 'waiting', intervention: { title: '确认是否继续' } }),
        ],
      }),
      t,
    });

    expect(findAll(view.tree, (node) => 'data-stage-need-bare' in node.props)).toHaveLength(1);
    expect(textOf(view.tree)).toContain('任务无法继续，请终止');
  });

  it('★★ 超过上限先折成「还有 N 项」；点它把剩下的全列出来', () => {
    const artifacts = Array.from({ length: 7 }, (_, index) => ({ text: `产物 ${String(index + 1)}` }));
    const view = mount({
      snapshot: baseSnapshot({
        stages: [stageOf({ id: 'release', title: '发布', state: 'running', artifacts })],
      }),
      t,
    });

    expect(textOf(view.tree)).toContain('还有 2 项');
    expect(findAll(view.tree, (node) => textOf(node) === '产物 1').length).toBeGreaterThan(0);
    expect(findAll(view.tree, (node) => textOf(node) === '产物 6')).toHaveLength(0);

    const more = findAll(
      view.tree,
      (node) => textOf(node) === '还有 2 项' && typeof node.props['onClick'] === 'function',
    )[0];
    click(need(more, '还有 2 项').node);

    expect(textOf(view.tree)).toContain('产物 7');
    expect(textOf(view.tree)).not.toContain('还有 2 项');
  });

  it('站内相对链接保留，协议相对与危险协议丢弃', () => {
    const view = mount({
      snapshot: baseSnapshot({
        stages: [
          stageOf({
            id: 'release',
            title: '发布',
            state: 'done',
            links: [
              { href: '/workbench/x', text: '站内' },
              { href: '//evil.test/x', text: '协议相对' },
              { href: 'javascript:alert(1)', text: '脚本' },
            ],
          }),
        ],
      }),
      t,
    });

    expect(findAll(view.tree, (node) => node.props['href'] === '/workbench/x')).toHaveLength(1);
    expect(findAll(view.tree, (node) => node.props['href'] === '//evil.test/x')).toHaveLength(0);
    expect(findAll(view.tree, (node) => node.props['href'] === 'javascript:alert(1)')).toHaveLength(0);
  });
});