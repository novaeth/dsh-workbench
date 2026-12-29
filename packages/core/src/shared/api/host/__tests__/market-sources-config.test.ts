import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { readMarketSourcesConfig } from '../market/market-sources-config';

const SOURCE = {
  id: 'team',
  label: '团队',
  kind: 'http' as const,
  url: 'https://index.example.com/market.json',
};

const roots: string[] = [];

function rootOf(): string {
  const root = mkdtempSync(join(tmpdir(), 'wb-sources-config-'));
  roots.push(root);
  return root;
}

afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

function writeSources(root: string, text: string): void {
  mkdirSync(join(root, 'market-index'), { recursive: true });
  writeFileSync(join(root, 'market-index', 'sources.json'), text);
}

describe('market-sources-config：来源配置的读取、解析与 readable 事实', () => {
  it('缺失文件给空 payload、readable true、没有 problems', () => {
    const root = rootOf();
    expect(readMarketSourcesConfig({ root })).toEqual({
      payload: { sources: [], selected: null, transports: {} },
      readable: true,
      problems: [],
      file: join(root, 'market-index', 'sources.json'),
    });
  });

  it('文件存在但 JSON 读不出：空 payload、readable false、没有 problems', () => {
    const root = rootOf();
    writeSources(root, '{');
    const snapshot = readMarketSourcesConfig({ root });
    expect(snapshot.readable).toBe(false);
    expect(snapshot.payload).toEqual({ sources: [], selected: null, transports: {} });
    expect(snapshot.problems).toEqual([]);
    expect(snapshot.file).toBe(join(root, 'market-index', 'sources.json'));
  });

  it('合法 JSON 保留可解析来源，并把坏条目逐条放进 problems', () => {
    const root = rootOf();
    writeSources(root, JSON.stringify({ sources: [SOURCE, { id: 'bad' }], selected: 'team' }));
    const snapshot = readMarketSourcesConfig({ root });
    expect(snapshot.readable).toBe(true);
    expect(snapshot.payload.sources).toEqual([SOURCE]);
    expect(snapshot.payload.selected).toBe('team');
    expect(snapshot.problems).toEqual(['索引源缺 label']);
  });

  it('空 sources 仍是合法读取，readable true', () => {
    const root = rootOf();
    writeSources(root, JSON.stringify({ sources: [] }));
    expect(readMarketSourcesConfig({ root })).toEqual({
      payload: { sources: [], selected: null, transports: {} },
      readable: true,
      problems: [],
      file: join(root, 'market-index', 'sources.json'),
    });
  });

  it('显式 file 优先于 root 推导出的路径', () => {
    const root = rootOf();
    const file = join(root, 'custom.json');
    writeFileSync(file, JSON.stringify({ sources: [SOURCE] }));
    const snapshot = readMarketSourcesConfig({ root, file });
    expect(snapshot.file).toBe(file);
    expect(snapshot.payload.sources).toEqual([SOURCE]);
  });
});
