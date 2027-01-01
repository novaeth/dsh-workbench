import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { marketEntryFileOf, marketEntryMetaOf } from '@dsh-workbench/shared/host-internal/supply';
import { refreshMarketEntry } from '../market-index.mjs';

const SHA = '1'.repeat(40);
const NEXT = '2'.repeat(40);
const roots = [];

function repoOf(entries) {
  const dir = mkdtempSync(join(tmpdir(), 'wb-index-refresh-'));
  roots.push(dir);
  mkdirSync(join(dir, '.git'), { recursive: true });
  for (const entry of entries) {
    const file = marketEntryFileOf(entry);
    const target = join(dir, ...file.path.split('/'));
    mkdirSync(dirname(target), { recursive: true });
    writeFileSync(target, file.text);
  }
  return dir;
}

function execOf() {
  const state = { head: SHA, pushes: [] };
  const exec = (cmd, argv) => {
    const args = argv.slice(2);
    if (args[0] === 'remote' && args[1] === 'get-url') {
      return { status: 0, stdout: 'https://git.example.com/market.git\n', stderr: '' };
    }
    if (args[0] === 'status') return { status: 0, stdout: '', stderr: '' };
    if (args[0] === 'rev-parse' && args[1] === '--abbrev-ref') return { status: 0, stdout: 'main\n', stderr: '' };
    if (args[0] === 'rev-parse' && args[1] === 'HEAD') return { status: 0, stdout: `${state.head}\n`, stderr: '' };
    if (args[0] === 'rev-parse' && args[1] === 'origin/main') return { status: 0, stdout: `${SHA}\n`, stderr: '' };
    if (args.includes('commit')) {
      state.head = NEXT;
      return { status: 0, stdout: '', stderr: '' };
    }
    if (args[0] === 'push') {
      state.pushes.push(args);
      return { status: 0, stdout: '', stderr: '' };
    }
    if (args[0] === 'ls-remote') return { status: 0, stdout: `${state.head}\trefs/heads/main\n`, stderr: '' };
    return { status: 0, stdout: '', stderr: '' };
  };
  exec.state = state;
  return exec;
}

function manifestOf(title = '旧标题', labels = ['旧标签'], category = '旧分类') {
  return {
    name: 'demo',
    title: { zh: title },
    description: '说明',
    author: { name: 'Alice' },
    homepage: 'https://example.com/demo',
    keywords: ['kw'],
    dsh: { workbench: { unit: 'demo-unit', market: { labels, category }, card: { order: 3 } } },
  };
}

function entryOf(manifest, owner = 'Alice') {
  return {
    name: manifest.name,
    owner,
    ...marketEntryMetaOf(manifest),
    versions: [{ version: '1.0.0', source: { type: 'npm' } }],
  };
}

function planOf(dir) {
  return { source: { kind: 'git', url: 'https://git.example.com/market.git', localPath: dir, path: 'market' } };
}

afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

describe('refreshMarketEntry 刷新索引条目元数据', async () => {
  it('元数据一致时返回 unchanged 且不提交不推送', async () => {
    const manifest = manifestOf();
    const dir = repoOf([entryOf(manifest)]);
    const exec = execOf();
    const result = await refreshMarketEntry({ plan: planOf(dir), exec, home: tmpdir(), manifest });
    expect(result).toMatchObject({
      kind: 'git',
      entry: 'demo',
      branch: 'main',
      updated: false,
      unchanged: true,
      version: '1.0.0',
      phase: 'done',
    });
    expect(exec.state.pushes).toEqual([]);
    expect(exec.state.head).toBe(SHA);
  });

  it('标题或署名变化时写回条目、提交并推送，保留已有标签与分类', async () => {
    const existingManifest = manifestOf('旧标题', ['保留标签'], '保留分类');
    const manifest = { ...manifestOf('新标题', [], ''), author: { name: 'Alice' } };
    const dir = repoOf([entryOf(existingManifest)]);
    const exec = execOf();
    const result = await refreshMarketEntry({ plan: planOf(dir), exec, home: tmpdir(), manifest });
    expect(result).toMatchObject({
      kind: 'git',
      entry: 'demo',
      branch: 'main',
      updated: true,
      version: '1.0.0',
      commit: NEXT,
      phase: 'done',
    });
    expect(exec.state.pushes).toHaveLength(1);
    const file = marketEntryFileOf(entryOf(manifest));
    const written = JSON.parse(readFileSync(join(dir, ...file.path.split('/')), 'utf8'));
    expect(written.title).toEqual({ zh: '新标题' });
    expect(written.metadata.labels).toEqual(['保留标签']);
    expect(written.metadata.category).toEqual('保留分类');
    expect(written.owner).toBe('Alice');
  });

  it('传入新标签与分类时覆盖旧的', async () => {
    const existing = manifestOf();
    const manifest = manifestOf();
    const dir = repoOf([entryOf(existing)]);
    const exec = execOf();
    const result = await refreshMarketEntry({
      plan: planOf(dir),
      exec,
      home: tmpdir(),
      manifest,
      labels: ['新标签'],
      category: '新分类',
    });
    expect(result.updated).toBe(true);
    const file = marketEntryFileOf(entryOf(manifest));
    const written = JSON.parse(readFileSync(join(dir, ...file.path.split('/')), 'utf8'));
    expect(written.metadata.labels).toEqual(['新标签']);
    expect(written.metadata.category).toEqual('新分类');
  });

  it('条目不存在报 index-write，署名不匹配报 market-owner', async () => {
    const manifest = manifestOf();
    const empty = repoOf([]);
    const missing = await refreshMarketEntry({ plan: planOf(empty), exec: execOf(), home: tmpdir(), manifest });
    expect(missing.updated).toBe(false);
    expect(missing.code).toBe('index-write');
    expect(missing.reason).toContain('尚未在索引中');

    const dir = repoOf([entryOf(manifest, 'Bob')]);
    const conflict = await refreshMarketEntry({ plan: planOf(dir), exec: execOf(), home: tmpdir(), manifest });
    expect(conflict.updated).toBe(false);
    expect(conflict.code).toBe('market-owner');
    expect(conflict.reason).toContain('已经有主了');
  });

  it('缺少署名返回 market-owner 且不提交', async () => {
    const manifest = { ...manifestOf(), author: undefined };
    const dir = repoOf([entryOf(manifestOf())]);
    const exec = execOf();
    const result = await refreshMarketEntry({ plan: planOf(dir), exec, home: tmpdir(), manifest });
    expect(result.updated).toBe(false);
    expect(result.code).toBe('market-owner');
    expect(exec.state.pushes).toEqual([]);
  });
});
