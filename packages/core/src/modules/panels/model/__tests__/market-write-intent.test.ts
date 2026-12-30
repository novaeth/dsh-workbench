import { describe, expect, it } from 'vitest';
import { PROVISION_ACTIONS } from '@dsh-workbench/shared/host-internal/supply';
import { marketWriteIntentFor, marketWriteIntentOf, type MarketWriteIntentInput } from '../market-write/intent';

interface Case {
  readonly input: MarketWriteIntentInput;
  readonly target: string;
  readonly verb: string;
  readonly kind: string;
  readonly landing: string;
}

const CASES: readonly Case[] = [
  { input: { action: 'install', unit: 'a' }, target: 'unit:a', verb: 'install', kind: 'installing', landing: 'roster' },
  { input: { action: 'update', unit: 'a' }, target: 'unit:a', verb: 'update-deps', kind: 'updating-deps', landing: 'capability' },
  { input: { action: 'uninstall', unit: 'a' }, target: 'unit:a', verb: 'remove', kind: 'removing', landing: 'removal' },
  { input: { action: 'install-bundle', spec: '@a/b' }, target: 'spec:@a/b', verb: 'install', kind: 'installing', landing: 'roster' },
  { input: { action: 'install-bundle', unit: 'a' }, target: 'unit:a', verb: 'install', kind: 'installing', landing: 'roster' },
  { input: { action: 'install-version', spec: '@a/b@1' }, target: 'spec:@a/b@1', verb: 'update-version', kind: 'updating', landing: 'version' },
  { input: { action: 'update-bundle', unit: 'a' }, target: 'unit:a', verb: 'update', kind: 'updating', landing: 'roster' },
  { input: { action: 'remove-bundle', name: '@a/b' }, target: 'spec:@a/b', verb: 'remove', kind: 'removing', landing: 'removal' },
  { input: { action: 'cancel-install', requestId: 'r' }, target: 'unit:', verb: 'remove', kind: 'removing', landing: 'none' },
  { input: { action: 'update-dependency', id: 'lib:x' }, target: 'shared:lib:x', verb: 'update-deps', kind: 'updating-deps', landing: 'shared' },
  { input: { action: 'update-plugin', name: 'p' }, target: 'plugin:p', verb: 'update', kind: 'updating', landing: 'plugin' },
  { input: { action: 'uninstall-plugin', name: 'p' }, target: 'plugin:p', verb: 'remove', kind: 'removing', landing: 'removal' },
  { input: { action: 'update-workbench' }, target: 'workbench:self', verb: 'update-workbench', kind: 'updating', landing: 'workbench' },
  { input: { action: 'migrate-workbench' }, target: 'workbench:self', verb: 'migrate-workbench', kind: 'migrating', landing: 'migration' },
  { input: { action: 'dismiss-followup', id: 'x' }, target: 'followup:x', verb: 'dismiss-followup', kind: 'dismissing', landing: 'none' },
];

describe('市场写入意图', () => {
  it('每个 ProvisionAction 都有元数据', () => {
    for (const action of PROVISION_ACTIONS) {
      expect(() => marketWriteIntentOf({ action })).not.toThrow();
    }
  });

  it.each(CASES)('$input.action 自己派生 target / verb / kind / landing', (one) => {
    expect(marketWriteIntentOf(one.input)).toMatchObject({
      action: one.input.action,
      target: one.target,
      verb: one.verb,
      kind: one.kind,
      landing: one.landing,
    });
  });

  it('安装动作显式给 install-deps 时 kind 跟着变', () => {
    expect(marketWriteIntentOf({ action: 'install', unit: 'a', verb: 'install-deps' })).toMatchObject({
      verb: 'install-deps',
      kind: 'installing-deps',
      landing: 'roster',
    });
  });

  it('动作加一个值就走表里的目标字段，调用方不用再记 unit / spec / id / name', () => {
    expect(marketWriteIntentFor('install', 'a')).toMatchObject({
      action: 'install',
      target: 'unit:a',
      verb: 'install',
      kind: 'installing',
      landing: 'roster',
    });
    expect(marketWriteIntentFor('install-bundle', '@a/b')).toMatchObject({ target: 'spec:@a/b' });
    expect(marketWriteIntentFor('update-dependency', 'lib:x')).toMatchObject({ target: 'shared:lib:x' });
    expect(marketWriteIntentFor('update-plugin', 'p')).toMatchObject({ target: 'plugin:p' });
    expect(marketWriteIntentFor('update-workbench')).toMatchObject({ target: 'workbench:self' });
  });

  it('保留调用方给的 requestId / label / origin', () => {
    expect(
      marketWriteIntentOf({
        action: 'install-bundle',
        spec: '@a/b',
        requestId: 'req-1',
        label: 'A',
        origin: 'card',
      }),
    ).toEqual({
      action: 'install-bundle',
      target: 'spec:@a/b',
      verb: 'install',
      kind: 'installing',
      landing: 'roster',
      requestId: 'req-1',
      label: 'A',
      origin: 'card',
    });
  });
});
