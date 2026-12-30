import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  cardModuleOf,
  dictionariesOf,
  frameProblemOf,
  missingKeysOf,
  renderStatesOf,
  schemaProbeOf,
  shellNotesOf,
  stubRenderOf,
} from '../cards-runners.mjs';

const roots = [];

afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

function tempDirOf() {
  const root = mkdtempSync(join(tmpdir(), 'wb-cards-runners-'));
  roots.push(root);
  return root;
}

const SNAPS = [
  { name: 'idle', resource: { phase: 'idle' }, workspace: null },
  { name: 'ready', resource: { phase: 'ready' }, workspace: '/tmp/repo' },
];

const MESSAGES = { zh: { 'probe.title': '探针' } };

function renderArgsOf(renderCard, overrides = {}) {
  return {
    name: '@demo/probe',
    renderCard,
    props: { t: undefined, world: undefined },
    messages: MESSAGES,
    shellDictionaries: { zh: {} },
    current: { snapshot: SNAPS[0] },
    snapshots: SNAPS,
    languages: ['zh'],
    ...overrides,
  };
}

describe('dictionariesOf', () => {
  it('仓库里能取到工作台字典，没有跳过尾注', async () => {
    const shell = await dictionariesOf();
    expect(shell.footnote).toBeNull();
    expect(shell.dictionaries).toBeDefined();
  });
});

describe('frameProblemOf', () => {
  it('既没有 wb-card 也没有 Card 桩 → 报外框问题', () => {
    const problem = frameProblemOf('@demo/probe', new Set(['plain']), new Set());
    expect(problem).toContain('@demo/probe: 卡片没有套用工作台的卡片外框');
    expect(problem).toContain('wb-card');
  });

  it('契约类 wb-card 或 Card 桩命中其一 → 不报', () => {
    expect(frameProblemOf('@demo/probe', new Set(['wb-card']), new Set())).toBeNull();
    expect(frameProblemOf('@demo/probe', new Set(), new Set(['Card']))).toBeNull();
  });
});

describe('missingKeysOf', () => {
  it('没有缺项 → 空数组', () => {
    expect(missingKeysOf('@demo/probe', [])).toEqual([]);
  });

  it('同一语言同一键跨快照归并成一条，快照去重保序', () => {
    const problems = missingKeysOf('@demo/probe', [
      { language: 'zh', key: 'probe.a', snapshot: 'idle' },
      { language: 'zh', key: 'probe.a', snapshot: 'ready' },
      { language: 'zh', key: 'probe.a', snapshot: 'idle' },
      { language: 'en', key: 'probe.b', snapshot: 'idle' },
    ]);
    expect(problems).toHaveLength(2);
    expect(problems[0]).toBe(
      "@demo/probe: t('probe.a') 在 zh 里缺少对应项（读取它的快照：idle、ready）—— " +
        '界面上会显示原始键名。命中判定 = 模块 messages ∪ 工作台 dictionaries',
    );
    expect(problems[1]).toContain("t('probe.b') 在 en 里缺少对应项（读取它的快照：idle）");
  });
});

describe('renderStatesOf', () => {
  it('逐态逐语言渲染：计数、类名、文本与 props 推演都收回结果里', () => {
    const seen = [];
    const args = renderArgsOf((p) => {
      seen.push(p.world.current.workspace);
      return { type: 'div', props: { className: 'wb-card' }, children: [p.t('probe.title'), 'body'] };
    });
    const result = renderStatesOf(args);
    expect(result.problems).toEqual([]);
    expect(result.missing).toEqual([]);
    expect(result.counts.get('idle')).toEqual([3]);
    expect(result.counts.get('ready')).toEqual([3]);
    expect(result.classNames.has('wb-card')).toBe(true);
    expect(result.textsBySnapshot.get('idle')).toEqual(['wb-card', '探针', 'body']);
    expect(seen).toEqual([null, '/tmp/repo']);
    expect(args.current.snapshot).toBe(SNAPS[1]);
    expect(args.props.world).toEqual({ current: { sessionId: null, workspace: '/tmp/repo' } });
  });

  it('翻译缺键记进 missing，不判渲染失败', () => {
    const result = renderStatesOf(
      renderArgsOf((p) => ({
        type: 'div',
        props: { className: 'wb-card' },
        children: [p.t('probe.gone'), 'x'],
      })),
    );
    expect(result.problems).toEqual([]);
    expect(result.missing).toEqual([
      { language: 'zh', key: 'probe.gone', snapshot: 'idle' },
      { language: 'zh', key: 'probe.gone', snapshot: 'ready' },
    ]);
  });

  it('文字里出现 undefined → 报命中文本', () => {
    const result = renderStatesOf(
      renderArgsOf(() => ({
        type: 'div',
        props: { className: 'wb-card' },
        children: ['undefined', 'ok'],
      })),
    );
    expect(result.problems).toHaveLength(2);
    expect(result.problems[0]).toContain('@demo/probe: idle（zh） 界面上出现了 undefined');
    expect(result.problems[0]).toContain('命中的文本：undefined');
  });

  it('抛异常与返回空各成一条问题，后续状态照跑', () => {
    const thrown = renderStatesOf(
      renderArgsOf(() => {
        throw new Error('boom');
      }),
    );
    expect(thrown.problems).toEqual([
      '@demo/probe: idle（zh） 卡片抛出异常 —— boom',
      '@demo/probe: ready（zh） 卡片抛出异常 —— boom',
    ]);
    const blank = renderStatesOf(renderArgsOf(() => null));
    expect(blank.problems).toEqual([
      '@demo/probe: idle（zh） 卡片返回空 —— 该状态下卡片未渲染（界面上显示为空白）',
      '@demo/probe: ready（zh） 卡片返回空 —— 该状态下卡片未渲染（界面上显示为空白）',
    ]);
  });

  it('只渲染出一个节点 → 报主体未渲染', () => {
    const result = renderStatesOf(renderArgsOf(() => 'only'));
    expect(result.problems[0]).toBe(
      '@demo/probe: idle（zh） 卡片只渲染出 1 个节点 —— 该状态下卡片主体未渲染（或仅剩一层占位结构）',
    );
  });
});

describe('stubRenderOf', () => {
  const props = { t: (key) => key, world: {} };

  it('全桩渲染通过 → 行 + 跳过尾注 + degraded 1', () => {
    const ok = stubRenderOf({
      name: '@demo/probe',
      renderCard: () => ({ type: 'div', props: { className: 'wb-card' }, children: ['ok'] }),
      props,
      why: '未安装工作台',
    });
    expect(ok).toEqual({
      problems: [],
      row: '@demo/probe: 空数据下渲染出 2 个节点（最深 0 层）',
      footnote: '@demo/probe: 未安装工作台 —— 逐态渲染跳过，仅执行单次全桩渲染',
      degraded: 1,
    });
  });

  it('没有外框 → 报外框问题，不出行也不记 degraded', () => {
    const framed = stubRenderOf({
      name: '@demo/probe',
      renderCard: () => ({ type: 'div', props: { className: 'plain' }, children: ['ok'] }),
      props,
      why: '未安装工作台',
    });
    expect(framed.problems[0]).toContain('卡片没有套用工作台的卡片外框');
    expect(framed.row).toBeNull();
    expect(framed.footnote).toBeNull();
    expect(framed.degraded).toBe(0);
  });

  it('抛出异常 / 返回空 → 各自成一条问题', () => {
    const thrown = stubRenderOf({
      name: '@demo/probe',
      renderCard: () => {
        throw new Error('boom');
      },
      props,
      why: '未安装工作台',
    });
    expect(thrown.problems).toEqual(['@demo/probe: 空数据下卡片抛出异常 —— boom']);
    const blank = stubRenderOf({ name: '@demo/probe', renderCard: () => null, props, why: '未安装工作台' });
    expect(blank.problems).toEqual(['@demo/probe: 空数据下卡片返回空（界面上显示为空白）']);
  });
});

describe('cardModuleOf', () => {
  it('没有 client.js → 一条问题，不渲染', () => {
    const dir = tempDirOf();
    const result = cardModuleOf({ dir, manifest: { name: '@demo/probe' } }, {});
    expect(result).toEqual({
      problems: ['@demo/probe: 没有 client.js —— 请先运行 build'],
      rows: [],
      footnotes: [],
      degraded: 0,
    });
  });
});

describe('schemaProbeOf', () => {
  it('取不到字典 → 跳过并留尾注', () => {
    expect(schemaProbeOf([], undefined)).toEqual({
      ran: false,
      problems: [],
      rows: [],
      footnotes: ['schema 卡探针跳过：取不出 @dsh-workbench/shared 的字典'],
    });
  });
});

describe('shellNotesOf', () => {
  it('没有字典或没有模块 → 不出工作台版本说明', () => {
    expect(shellNotesOf([], undefined)).toEqual([]);
    expect(shellNotesOf([], { zh: {} })).toEqual([]);
  });
});
