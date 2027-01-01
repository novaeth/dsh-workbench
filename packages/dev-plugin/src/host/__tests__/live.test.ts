import { describe, expect, it } from 'vitest';
import { type ProvisionAction } from '@dsh-workbench/shared/host-internal/unit';
import { provisionActionSpecOf, provisionJournalTargetOf } from '@dsh-workbench/shared/host-internal/supply';
import { installedModule, world } from '@dsh-workbench/testkit';
import { liveIntentOf } from '../live';

interface ActionCase {
  readonly action: ProvisionAction;
  readonly body: Record<string, unknown>;
  readonly identifiers: Parameters<typeof provisionJournalTargetOf>[1];
  readonly flowAction?: string;
}

const CASES: readonly ActionCase[] = [
  { action: 'install', body: { unit: 'issues' }, identifiers: { unit: 'issues' } },
  {
    action: 'install-bundle',
    body: { spec: '@fixture/issues@0.2.0' },
    identifiers: { spec: '@fixture/issues@0.2.0' },
  },
  {
    action: 'install-version',
    body: { spec: '@fixture/issues@0.2.0' },
    identifiers: { spec: '@fixture/issues@0.2.0' },
    flowAction: 'install-version',
  },
  { action: 'update', body: { unit: 'issues' }, identifiers: { unit: 'issues' } },
  { action: 'update-bundle', body: { unit: 'issues' }, identifiers: { unit: 'issues' } },
  { action: 'remove-bundle', body: { name: 'issues' }, identifiers: { name: 'issues' } },
  { action: 'update-dependency', body: { id: 'lib:foo' }, identifiers: { id: 'lib:foo' } },
  { action: 'update-plugin', body: { name: '@p/x' }, identifiers: { name: '@p/x' } },
  { action: 'uninstall-plugin', body: { name: '@p/x' }, identifiers: { name: '@p/x' } },
  { action: 'update-workbench', body: {}, identifiers: {} },
  { action: 'migrate-workbench', body: {}, identifiers: {} },
  { action: 'uninstall', body: { unit: 'issues' }, identifiers: { unit: 'issues' } },
];

describe('夹具的市场动作意图查 shared 规格表', () => {
  it('每个动作的 verb / kind / landing / target 都由规格表给', () => {
    for (const one of CASES) {
      const spec = provisionActionSpecOf(one.action);
      expect(spec, one.action).toBeDefined();
      if (spec === undefined) continue;
      expect(liveIntentOf(world(), { action: one.action, ...one.body }), one.action).toMatchObject({
        action: one.flowAction ?? one.action,
        verb: spec.meta.verb,
        kind: spec.kindByVerb?.[spec.meta.verb] ?? spec.meta.kind,
        landing: spec.meta.landing,
        target: provisionJournalTargetOf(one.action, one.identifiers),
      });
    }
  });

  it('update-bundle 的 landing 是 roster', () => {
    expect(provisionActionSpecOf('update-bundle')?.meta.landing).toBe('roster');
    expect(liveIntentOf(world(), { action: 'update-bundle', unit: 'issues' })).toMatchObject({
      landing: 'roster',
      verb: 'update',
      kind: 'updating',
    });
  });

  it('install-version 已装：流程仍是 update，目标是 unit，verb 是 update-version', () => {
    const installed = world({ modules: [installedModule('issues', { pkg: '@fixture/issues' })] });
    expect(
      liveIntentOf(installed, { action: 'install-version', spec: '@fixture/issues@0.2.0' }),
    ).toMatchObject({
      action: 'update',
      target: 'unit:issues',
      unit: 'issues',
      verb: 'update-version',
      kind: 'updating',
      landing: 'version',
      version: '0.2.0',
    });
  });

  it('install-version 未装：目标是 spec，动词仍是 update-version', () => {
    expect(
      liveIntentOf(world(), { action: 'install-version', spec: '@fixture/issues@0.2.0' }),
    ).toMatchObject({
      action: 'install-version',
      target: 'spec:@fixture/issues@0.2.0',
      unit: 'issues',
      verb: 'update-version',
      kind: 'updating',
      landing: 'version',
      version: '0.2.0',
    });
  });

  it('请求里的 verb 覆盖生效，kindByVerb 跟着生效', () => {
    expect(liveIntentOf(world(), { action: 'install', unit: 'issues', verb: 'install-deps' })).toMatchObject({
      action: 'install',
      verb: 'install-deps',
      kind: 'installing-deps',
      landing: 'roster',
      target: 'unit:issues',
    });
    expect(liveIntentOf(world(), { action: 'install', unit: 'issues', verb: 'nonsense' })).toMatchObject({
      verb: 'install',
      kind: 'installing',
    });
  });

  it('夹具不支持的动作没有意图', () => {
    expect(liveIntentOf(world(), { action: 'dismiss-followup', id: 'f1' })).toBeUndefined();
    expect(liveIntentOf(world(), { action: 'cancel-install', requestId: 'r1' })).toBeUndefined();
    expect(liveIntentOf(world(), { action: 'nonsense' })).toBeUndefined();
  });
});
