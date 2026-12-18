import { describe, expect, it } from 'vitest';
import type { Translate } from '@dsh-workbench/shared';
import type { MarketRow } from '../market-rows/market-row-types';
import { MarketDetail } from '../market-detail/market-detail';

const t = ((key: string) => key) as Translate;

const ROW: MarketRow = {
  id: 'hello',
  titleKey: 'hello.title',
  state: 'installed',
  canInstall: false,
  canUpdate: false,
  canUninstall: true,
  pkg: '@a/hello',
  spec: '^0.1.2',
  registry: 'https://r.example/team/',
  version: { installed: '0.1.2' },
};

function texts(node: unknown, out: string[] = []): string[] {
  if (node === null || node === undefined || typeof node === 'boolean') return out;
  if (Array.isArray(node)) {
    for (const item of node) texts(item, out);
    return out;
  }
  if (typeof node !== 'object') return out;
  const element = node as { props?: Record<string, unknown> };
  const props = element.props;
  if (props === undefined) return out;
  const children = props['children'];
  for (const child of Array.isArray(children) ? children : [children]) {
    if (typeof child === 'string') out.push(child);
    else texts(child, out);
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

describe('模块 / 插件详情页：dsh 插件详情页那套（面包屑 · 标题 · 包名 · 来源信息）', () => {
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
});
