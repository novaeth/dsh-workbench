import { describe, expect, it } from 'vitest';
import type { DshAgentPresetDocument, DshAgentPresetRegistry } from '../../../api/dsh.js';
import { presetRosterOf } from '../preset-roster.js';

const ANCHORS = [
  "- id: skill-filesystem\n  name: '@deepseek-ai/dsh-skill-filesystem'",
  "- id: tool-skill\n  name: '@deepseek-ai/dsh-tool-skill'",
].join('\n');

function doc(id: string): DshAgentPresetDocument {
  return { agentPreset: id, content: ANCHORS };
}

function registryOf(
  rows: readonly { id: string; broken?: string }[],
  overrides: Partial<DshAgentPresetRegistry> = {},
): DshAgentPresetRegistry {
  return {
    list: async () => rows.map((row) => ({ ...row })),
    readDocument: async (id: string) => doc(id),
    register: async () => async () => undefined,
    remoteExportList: async () => ({ presets: rows.map((row) => ({ ...row, isDefault: false })) }),
    ...overrides,
  } as DshAgentPresetRegistry;
}

describe('presetRosterOf', () => {
  it('★ 名册读法一次给出 sources / usableIds / brokenIds，并按 offered 与 skip 过滤', async () => {
    const roster = await presetRosterOf(
      registryOf([{ id: 'ptc' }, { id: 'standard' }, { id: 'broken', broken: '缺依赖' }, { id: 'workbench-diy' }], {
        remoteExportList: async () => ({ presets: [{ id: 'ptc', isDefault: true }, { id: 'broken', isDefault: false }] }),
      }),
      { useOffered: true, skip: new Set(['standard']) },
    );
    expect(roster.ok).toBe(true);
    expect(roster.usableIds).toEqual(['ptc']);
    expect(roster.brokenIds).toEqual(['broken']);
    expect(roster.sources.map((source) => source.id)).toEqual(['ptc']);
  });

  it('★ includeIneligible 保留全部行并按 broken/offered 标 usable（设置页来源快照）', async () => {
    const roster = await presetRosterOf(
      registryOf([{ id: 'ptc' }, { id: 'standard' }, { id: 'mine', broken: '缺依赖' }, { id: 'workbench-diy' }], {
        remoteExportList: async () => ({ presets: [{ id: 'ptc', isDefault: true }] } as never),
      }),
      { useOffered: true, includeIneligible: true },
    );
    expect(roster.ok).toBe(true);
    expect(roster.sources.map((source) => [source.id, source.usable])).toEqual([
      ['mine', false],
      ['ptc', true],
      ['standard', false],
    ]);
    expect(roster.usableIds).toEqual(['ptc']);
    expect(roster.brokenIds).toEqual(['mine']);
  });

  it('读声明失败 / 名册失败 / offered 失败都作为 problem 返回而不是抛出', async () => {
    const failedRead = await presetRosterOf(
      registryOf([{ id: 'gone' }], {
        readDocument: async () => {
          throw new Error('read boom');
        },
      }),
      { includeIneligible: true },
    );
    expect(failedRead.ok).toBe(true);
    expect(failedRead.usableIds).toEqual([]);
    expect(failedRead.problems[0]).toMatchObject({ stage: 'read', kind: 'failed', id: 'gone' });
    expect(String(failedRead.problems[0]?.detail)).toContain('read boom');

    const failedList = await presetRosterOf(
      registryOf([], {
        list: async () => {
          throw new Error('list boom');
        },
      }),
    );
    expect(failedList.ok).toBe(false);
    expect(failedList.problems[0]).toMatchObject({ stage: 'list', kind: 'failed' });

    const failedOffered = await presetRosterOf(
      registryOf([{ id: 'standard' }], {
        remoteExportList: async () => {
          throw new Error('offered boom');
        },
      }),
      { useOffered: true },
    );
    expect(failedOffered.ok).toBe(true);
    expect(failedOffered.usableIds).toEqual(['standard']);
    expect(failedOffered.problems[0]).toMatchObject({ stage: 'offered', kind: 'failed' });
  });

  it('source offered 走官方可派名册；缺 remoteExportList 返回 missing，不抛', async () => {
    const roster = await presetRosterOf(
      registryOf([{ id: 'standard' }, { id: 'workbench-diy' }], {
        remoteExportList: async () => ({ presets: [{ id: 'standard', isDefault: false }, { id: 'workbench-diy', isDefault: false }] }),
      }),
      { source: 'offered' },
    );
    expect(roster.ok).toBe(true);
    expect(roster.usableIds).toEqual(['standard']);

    const missing = await presetRosterOf(
      { ...registryOf([]), remoteExportList: undefined },
      { source: 'offered' },
    );
    expect(missing.ok).toBe(false);
    expect(missing.problems[0]).toMatchObject({ stage: 'offered', kind: 'missing' });
  });
});
