import { describe, expect, it, vi } from 'vitest';
import type { UnitManifest } from '@dsh-workbench/shared';
import { dictionaries } from '@dsh-workbench/shared';
import { createClientUnitRegistry } from '@/kernel/client/registry';
import { actionLabelKey } from '../market-state/market-action-spec';
import {
  MARKET_STATE_KEY,
  installedRows,
  marketActions,
  refusalReasons,
  withClientRefusals,
  refusalRows,
} from '../market-rows/market-rows';
import { dotOfState } from '../market-rows/market-level';

function unit(id: string): UnitManifest {
  return {
    id,
    titleKey: `${id}.mine`, card: { order: 10 },
    tools: [],
    host: { inject: [] },
  };
}

describe('市场页的「已装（本机）」那半（module-distribution spec §4）', () => {
  it('★ 没有环境依赖的模块也必须有一行 —— 否则装上之后就再没有地方卸掉它', () => {
    const rows = installedRows(
      [{ unit: 'hello', pkg: '@dsh-workbench/module-hello', installed: '0.1.2' }],
      [unit('hello')],
      new Set(),
    );
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      id: 'hello',
      titleKey: 'hello.mine',
      state: 'installed',
      pkg: '@dsh-workbench/module-hello',
      actions: ['remove-bundle'],
    });
    expect(rows[0]?.hint).toBeUndefined();
    expect(marketActions(rows[0]!)).toEqual(['remove-bundle']);
  });

  it('★ dsh 不加载这一版：行上只留「不兼容」，短提示与完整原因都进详情，不引导卸载', () => {
    const rows = installedRows(
      [
        {
          unit: 'coding-missions',
          pkg: '@dsh-workbench/module-coding-missions',
          installed: '0.3.2',
          incompatible: {
            kind: 'incompatible',
            requirements: { '@deepseek-ai/dsh-client-ui-primitives': '^0.2.1-rc.2' },
            runtimeVersion: '0.3.0-rc.1',
          },
        },
      ],
      [unit('coding-missions')],
      new Set(),
    );
    expect(rows[0]).toMatchObject({
      id: 'coding-missions',
      state: 'blocked',
      rowHint: { key: 'panels.market.dshIncompatibleHost' },
      level: 'unusable',
      note: {
        key: 'panels.market.dshIncompatibleNote',
        params: {
          pkg: '@dsh-workbench/module-coding-missions',
          runtime: '0.3.0-rc.1',
          requirements: '@deepseek-ai/dsh-client-ui-primitives ^0.2.1-rc.2',
        },
        tone: 'alert',
        detailOnly: true,
      },
      hint: { key: 'panels.market.dshIncompatibleWaiting', detailOnly: true },
    });
    expect(MARKET_STATE_KEY.blocked).toBe('panels.market.dshIncompatible');
    expect(dotOfState('blocked')).toBe('error');
    expect(marketActions(rows[0]!)).toEqual(['remove-bundle']);
  });

  it('★ dsh 不兼容 + 有新版：给「更新」，不给卸载之外的引导', () => {
    const rows = installedRows(
      [
        {
          unit: 'coding-missions',
          pkg: '@dsh-workbench/module-coding-missions',
          installed: '0.3.2',
          latest: '0.3.3',
          incompatible: {
            kind: 'incompatible',
            requirements: { '@deepseek-ai/dsh-client-ui-primitives': '^0.2.1-rc.2' },
            runtimeVersion: '0.3.0-rc.1',
          },
        },
      ],
      [unit('coding-missions')],
      new Set(),
    );
    expect(rows[0]).toMatchObject({ state: 'blocked' });
    expect(marketActions(rows[0]!)).toContain('update-bundle');
  });

  it('★ dsh 不兼容 + 新版也不兼容：详情说清新版也加载不了，不给更新按钮', () => {
    const rows = installedRows(
      [
        {
          unit: 'coding-missions',
          pkg: '@dsh-workbench/module-coding-missions',
          installed: '0.3.2',
          latest: '0.3.3',
          latestBlocked: {
            kind: 'incompatible',
            requirements: { '@deepseek-ai/dsh-client-ui-primitives': '^0.2.1-rc.2' },
            runtimeVersion: '0.3.0-rc.1',
          },
          incompatible: {
            kind: 'incompatible',
            requirements: { '@deepseek-ai/dsh-client-ui-primitives': '^0.2.1-rc.2' },
            runtimeVersion: '0.3.0-rc.1',
          },
        },
      ],
      [unit('coding-missions')],
      new Set(),
    );
    expect(rows[0]?.signals).not.toContain('fixable');
    expect(rows[0]).toMatchObject({
      state: 'blocked',
      hint: {
        key: 'panels.market.dshUpdateAlsoIncompatible',
        params: {
          latest: '0.3.3',
          requirements: '@deepseek-ai/dsh-client-ui-primitives ^0.2.1-rc.2',
        },
        detailOnly: true,
      },
      actions: ['remove-bundle'],
    });
    expect(marketActions(rows[0]!)).toEqual(['remove-bundle']);
  });

  it('★ dsh 不兼容 + 新版兼容：行上给「更新」，按钮在', () => {
    const rows = installedRows(
      [
        {
          unit: 'coding-missions',
          pkg: '@dsh-workbench/module-coding-missions',
          installed: '0.3.2',
          latest: '0.3.3',
          incompatible: {
            kind: 'incompatible',
            requirements: { '@deepseek-ai/dsh-client-ui-primitives': '^0.2.1-rc.2' },
            runtimeVersion: '0.3.0-rc.1',
          },
        },
      ],
      [unit('coding-missions')],
      new Set(),
    );
    expect(rows[0]?.signals).toContain('fixable');
    expect(rows[0]).toMatchObject({
      state: 'blocked',
      hint: { key: 'panels.market.dshIncompatibleHint', detailOnly: true },
      actions: ['update-bundle', 'remove-bundle'],
    });
    expect(marketActions(rows[0]!)).toContain('update-bundle');
  });

  it('★ 已装版要求更高工作台：仍是已安装，副注写清要求与当前，不给新按钮', () => {
    const rows = installedRows(
      [
        {
          unit: 'hello',
          pkg: '@dsh-workbench/module-hello',
          installed: '0.1.2',
          installedBlocked: {
            kind: 'needs-workbench',
            requirements: { '@dsh-workbench/core': '^1.6.0' },
            runtimeVersion: '1.5.6',
          },
        },
      ],
      [unit('hello')],
      new Set(),
    );

    expect(rows[0]).toMatchObject({
      id: 'hello',
      state: 'installed',
      level: 'attention',
      noticeKey: 'panels.market.notice.needsWorkbenchVersion',
      noticeParams: { version: '1.6.0', runtime: '1.5.6' },
    });
    expect(marketActions(rows[0]!)).toEqual(['remove-bundle']);
  });

  it('★ 装上了却被拒的，要在这一行上说出来（不然"用不了"只在日志里）', () => {
    const rows = installedRows(
      [
        {
          unit: 'broken',
          pkg: '@dsh-workbench/module-broken',
          installed: '0.1.0',
          refused: ['dsh.workbench 没有 apiVersion', 'unit 形状不对'],
        },
      ],
      [],
      new Set(),
    );
    expect(rows[0]?.note).toEqual({
      key: 'panels.market.moduleRefused',
      params: {},
    });
    expect(rows[0]?.hint).toBeUndefined();
    expect(marketActions(rows[0]!)).toEqual(['ask-agent']);
    expect(actionLabelKey(rows[0], 'ask-agent')).toBe('askAgent.copy');
  });

  it('没被拒的行不带那句话（别给每一行都挂一句）', () => {
    const rows = installedRows([{ unit: 'hello', pkg: '@p/hello', installed: '0.1.0' }], [unit('hello')], new Set());
    expect(rows[0]?.note).toBeUndefined();
  });

  it('★ 没配来源时行上要说「没检查新版」，别让人以为已经是最新', () => {
    const rows = installedRows(
      [{ unit: 'hello', pkg: '@p/hello', installed: '0.1.0', latestUnavailable: 'no-registry' }],
      [unit('hello')],
      new Set(),
    );
    expect(rows[0]?.note).toEqual({ key: 'panels.market.latestNoRegistry', params: {} });
    expect(rows[0]?.actions).toEqual(['remove-bundle']);
  });

  it('★ 问了但没问成 → 另一句话（和"没配来源"分开说）', () => {
    const rows = installedRows(
      [{ unit: 'hello', pkg: '@p/hello', installed: '0.1.0', latestUnavailable: 'probe-failed' }],
      [unit('hello')],
      new Set(),
    );
    expect(rows[0]?.note).toEqual({ key: 'panels.market.latestProbeFailed', params: {} });
  });

  it('从 Git 装的本来就没有 registry 版本可比 → 不挂这句（它不是"查不到"）', () => {
    const rows = installedRows(
      [{ unit: 'hello', pkg: '@p/hello', installed: '0.1.0', latestUnavailable: 'not-registry' }],
      [unit('hello')],
      new Set(),
    );
    expect(rows[0]?.note).toBeUndefined();
  });

  it('本地 link 的不挂这句（行上的「本地」标签已经说明）', () => {
    const rows = installedRows(
      [{ unit: 'hello', pkg: '@p/hello', installed: '0.1.0', local: true, latestUnavailable: 'local' }],
      [unit('hello')],
      new Set(),
    );
    expect(rows[0]?.note).toBeUndefined();
  });

  it('★ 还没载入的：没有结论就是「状态未知」，不再由我们编一个「未生效」', () => {
    const rows = installedRows(
      [{ unit: 'fresh', pkg: '@dsh-workbench/module-fresh', installed: '0.1.0' }],
      [],
      new Set(),
    );
    expect(rows[0]?.state).toBe('unknown');
    expect(rows[0]?.hint).toEqual({ key: 'panels.market.notMountedHint' });
  });

  it('★ 探测没给结论（声明在、模块没挂上）：仍是「暂时读不到状态」那句', () => {
    const rows = installedRows(
      [{ unit: 'fresh', pkg: '@dsh-workbench/module-fresh', installed: '0.1.0' }],
      [],
      new Set(),
      undefined,
      new Set(),
      {},
      { fresh: { unit: 'fresh', status: 'unchecked', detail: '', needs: [] } },
    );
    expect(rows[0]?.state).toBe('unknown');
    expect(rows[0]?.hint).toEqual({ key: 'panels.market.uncheckedHint' });
  });

  it('★ 装了但还没载入那一行：文案是「状态未知」、点是灰的（未生效那一档不再由我们产出）', () => {
    const rows = installedRows(
      [
        {
          unit: 'deploy',
          pkg: '@acme-dsh-workbench/module-deploy',
          installed: '0.2.0',
        },
      ],
      [],
      new Set(),
    );

    expect(rows[0]?.state).toBe('unknown');
    expect(dotOfState('unknown')).toBe('idle');
    expect(MARKET_STATE_KEY.unknown).toBe('panels.market.unchecked');
    expect(dictionaries.zh['panels.market.unchecked']).toBe('状态未知');
    expect(dictionaries.zh['panels.market.moduleRestartHint']).not.toContain('还没生效');
  });

  it('★ 装了但工作台不认它：也不是「已安装」，是「不可用」（点也是红的）', () => {
    const rows = installedRows(
      [
        {
          unit: 'old',
          pkg: '@p/old',
          installed: '0.1.0',
          refused: ['dsh.workbench 缺 apiVersion'],
        },
      ],
      [],
      new Set(),
    );

    expect(rows[0]?.state).toBe('unusable');
    expect(dotOfState('unusable')).toBe('error');
    expect(MARKET_STATE_KEY.unusable).toBe('panels.market.notUsable');
    expect(dictionaries.zh['panels.market.notUsable']).toBe('不可用');
    expect(rows[0]?.note?.key).toBe('panels.market.moduleRefused');
  });

  it('★ 有几版新可装时这一行照旧说「有新版本」，不摆红点（两条都是真的，红点留给"完全用不上"）', () => {
    const rows = installedRows(
      [{ unit: 'fresh', pkg: '@dsh-workbench/module-fresh', installed: '0.1.0', latest: '0.1.1' }],
      [],
      new Set(),
    );

    expect(rows[0]?.state).toBe('installed');
    expect(rows[0]?.stateToken).toBe('moduleOutdated');
    expect(rows[0]?.noticeKey).toBeUndefined();
    expect(rows[0]?.hint).toBeUndefined();
  });

  it('★ 本地 link 不在市场名册里，但 capability 有结论时仍判已安装', () => {
    const rows = installedRows(
      [{ unit: 'wallet', pkg: '@dsh-workbench/module-wallet', installed: '0.1.0', local: true }],
      [],
      new Set(),
      undefined,
      undefined,
      undefined,
      { wallet: { unit: 'wallet', status: 'ok', needs: [] } },
    );
    expect(rows[0]?.state).toBe('installed');
    expect(rows[0]?.hint).toBeUndefined();
  });

  it('★ 本地装的（link:）只标来源，不给任何解释 —— 更不许说「还没生效」', () => {
    const rows = installedRows(
      [
        {
          unit: 'wallet',
          pkg: '@dsh-workbench/module-wallet',
          installed: '0.1.0',
          local: true,
        },
      ],
      [unit('wallet')],
      new Set(),
    );
    expect(rows[0]).toMatchObject({ id: 'wallet', local: true });
    expect(rows[0]?.hint).toBeUndefined();
  });

  it('★ 有新版本才给更新，且走 bundle 的那条路（update-bundle）', () => {
    const rows = installedRows(
      [{ unit: 'inventory', pkg: '@acme/module-inventory', installed: '0.1.1', latest: '0.1.2' }],
      [unit('inventory')],
      new Set(),
    );
    expect(rows[0]).toMatchObject({
      state: 'installed',
      moduleUpdate: { installed: '0.1.1', latest: '0.1.2' },
      actions: ['update-bundle', 'remove-bundle'],
    });
    expect(marketActions(rows[0]!)).toEqual(['update-bundle', 'remove-bundle']);
  });

  it('★ 源上的新版要更新的工作台 → 说「有新版本」，副注写清要求，不给更新按钮', () => {
    const rows = installedRows(
      [
        {
          unit: 'inventory',
          pkg: '@acme/module-inventory',
          installed: '0.1.1',
          latest: '0.2.0',
          latestBlocked: { kind: 'needs-workbench' },
        },
      ],
      [unit('inventory')],
      new Set(),
    );
    expect(rows[0]).toMatchObject({
      state: 'installed',
      stateToken: 'moduleOutdated',
      level: 'attention',
      noticeKey: 'panels.market.notice.needsWorkbench',
      moduleUpdate: { installed: '0.1.1', latest: '0.2.0', blocked: { kind: 'needs-workbench' } },
      actions: ['remove-bundle'],
      hint: { key: 'panels.market.updateNeedsWorkbench' },
    });
    expect(marketActions(rows[0]!)).toEqual(['remove-bundle']);
  });

  it('★ 新版和这一版工作台不匹配（更旧或形状不对）→ 也不给更新，换一句说清', () => {
    const rows = installedRows(
      [
        {
          unit: 'inventory',
          pkg: '@acme/module-inventory',
          installed: '0.1.1',
          latest: '0.2.0',
          latestBlocked: {
            kind: 'incompatible',
            requirements: { 'engines.dsh': '>=2.0.0' },
            runtimeVersion: '1.0.0',
          },
        },
      ],
      [unit('inventory')],
      new Set(),
    );
    expect(rows[0]?.hint).toEqual({
      key: 'panels.market.needsHostVersion',
      params: { host: 'dsh', version: '2.0.0', runtime: '1.0.0' },
    });
    expect(marketActions(rows[0]!)).toEqual(['remove-bundle']);
  });

  it('供给那一段已经列过的单元不重复出现（那行本来就有装/卸/更新）', () => {
    const rows = installedRows(
      [{ unit: 'issues', pkg: '@acme/module-issues', installed: '1.0.0' }],
      [unit('issues')],
      new Set(['issues']),
    );
    expect(rows).toEqual([]);
  });

  it('单元没注册、也没记住名字 → 退成单元 id（短），不是那串 scoped 包名', () => {
    const rows = installedRows(
      [{ unit: 'ghost', pkg: '@acme/module-ghost', installed: '0.3.0' }],
      [],
      new Set(),
    );
    expect(rows[0]?.titleKey).toBe('ghost');
    expect(rows[0]?.pkg).toBe('@acme/module-ghost');
  });

  it('★ 宿主没担保它的清单（被拒 / 待重启）→ 用包里那一刻的名字，不是单元 id', () => {
    const rows = installedRows(
      [{ unit: 'inventory', pkg: '@acme/module-inventory', installed: '0.1.7' }],
      [],
      new Set(),
      new Map([['inventory', '构建发布']]),
    );
    expect(rows[0]?.label).toBe('构建发布');
    expect(rows[0]?.titleKey).toBe('inventory');
  });
});

describe('浏览器那半的拒因也进同一行（C-9）', () => {
  it('★ 浏览器那半说「宿主还没担保它的清单」= 刚装完没重启那一类 → 走「重启就会出来」，不摆「更新 / 卸载」', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const units = createClientUnitRegistry({
      manifests: {
        snapshot: () => ({ manifests: [], installable: null, settled: false, problem: null }),
        subscribe: () => () => undefined,
        refresh: () => undefined,
      },
    });
    units.register({ unit: 'ghost', card: () => null });

    const rows = installedRows(
      withClientRefusals(
        [{ unit: 'ghost', pkg: '@dsh-workbench/module-ghost', installed: '0.1.0' }],
        units.refusals(),
      ),
      [],
      new Set(),
    );

    expect(units.refusals().map((one) => one.kind)).toEqual(['no-manifest']);
    expect(rows[0]?.note).toBeUndefined();
    expect(rows[0]?.state).toBe('unknown');
    warn.mockRestore();
  });

  it('★ 宿主不认它 → 行上只给那句通用说明，不把内部拒因摆给用户，也不再叫他重启', () => {
    const rows = installedRows(
      [
        {
          unit: 'old',
          pkg: '@dsh-workbench/module-old',
          installed: '0.1.0',
          refused: ['dsh.workbench 缺 apiVersion'],
        },
      ],
      [],
      new Set(),
    );

    expect(rows[0]?.note).toEqual({ key: 'panels.market.moduleRefused', params: {} });
    expect(rows[0]?.hint).toBeUndefined();
  });

  it('★ 两侧都拒也只挂一条说明（不按拒因条数重复）', () => {
    const rows = installedRows(
      [
        {
          unit: 'old',
          pkg: '@dsh-workbench/module-old',
          installed: '0.1.0',
          refused: ['dsh.workbench 缺 apiVersion'],
          clientRefused: ['宿主没有担保 unit「old」的清单 —— 卡片先不挂'],
        },
      ],
      [],
      new Set(),
    );

    expect(rows[0]?.state).toBe('unusable');
    expect(rows[0]?.note?.key).toBe('panels.market.moduleRefused');
  });

  it('两侧都没报就一个字都不给；只有客户端报了，它自己重复的也只留一条', () => {
    expect(refusalReasons(undefined, undefined)).toEqual([]);
    expect(refusalReasons([], ['卡片没挂上', '卡片没挂上', '清单里没有它'])).toEqual([
      '卡片没挂上',
      '清单里没有它',
    ]);
  });

  it('★ 行上那句人话里不许出现内部词（受众是装了模块的人）', () => {
    const internal = ['外壳', '协议', '声明', '清单', 'apiVersion'];
    for (const language of ['zh', 'en'] as const) {
      for (const key of [
        'panels.market.moduleRefused',
        'panels.market.updateNeedsWorkbench',
        'panels.market.updateIncompatible',
      ] as const) {
        const sentence = dictionaries[language][key] ?? '';
        expect(sentence.length, `${language}:${key}`).toBeGreaterThan(0);
        for (const word of internal) expect(sentence, `${language}:${key}:${word}`).not.toContain(word);
      }
    }
  });
});

describe('拒因兜底行：不在目录也不在本机名册的单元也要有行', () => {
  it('★ 被拒的单元补一行：不可用 + 拒因说明，带上包名', () => {
    const rows = refusalRows(
      [{ unit: 'ghost', pkg: '@acme/module-ghost', kind: 'withdrawn', reasons: ['清单被撤回'] }],
      new Set(),
    );
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      id: 'ghost',
      state: 'unusable',
      pkg: '@acme/module-ghost',
      note: { key: 'panels.market.moduleRefused' },
    });
  });

  it('★ 没有包名的被拒单元：行上给「复制给 agent」；带包名的照旧走重装', () => {
    const [bare] = refusalRows([{ unit: 'ghost', kind: 'withdrawn', reasons: ['清单被撤回'] }], new Set());
    const [named] = refusalRows(
      [{ unit: 'ghost', pkg: '@acme/module-ghost', kind: 'withdrawn', reasons: ['清单被撤回'] }],
      new Set(),
    );

    expect(bare?.actions).toEqual(['ask-agent']);
    expect(bare?.signals).toContain('handoff-only');
    expect(named?.actions).toEqual(['ask-agent']);
  });

  it('已经在别的行里出现过的不重复；「没有清单」那一类照旧不报', () => {
    const known = new Set(['known']);
    const rows = refusalRows(
      [
        { unit: 'known', kind: 'withdrawn', reasons: ['x'] },
        { unit: 'quiet', kind: 'no-manifest', reasons: ['y'] },
        { unit: 'twice', kind: 'old-shape', reasons: ['z'] },
        { unit: 'twice', kind: 'old-shape', reasons: ['z'] },
      ],
      known,
    );
    expect(rows.map((row) => row.id)).toEqual(['twice']);
  });
});
