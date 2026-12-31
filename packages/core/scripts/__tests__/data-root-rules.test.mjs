import { describe, expect, it } from 'vitest';
import {
  DATA_ROOT_IDS,
  OWN_ROOT,
  dataRootActionOf,
  inspectionOf,
  mergeWorkspaceDecisionOf,
  patchIdsOf,
  repairOrderOf,
  stripIsolationHeader,
  withoutBlocksOf,
} from '../data-root-rules.mjs';

const validPatch = [
  '- id: session-persistence-jsonl',
  '  config:',
  "    root: !!js dshHomePath('workbench') + '/sessions'",
  '- id: storage-json',
  '  config:',
  '    root: /custom/data',
  '- id: sandbox-policy',
  '  config:',
  "    workspaceRoot: !!js process.env.DSH_WORKBENCH_HOME ?? dshHomePath('workbench')",
  '',
].join('\n');

const workspaceOf = (workspaces, global = {}) => ({
  unit: { name: 'workspace' },
  tables: { workspaces },
  global,
});

const healthyPatch = {
  broken: false,
  reason: null,
  ours: [],
  custom: [],
  sandbox: [],
};

describe('inspectionOf', () => {
  it('区分我们的旧根、用户自定义根与过期 sandbox 块', () => {
    const state = inspectionOf(validPatch);
    expect(state.broken).toBe(false);
    expect(state.reason).toBeNull();
    expect(state.ours.map((block) => block.id)).toEqual(['session-persistence-jsonl']);
    expect(state.custom.map((block) => block.id)).toEqual(['storage-json']);
    expect(state.sandbox.map((block) => block.id)).toEqual(['sandbox-policy']);
  });

  it('patchIdsOf 列出块 id，坏 patch 返回空表', () => {
    expect(patchIdsOf(validPatch)).toEqual(['session-persistence-jsonl', 'storage-json', 'sandbox-policy']);
    expect(patchIdsOf('- id: [')).toEqual([]);
  });

  it('坏 patch 返回 broken 与解析原因，不抛', () => {
    const state = inspectionOf('- id: [');
    expect(state.broken).toBe(true);
    expect(state.reason).toMatch(/^cordis\.patch\.yml 无法解析：/);
    expect(state.ours).toEqual([]);
    expect(state.custom).toEqual([]);
    expect(state.sandbox).toEqual([]);
  });

  it('没有旧数据根块时三组都为空', () => {
    const state = inspectionOf('- id: ui-theme\n  name: theme\n');
    expect(state.broken).toBe(false);
    expect(state.ours).toEqual([]);
    expect(state.custom).toEqual([]);
    expect(state.sandbox).toEqual([]);
  });
});

describe('withoutBlocksOf 与 stripIsolationHeader', () => {
  it('按谓词删块；坏文档原样返回并带原因', () => {
    const result = withoutBlocksOf(validPatch, (block) => DATA_ROOT_IDS.has(block.id) && OWN_ROOT.test(block.body));
    expect(result.ok).toBe(true);
    expect(result.text).not.toContain('session-persistence-jsonl');
    expect(result.text).toContain('storage-json');
    const broken = withoutBlocksOf('- id: [', () => true);
    expect(broken).toEqual({ ok: false, reason: expect.stringContaining('cordis.patch.yml 无法解析：'), text: '- id: [' });
  });

  it('去掉隔离层注释头；找不到注释头时原样返回', () => {
    const text = ['# 说明', '# 会话 / 存储隔离层', '- id: a', '  config: x', ''].join('\n');
    const stripped = stripIsolationHeader(text, 2);
    expect(stripped).not.toContain('会话 / 存储隔离层');
    expect(stripped).toContain('- id: a');
    expect(stripIsolationHeader('- id: a\n', 0)).toBe('- id: a\n');
  });
});

describe('repairOrderOf', () => {
  const table = { a: { path: '/a' }, b: { path: '/b' }, c: { path: '/c' } };

  it('不是 workspace / 有 pendingMutation / 顺序已对都返回 null', () => {
    expect(repairOrderOf({ unit: { name: 'other' } })).toBeNull();
    expect(repairOrderOf(workspaceOf(table, { workspaceIds: ['a'], pendingMutation: { op: 'x' } }))).toBeNull();
    expect(repairOrderOf(workspaceOf(table, { workspaceIds: ['a', 'b'], initialized: false }))).toBeNull();
    expect(repairOrderOf(workspaceOf(table, { workspaceIds: [], initialized: false }))).toBeNull();
  });

  it('过滤表里不存在的条目并去重；initialized 时补上表里漏掉的 id', () => {
    expect(repairOrderOf(workspaceOf(table, { workspaceIds: ['b', 'ghost', 'b', 'a'], initialized: false }))).toEqual([
      'b',
      'a',
    ]);
    expect(repairOrderOf(workspaceOf(table, { workspaceIds: ['a', 'b'], initialized: true }))).toEqual(['a', 'b', 'c']);
  });
});

describe('mergeWorkspaceDecisionOf', () => {
  it('pendingMutation 直接中止，不返回合并结果', () => {
    const decision = mergeWorkspaceDecisionOf(
      workspaceOf({}),
      workspaceOf({ a: { path: '/a', sessionIds: [] } }, { workspaceIds: ['a'], pendingMutation: { op: 'rename' } }),
    );
    expect(decision).toEqual({ aborted: true });
  });

  it('同 path 复用 id、并 sessions、取较新 updatedAt，并合并 archived / pinned 与默认项', () => {
    const source = workspaceOf(
      {
        'src-a': {
          path: '/p',
          sessionIds: ['s1', 's2', 's-taken'],
          updatedAt: '2026-02-01T00:00:00.000Z',
        },
        'src-new': { path: '/new', sessionIds: ['s3'] },
      },
      {
        workspaceIds: ['src-a', 'src-new'],
        defaultWorkspaceId: 'src-a',
        archivedSessionIds: ['a1', 'a2'],
        pinnedSessionIds: ['p1'],
      },
    );
    const target = workspaceOf(
      {
        'dst-a': { path: '/p', sessionIds: ['s1'], updatedAt: '2026-01-01T00:00:00.000Z' },
        'dst-other': { path: '/other', sessionIds: ['s-taken'] },
      },
      {
        workspaceIds: ['dst-other', 'ghost', 'dst-a'],
        defaultWorkspaceId: 'gone',
        archivedSessionIds: ['a2'],
        pinnedSessionIds: ['p1', 'p2'],
      },
    );
    const decision = mergeWorkspaceDecisionOf(source, target, () => 'unused');
    expect(decision.aborted).toBe(false);
    expect(decision.added).toBe(1);
    expect(decision.reusedIds.get('src-a')).toBe('dst-a');
    expect(decision.reusedIds.get('src-new')).toBeUndefined();
    expect(decision.workspaces['dst-a'].sessionIds).toEqual(['s1', 's2']);
    expect(decision.workspaces['dst-a'].updatedAt).toBe('2026-02-01T00:00:00.000Z');
    expect(decision.workspaces['src-new'].sessionIds).toEqual(['s3']);
    expect(decision.workspaceIds).toEqual(['dst-other', 'dst-a', 'src-new']);
    expect(decision.sessionIds).toEqual({
      'dst-a': ['s1', 's2'],
      'dst-other': ['s-taken'],
      'src-new': ['s3'],
    });
    expect(decision.archived).toEqual(['a2', 'a1']);
    expect(decision.pinned).toEqual(['p1', 'p2']);
    expect(decision.defaultWorkspaceId).toBe('dst-a');
    expect(target.tables.workspaces['dst-a'].sessionIds).toEqual(['s1']);
    expect(target.global.workspaceIds).toEqual(['dst-other', 'ghost', 'dst-a']);
  });

  it('目标默认项有效时保留它；sourceId 撞表时用 newIdOf 生成新 id；source 默认项回退到新 id', () => {
    const source = workspaceOf(
      { 'dst-a': { path: '/new', sessionIds: ['s1', 's4'], title: '新项目' } },
      { workspaceIds: ['dst-a'] },
    );
    const target = workspaceOf(
      { 'dst-a': { path: '/old', sessionIds: ['s1'] } },
      { workspaceIds: ['dst-a'] },
    );
    const decision = mergeWorkspaceDecisionOf(source, target, () => 'generated-id');
    expect(decision.added).toBe(1);
    expect(decision.workspaces['generated-id']).toEqual({ path: '/new', sessionIds: ['s4'], title: '新项目' });
    expect(decision.workspaceIds).toEqual(['dst-a', 'generated-id']);
    expect(decision.reusedIds.get('dst-a')).toBeUndefined();
    expect(decision.defaultWorkspaceId).toBeUndefined();

    const preferred = mergeWorkspaceDecisionOf(
      workspaceOf({ 'src-x': { path: '/x', sessionIds: [] } }, { defaultWorkspaceId: 'src-x' }),
      workspaceOf({ keep: { path: '/keep', sessionIds: [] } }, { workspaceIds: ['keep'], defaultWorkspaceId: 'keep' }),
      () => 'unused',
    );
    expect(preferred.defaultWorkspaceId).toBe('keep');
    expect(preferred.reusedIds.get('src-x')).toBeUndefined();

    const fallback = mergeWorkspaceDecisionOf(
      workspaceOf({ 'src-x': { path: '/x', sessionIds: [] } }, { defaultWorkspaceId: 'src-x' }),
      workspaceOf({ keep: { path: '/keep', sessionIds: [] } }, { workspaceIds: ['keep'] }),
      () => 'unused',
    );
    expect(fallback.defaultWorkspaceId).toBe('src-x');
  });

  it('撞 id 且没给 newIdOf 时明确抛错', () => {
    expect(() =>
      mergeWorkspaceDecisionOf(
        workspaceOf({ dup: { path: '/new', sessionIds: [] } }),
        workspaceOf({ dup: { path: '/old', sessionIds: [] } }),
      ),
    ).toThrow('mergeWorkspaceDecisionOf 需要 newIdOf 生成新 id');
  });

  it('没有可用默认项时 defaultWorkspaceId 为 undefined', () => {
    const decision = mergeWorkspaceDecisionOf(
      workspaceOf({ 'src-a': { path: '/a', sessionIds: [] } }),
      workspaceOf({ 'dst-b': { path: '/b', sessionIds: [] } }, { workspaceIds: ['dst-b'] }),
      () => 'unused',
    );
    expect(decision.defaultWorkspaceId).toBeUndefined();
  });
});

describe('dataRootActionOf', () => {
  it('profile 不存在 → exit 0', () => {
    expect(dataRootActionOf({ argv: ['migrate'], profileExists: false })).toEqual({
      kind: 'exit',
      code: 0,
      reason: 'no-profile',
    });
  });

  it('migrate：patch 缺失 / 损坏 / 自定义根分别 exit 1', () => {
    const base = { argv: ['--migrate'], profileExists: true, markerExists: false, legacyData: true, missingProjects: [] };
    expect(dataRootActionOf({ ...base, patch: null })).toEqual({
      kind: 'migrate',
      code: 1,
      outcome: 'no-patch',
    });
    expect(dataRootActionOf({ ...base, patch: { ...healthyPatch, broken: true } })).toEqual({
      kind: 'migrate',
      code: 1,
      outcome: 'broken-patch',
    });
    expect(dataRootActionOf({ ...base, patch: { ...healthyPatch, custom: [{ id: 'storage-json' }] } })).toEqual({
      kind: 'migrate',
      code: 1,
      outcome: 'custom-root',
    });
  });

  it('migrate：无旧数据走 no-legacy 并清 profile；首次迁移走 merge', () => {
    const base = { argv: ['migrate'], profileExists: true, patch: healthyPatch, missingProjects: [] };
    expect(dataRootActionOf({ ...base, markerExists: false, legacyData: false })).toEqual({
      kind: 'migrate',
      code: 0,
      outcome: 'no-legacy',
      applySharedConfig: true,
    });
    expect(dataRootActionOf({ ...base, markerExists: false, legacyData: true })).toEqual({
      kind: 'migrate',
      code: 0,
      outcome: 'merge',
    });
    expect(dataRootActionOf({ ...base, markerExists: true, legacyData: true })).toEqual({
      kind: 'migrate',
      code: 0,
      outcome: 'already-migrated',
      applySharedConfig: true,
    });
  });

  it('migrate：已迁过且缺项目时点名缺失项；--force 重新 merge', () => {
    const base = { profileExists: true, patch: healthyPatch, markerExists: true, legacyData: true };
    expect(dataRootActionOf({ ...base, argv: ['migrate'], missingProjects: ['项目 A', '项目 B'] })).toEqual({
      kind: 'migrate',
      code: 0,
      outcome: 'already-migrated-missing',
      missing: ['项目 A', '项目 B'],
    });
    expect(dataRootActionOf({ ...base, argv: ['migrate', '--force'], missingProjects: ['项目 A'] })).toEqual({
      kind: 'migrate',
      code: 0,
      outcome: 'merge',
    });
    expect(dataRootActionOf({ ...base, argv: ['--migrate'], markerExists: false, missingProjects: ['项目 A'] })).toEqual({
      kind: 'migrate',
      code: 0,
      outcome: 'merge',
    });
  });

  it('非 migrate：patch 缺失 / 损坏不动；自定义根警告；旧数据且未迁过警告；其余清配置', () => {
    const base = { argv: [], profileExists: true, markerExists: false, legacyData: false, missingProjects: [] };
    expect(dataRootActionOf({ ...base, patch: null })).toEqual({ kind: 'configure', outcome: 'none' });
    expect(dataRootActionOf({ ...base, patch: { ...healthyPatch, broken: true } })).toEqual({
      kind: 'configure',
      outcome: 'none',
    });
    expect(dataRootActionOf({ ...base, patch: { ...healthyPatch, custom: [{ id: 'storage-json' }] } })).toEqual({
      kind: 'configure',
      outcome: 'custom-root',
    });
    expect(dataRootActionOf({ ...base, patch: healthyPatch, legacyData: true })).toEqual({
      kind: 'configure',
      outcome: 'legacy-data',
    });
    expect(dataRootActionOf({ ...base, patch: healthyPatch, legacyData: true, markerExists: true })).toEqual({
      kind: 'configure',
      outcome: 'apply',
      applySharedConfig: true,
    });
    expect(dataRootActionOf({ ...base, patch: healthyPatch, legacyData: false })).toEqual({
      kind: 'configure',
      outcome: 'apply',
      applySharedConfig: true,
    });
  });
});
