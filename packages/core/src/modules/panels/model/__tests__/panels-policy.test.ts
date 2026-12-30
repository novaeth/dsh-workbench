import { describe, expect, it, vi } from 'vitest';
import type { UnitManifest } from '@dsh-workbench/shared';
import { extensionNeedOf } from '@dsh-workbench/shared/testing';
import type { ToolScopeContext } from '@dsh-workbench/shared/host-internal/unit';
import { DIY_PRESET_ID } from '@/shared/api/diy';
import type { PackEntry } from '../tools/toolbox';
import type { PublishPreview } from '@dsh-workbench/shared/contract/protocol/market-index';
import {
  affectedUnitsOf,
  denyReasonOf,
  moduleDenyReasonOf,
  moduleManifestsOf,
  pluginDenyReasonOf,
  publishApprovalOf,
  recordUrlDenyReasonOf,
  visibleUnitsOf,
} from '../policy/panels-policy';

function unitOf(id: string, over: Partial<UnitManifest> = {}): UnitManifest {
  return { id, titleKey: `unit.${id}.title`, card: null, tools: [], host: { inject: [] }, ...over };
}

function ctxOf(over: Partial<ToolScopeContext> = {}): ToolScopeContext {
  return { workspace: null, preset: null, session: null, ...over };
}

function packOf(id: PackEntry['id'], hint = '看点'): PackEntry {
  return { id, label: { zh: '包', en: 'pack' }, hint, tools: ['tool'], kind: 'unit' };
}

const preview: PublishPreview = { name: 'demo', version: '1.0.0' };

describe('panels-policy', () => {
  it('visibleUnitsOf：自己拥有的与板子上开着的都算可见，其余不可见', () => {
    const visible = visibleUnitsOf({
      manifests: [unitOf('owned'), unitOf('shown'), unitOf('hidden')],
      boards: { workspace: { shown: ['shown'], hidden: ['hidden'] }, machine: null },
      owned: new Set(['owned']),
    });

    expect([...visible].sort()).toEqual(['owned', 'shown']);
  });

  it('moduleManifestsOf：没有安装集时只留带供给需求的；有安装集时只留名单里的', () => {
    const withNeeds = unitOf('needs', {
      needs: [{ kind: 'lib', name: 'shared-lib', purpose: '测试' }],
    });
    const plain = unitOf('plain');

    expect(moduleManifestsOf({ manifests: [withNeeds, plain] }).map((one) => one.id)).toEqual(['needs']);
    expect(
      moduleManifestsOf({ manifests: [withNeeds, plain], installable: ['plain'] }).map((one) => one.id),
    ).toEqual(['plain']);
  });

  it('denyReasonOf：页面调试被关时按屏幕专属工具拒绝', () => {
    const sets = { packs: [], hiddenUnitOf: new Map<string, string>(), screen: new Set(['debug_tool']) };

    const reason = denyReasonOf({ tool: 'debug_tool', context: ctxOf(), sets, closedPackOf: () => undefined });

    expect(reason).toContain('在这台 dsh 上不存在');
  });

  it('denyReasonOf：不在板子上的模块工具按不在板子拒绝，DIY 会话换说法', () => {
    const sets = {
      packs: [],
      hiddenUnitOf: new Map([['tool', 'demo']]),
      screen: new Set<string>(),
    };

    expect(denyReasonOf({ tool: 'tool', context: ctxOf(), sets, closedPackOf: () => undefined })).toContain(
      '不在板子上',
    );
    expect(
      denyReasonOf({
        tool: 'tool',
        context: ctxOf({ preset: DIY_PRESET_ID }),
        sets,
        closedPackOf: () => undefined,
      }),
    ).toContain('diy_show');
  });

  it('denyReasonOf：包没开时拒绝；DIY 会话里的 manage 包有专门说法；其余放行', () => {
    const sets = { packs: ['unit:demo'], hiddenUnitOf: new Map<string, string>(), screen: new Set<string>() };
    const demo = packOf('unit:demo');

    expect(denyReasonOf({ tool: 'tool', context: ctxOf(), sets, closedPackOf: () => demo })).toContain('工具包');
    expect(
      denyReasonOf({
        tool: 'tool',
        context: ctxOf({ preset: DIY_PRESET_ID }),
        sets,
        closedPackOf: () => packOf('manage'),
      }),
    ).toContain('manage 工具包只给普通会话');
    expect(denyReasonOf({ tool: 'tool', context: ctxOf(), sets, closedPackOf: () => undefined })).toBeUndefined();
  });

  it('publishApprovalOf：登记工作区读不到 / 模块不在工作区 / 有预览 三条路', () => {
    const previewOf = vi.fn(() => preview as PublishPreview | null);

    expect(publishApprovalOf({ root: null, unit: 'demo' }, { previewOf })).toEqual({
      ok: false,
      reason: expect.stringContaining('读不到这条会话的登记工作区'),
    });
    expect(previewOf).not.toHaveBeenCalled();

    previewOf.mockReturnValueOnce(null);
    expect(publishApprovalOf({ root: '/w', unit: 'demo' }, { previewOf })).toEqual({
      ok: false,
      reason: expect.stringContaining('里没有模块「demo」'),
    });

    previewOf.mockReturnValueOnce(preview);
    expect(publishApprovalOf({ root: '/w', unit: 'demo', author: 'a', source: 's' }, { previewOf })).toEqual({
      ok: true,
      preview,
    });
    expect(previewOf).toHaveBeenLastCalledWith('/w', 'demo', { author: 'a', source: 's' });
  });

  it('affectedUnitsOf：按模块 id → 该模块 + 与它共用依赖的模块；按依赖 id → 所有声明者；不认识的 → 空', () => {
    const demo = extensionNeedOf('demo');
    const manifests = [
      unitOf('a', { needs: [demo] }),
      unitOf('b', { needs: [demo] }),
      unitOf('c'),
    ];

    expect(affectedUnitsOf(manifests, { unit: 'a' })).toEqual(['a', 'b']);
    expect(affectedUnitsOf(manifests, { id: 'extension:demo' })).toEqual(['a', 'b']);
    expect(affectedUnitsOf([unitOf('a')], { id: 'extension:nope' })).toEqual([]);
    expect(affectedUnitsOf([unitOf('a')], { unit: 'nope' })).toEqual([]);
  });

  it('moduleDenyReasonOf：在模块清单或已装里就放行，否则点名可用项', () => {
    expect(moduleDenyReasonOf({ unit: 'demo', moduleIds: ['demo'], profileUnits: () => [] })).toBeUndefined();
    expect(moduleDenyReasonOf({ unit: 'demo', moduleIds: [], profileUnits: () => ['demo'] })).toBeUndefined();

    const profileUnits = vi.fn(() => [] as readonly string[]);
    expect(moduleDenyReasonOf({ unit: 'demo', moduleIds: ['demo'], profileUnits })).toBeUndefined();
    expect(profileUnits).not.toHaveBeenCalled();

    const reason = moduleDenyReasonOf({ unit: 'nope', moduleIds: ['demo'], profileUnits: () => [] });
    expect(reason).toContain('没有这个模块：nope');
    expect(reason).toContain('demo');
    expect(moduleDenyReasonOf({ unit: 'nope', moduleIds: [], profileUnits: () => [] })).toContain('（空）');
  });

  it('pluginDenyReasonOf：没有记录时列出已知插件；本地或无 registry 更新时拒绝；其余放行', () => {
    const entry = { home: '/h', package: '@a/x', installedAt: '2026-01-01' };
    const none = pluginDenyReasonOf({
      name: 'x',
      updating: false,
      entry: undefined,
      known: () => ['a', 'b'],
      registry: undefined,
    });
    expect(none).toContain('插件记录中没有「x」');
    expect(none).toContain('a、b');
    expect(
      pluginDenyReasonOf({ name: 'x', updating: false, entry: undefined, known: () => [], registry: undefined }),
    ).toContain('（空）');

    const known = vi.fn(() => [] as readonly string[]);
    expect(
      pluginDenyReasonOf({ name: 'x', updating: false, entry, known, registry: undefined }),
    ).toBeUndefined();
    expect(known).not.toHaveBeenCalled();

    expect(
      pluginDenyReasonOf({
        name: 'x',
        updating: true,
        entry: { ...entry, local: true },
        known: () => [],
        registry: undefined,
      }),
    ).toContain('从本地安装');
    expect(
      pluginDenyReasonOf({ name: 'x', updating: true, entry, known: () => [], registry: undefined }),
    ).toContain('没有可查询的新版本');
    expect(
      pluginDenyReasonOf({ name: 'x', updating: true, entry, known: () => [], registry: 'https://r' }),
    ).toBeUndefined();
    expect(
      pluginDenyReasonOf({
        name: 'x',
        updating: false,
        entry: { ...entry, local: true },
        known: () => [],
        registry: undefined,
      }),
    ).toBeUndefined();
  });

  it('recordUrlDenyReasonOf：找不到模块或没有目录就放行；跨域时给出提示', () => {
    const designOf = () => ({ reads: [{ read: 'https://example.com/api' }] });
    const units = [{ unit: 'demo', dir: '/d' }];

    expect(recordUrlDenyReasonOf({ unit: 'demo', url: 'https://example.com/a', units: [], designOf })).toBeUndefined();
    expect(
      recordUrlDenyReasonOf({ unit: 'demo', url: 'https://example.com/a', units: [{ unit: 'demo', dir: '' }], designOf }),
    ).toBeUndefined();
    expect(recordUrlDenyReasonOf({ unit: 'demo', url: 'https://example.com/a', units, designOf })).toBeUndefined();

    const foreign = recordUrlDenyReasonOf({
      unit: 'demo',
      url: 'https://other.com/a',
      units,
      designOf,
    });
    expect(foreign).toContain('不在同一个域');
  });
});
