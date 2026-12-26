import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { MarketIndexError, resolveIndexPlan } from '../market-index.mjs';

const exec = () => ({ status: 1, stdout: '', stderr: '' });
const roots = [];

function sourcesFile(content) {
  const home = mkdtempSync(join(tmpdir(), 'wb-market-sources-'));
  roots.push(home);
  mkdirSync(join(home, 'workbench', 'market-index'), { recursive: true });
  writeFileSync(join(home, 'workbench', 'market-index', 'sources.json'), JSON.stringify(content));
  return home;
}

const source = (id, policy) => ({
  id,
  label: id,
  kind: 'git',
  url: `https://git.example.com/${id}/market.git`,
  ...(policy === undefined ? {} : { policy }),
});

afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

describe('resolveIndexPlan 从 sources.json 选发布目的地', () => {
  it('显式 id 命中只读 git 源也照用，policy 取源上写的那份', () => {
    const home = sourcesFile({
      sources: [source('read', 'catalog-only'), source('team', 'artifacts-in-repo')],
      selected: 'team',
    });

    const plan = resolveIndexPlan({ args: ['--index-source', 'read'], home, exec });

    expect(plan?.sourceId).toBe('read');
    expect(plan?.policy).toBe('catalog-only');
  });

  it('唯一可发布源直接用，不看当前选中项；选中项失效时也不回退到别的源', () => {
    const home = sourcesFile({
      sources: [source('read', 'catalog-only'), source('team', 'artifacts-in-repo')],
      selected: 'gone',
    });

    expect(resolveIndexPlan({ args: [], home, exec })?.sourceId).toBe('team');
  });

  it('多个可发布源取选中项；选中项失效就报清楚', () => {
    const home = sourcesFile({
      sources: [source('team', 'artifacts-in-repo'), source('pub', 'artifacts-in-repo')],
      selected: 'gone',
    });

    expect(() => resolveIndexPlan({ args: [], home, exec })).toThrow(/多个可发布/);
  });

  it('显式 id 是 http 或不存在的源分别报清楚', () => {
    const home = sourcesFile({
      sources: [
        { id: 'web', label: 'web', kind: 'http', url: 'https://example.com/market.json' },
        source('team', 'artifacts-in-repo'),
      ],
      selected: 'team',
    });

    expect(() => resolveIndexPlan({ args: ['--index-source', 'web'], home, exec })).toThrow(/http 地址/);
    expect(() => resolveIndexPlan({ args: ['--index-source', 'nope'], home, exec })).toThrow(/没有这个模块来源/);
  });

  it('不合格条目被过滤掉，剩下的照常选', () => {
    const home = sourcesFile({
      sources: [{ id: 'bad' }, source('team', 'artifacts-in-repo')],
      selected: 'bad',
    });

    expect(() => resolveIndexPlan({ args: ['--index-source', 'bad'], home, exec })).toThrow(/没有这个模块来源：bad/);
    expect(() => resolveIndexPlan({ args: ['--index-source', 'nope'], home, exec })).toThrow(MarketIndexError);
    expect(resolveIndexPlan({ args: [], home, exec })?.sourceId).toBe('team');
  });
});
