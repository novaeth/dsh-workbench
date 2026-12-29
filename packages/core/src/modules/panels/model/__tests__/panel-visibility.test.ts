import { describe, expect, it } from 'vitest';
import type { UnitManifest } from '@dsh-workbench/shared';
import type { ScopeBoards } from '../config';
import { hiddenUnitToolsOf, usableOf, usableUnitsOf } from '../policy/panel-visibility';

function unitOf(id: string, tool = `${id}_tool`): UnitManifest {
  return {
    id,
    titleKey: `unit.${id}.title`,
    card: null,
    tools: [{ name: tool, writes: false }],
    host: { inject: [] },
  };
}

const BOARDS: ScopeBoards = {
  workspace: { shown: ['shown', 'owned-hidden'], hidden: ['hidden'] },
  machine: { shown: ['machine'], hidden: [] },
};

describe('panel-visibility：模块在某工作区是否可用', () => {
  const manifests = [
    unitOf('shown'),
    unitOf('hidden'),
    unitOf('machine'),
    unitOf('owned'),
    unitOf('owned-hidden'),
  ];
  const owned = new Set(['owned', 'owned-hidden']);

  it('owned 或板子上开着都可用的单位集合', () => {
    expect([
      ...usableUnitsOf({ manifests, boards: BOARDS, owned }).values(),
    ].sort()).toEqual(['machine', 'owned', 'owned-hidden', 'shown']);
  });

  it('单问一个 unit：在清单里且 owned / 板子上开着才可用', () => {
    const input = { manifests, boards: BOARDS, owned };
    expect(usableOf({ ...input, id: 'shown' })).toBe(true);
    expect(usableOf({ ...input, id: 'machine' })).toBe(true);
    expect(usableOf({ ...input, id: 'owned' })).toBe(true);
    expect(usableOf({ ...input, id: 'owned-hidden' })).toBe(true);
    expect(usableOf({ ...input, id: 'hidden' })).toBe(false);
    expect(usableOf({ ...input, id: 'nope' })).toBe(false);
  });

  it('不在清单里的 id 即使 owned 也不可用', () => {
    expect(
      usableOf({
        id: 'ghost',
        manifests,
        boards: BOARDS,
        owned: new Set(['ghost']),
      }),
    ).toBe(false);
  });

  it('不可用的单位工具被藏起来，可用的不藏', () => {
    const hidden = hiddenUnitToolsOf({ manifests, boards: BOARDS, owned });

    expect([...hidden.entries()]).toEqual([['hidden_tool', 'hidden']]);
  });

  it('工作区板子优先于机器级默认板', () => {
    expect(
      usableOf({
        id: 'hidden',
        manifests,
        boards: { workspace: { shown: [], hidden: ['hidden'] }, machine: { shown: ['hidden'], hidden: [] } },
        owned: new Set(),
      }),
    ).toBe(false);
  });
});
