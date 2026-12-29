import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { Translate } from '@dsh-workbench/shared';
import { Tag } from '@deepseek-ai/dsh-client-ui-primitives';
import type { MarketRow } from '../market-rows/market-row-types';
import type { TerminalState } from '../market-rows/market-display';
import { MarketDetail } from '../market-detail/market-detail';
import { FactRow, FactRows } from '../../market/fact-rows';
import { rowOf } from './row-fixture';

const t = ((key: string) => key) as Translate;

const ROW: MarketRow = rowOf({
  id: 'hello',
  titleKey: 'hello.title',
  canUninstall: true,
  pkg: '@a/hello',
  spec: '^0.1.2',
  registry: 'https://r.example/team/',
  version: { installed: '0.1.2' },
});

function texts(node: unknown, out: string[] = []): string[] {
  if (node === null || node === undefined || typeof node === 'boolean') return out;
  if (Array.isArray(node)) {
    for (const item of node) texts(item, out);
    return out;
  }
  if (typeof node !== 'object') return out;
  const element = node as { readonly type?: unknown; readonly props?: Record<string, unknown> };
  const props = element.props;
  if (props === undefined) return out;
  const children = props['children'];
  for (const child of Array.isArray(children) ? children : [children]) {
    if (typeof child === 'string') out.push(child);
    else texts(child, out);
  }
  if (element.type === FactRows || element.type === FactRow) {
    const render = element.type as (props: Record<string, unknown>) => unknown;
    texts(render(props), out);
  }
  return out;
}

function stateTextsOf(node: unknown, out: string[] = []): string[] {
  if (node === null || node === undefined || typeof node !== 'object') return out;
  if (Array.isArray(node)) {
    for (const item of node) stateTextsOf(item, out);
    return out;
  }
  const props = (node as { props?: Record<string, unknown> }).props;
  if (props === undefined) return out;
  if (typeof props['stateText'] === 'string') out.push(props['stateText']);
  for (const value of Object.values(props)) {
    if (typeof value === 'object' && value !== null) stateTextsOf(value, out);
  }
  return out;
}

function notesOf(node: unknown, out: string[] = []): string[] {
  if (node === null || node === undefined || typeof node !== 'object') return out;
  if (Array.isArray(node)) {
    for (const item of node) notesOf(item, out);
    return out;
  }
  const props = (node as { props?: Record<string, unknown> }).props;
  if (props === undefined) return out;
  if (typeof props['note'] === 'string') out.push(props['note']);
  for (const value of Object.values(props)) {
    if (typeof value === 'object' && value !== null) notesOf(value, out);
  }
  return out;
}

function tagsOf(node: unknown, out: { readonly text: string; readonly tone: unknown }[] = []): typeof out {
  if (node === null || node === undefined || typeof node !== 'object') return out;
  if (Array.isArray(node)) {
    for (const item of node) tagsOf(item, out);
    return out;
  }
  const element = node as { type?: unknown; props?: Record<string, unknown> };
  if (element.type === Tag) {
    const children = element.props?.['children'];
    out.push({ text: typeof children === 'string' ? children : '', tone: element.props?.['tone'] });
  }
  for (const value of Object.values(element.props ?? {})) tagsOf(value, out);
  return out;
}

function detailOf(row: MarketRow, terminal?: TerminalState, translate: Translate = t): unknown {
  return MarketDetail({
    t: translate,
    row,
    pending: null,
    failure: null,
    notice: null,
    onBack: () => undefined,
    onRequest: () => undefined,
    onRecheck: () => undefined,
    rechecking: false,
    ...(terminal === undefined ? {} : { terminal }),
  });
}

function toneOfTag(tree: unknown, text: string): unknown {
  return tagsOf(tree).find((tag) => tag.text === text)?.tone;
}

describe('模块 / 插件详情页：dsh 插件详情页那套（面包屑 · 标题 · 包名 · 来源信息）', () => {
  it('★ 状态标签的颜色跟行上的 level 走，不按 state 重新算', () => {
    const needsUpdate = detailOf({
      ...ROW,
      state: 'needs-update',
      stateKey: 'panels.market.needsUpdate',
      level: 'attention',
    });
    expect(toneOfTag(needsUpdate, 'panels.market.needsUpdate')).toBe('warning');

    const absent = detailOf({ ...ROW, state: 'missing', version: undefined });
    expect(toneOfTag(absent, 'panels.market.missing')).toBe('neutral');

    const removed = detailOf({ ...ROW, state: 'missing', version: { installed: '0.1.2' } });
    expect(toneOfTag(removed, 'panels.market.missing')).toBe('danger');
  });

  it('★ 终态标签：只有操作失败是红，其余是黄；状态未知不再重复', () => {
    expect(toneOfTag(detailOf(ROW, 'failed'), 'panels.market.terminalFailed')).toBe('danger');
    expect(toneOfTag(detailOf(ROW, 'probe-timeout'), 'panels.market.terminalTimeout')).toBe('warning');
    const stateT = ((key: string) =>
      key === 'panels.market.unchecked' ||
      key === 'panels.market.terminalUnconfirmed' ||
      key === 'panels.market.terminalUnknown'
        ? '状态未知'
        : key) as Translate;
    const unconfirmed = tagsOf(detailOf({ ...ROW, state: 'unknown' }, 'unconfirmed', stateT));
    expect(unconfirmed.filter((tag) => tag.text === '状态未知')).toHaveLength(1);
    expect(unconfirmed.find((tag) => tag.text === '状态未知')?.tone).toBe('neutral');

    const unknown = tagsOf(detailOf({ ...ROW, state: 'unknown' }, 'unknown', stateT));
    expect(unknown.filter((tag) => tag.text === '状态未知')).toHaveLength(1);

    const restart = detailOf({ ...ROW, state: 'inactive' }, 'restart-required');
    expect(toneOfTag(restart, 'panels.market.notActive')).toBe('warning');
    expect(toneOfTag(restart, 'panels.market.terminalRestart')).toBe('warning');
  });

  it('★ 标题、包名、状态、来源与版本都摆得出来', () => {
    const tree = MarketDetail({
      t,
      row: ROW,
      pending: null,
      failure: null,
      notice: null,
      onBack: () => undefined,
      onRequest: () => undefined,
      onRecheck: () => undefined,
      rechecking: false,
    });
    const shown = texts(tree);

    expect(shown).toContain('hello.title');
    expect(shown).toContain('@a/hello');
    expect(shown).not.toContain('panels.market.installed');
    expect(shown).toContain('panels.market.detailSourceTitle');
    expect(shown).toContain('panels.market.detailSource');
    expect(shown).toContain('https://r.example/team/');
    expect(shown).toContain('panels.market.detailSpec');
    expect(shown).toContain('panels.market.detailUnit');
    expect(shown).toContain('hello');
    expect(shown).toContain('panels.market.detailVersion');
    expect(shown).toContain('0.1.2');
  });

  it('★ 依赖过期但没有可执行命令：依赖行写「无法更新」，并给「复制给 agent」', () => {
    const tree = MarketDetail({
      t,
      row: ROW,
      pending: null,
      failure: null,
      notice: null,
      onBack: () => undefined,
      onRequest: () => undefined,
      onRecheck: () => undefined,
      rechecking: false,
      dependencies: [
        { kind: 'extension', name: 'fixture', status: 'outdated', installed: '1.0.0', latest: '1.1.0' },
      ],
    });

    expect(stateTextsOf(tree)).toContain('panels.market.depCannotUpdate');
    expect(notesOf(tree).some((note) => note.includes('panels.market.depCannotUpdate'))).toBe(false);
  });

  it('依赖过期且有可执行命令：不写「无法更新」', () => {
    const tree = MarketDetail({
      t,
      row: ROW,
      pending: null,
      failure: null,
      notice: null,
      onBack: () => undefined,
      onRequest: () => undefined,
      onRecheck: () => undefined,
      rechecking: false,
      dependencies: [
        {
          kind: 'extension',
          name: 'fixture',
          status: 'outdated',
          installed: '1.0.0',
          latest: '1.1.0',
          command: 'opencli plugin update fixture',
        },
      ],
    });

    expect(stateTextsOf(tree)).not.toContain('panels.market.depCannotUpdate');
  });

  it('★ 能力里还没有这个 unit：依赖区说「暂时读不到」，不写「没有其他依赖」', () => {
    const tree = MarketDetail({
      t,
      row: ROW,
      pending: null,
      failure: null,
      notice: null,
      onBack: () => undefined,
      onRequest: () => undefined,
      onRecheck: () => undefined,
      rechecking: false,
      dependencies: [],
      depsUnknown: true,
    });
    const shown = texts(tree);

    expect(shown).toContain('panels.market.detailDepsUnknown');
    expect(shown).not.toContain('panels.market.detailDepsEmpty');
  });

  it('能力有结论、确实没有依赖：才说「没有其他依赖」', () => {
    const tree = MarketDetail({
      t,
      row: ROW,
      pending: null,
      failure: null,
      notice: null,
      onBack: () => undefined,
      onRequest: () => undefined,
      onRecheck: () => undefined,
      rechecking: false,
      dependencies: [],
      depsUnknown: false,
    });
    const shown = texts(tree);

    expect(shown).toContain('panels.market.detailDepsEmpty');
    expect(shown).not.toContain('panels.market.detailDepsUnknown');
  });

  it('★ 本地那份拿不到目录时，安装源退回「本机目录」', () => {
    const tree = MarketDetail({
      t,
      row: { ...ROW, pkg: '/Users/me/my-plugin', spec: undefined, registry: undefined, local: true },
      pending: null,
      failure: null,
      notice: null,
      onBack: () => undefined,
      onRequest: () => undefined,
      onRecheck: () => undefined,
      rechecking: false,
    });
    const shown = texts(tree);

    expect(shown).toContain('panels.market.localMark');
    expect(shown).toContain('/Users/me/my-plugin');
    expect(shown).toContain('panels.market.detailLocalDirectory');
  });

  it('★ registry 覆盖走 MarketDetail 单独入参，不修改行对象', () => {
    const row = rowOf({
      id: 'hello',
      titleKey: 'hello.title',
      pkg: '@a/hello',
      spec: '^0.1.2',
      registry: 'https://r.example/old/',
      registryManaged: true,
    });
    const tree = MarketDetail({
      t,
      row,
      pending: null,
      failure: null,
      notice: null,
      onBack: () => undefined,
      onRequest: () => undefined,
      onRecheck: () => undefined,
      rechecking: false,
      registryOverride: 'https://r.example/new/',
    });
    const shown = texts(tree);

    expect(shown).toContain('https://r.example/new/');
    expect(shown).not.toContain('https://r.example/old/');
    expect(row.registry).toBe('https://r.example/old/');
  });

  it('★ 详情页不再克隆行改 registry，覆盖经单独入参传给 MarketDetail', () => {
    const page = readFileSync(new URL('../market-detail/market-detail-page.tsx', import.meta.url), 'utf8');

    expect(page).not.toContain('{ ...row, registry');
    expect(page).toContain('registryOverride={savedRegistry}');
    expect(page).toContain("actionSpecOf(action).confirm.kind === 'page'");
    expect(page).not.toContain("action === '");
  });
});
