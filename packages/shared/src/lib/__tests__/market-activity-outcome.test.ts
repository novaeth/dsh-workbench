import { describe, expect, it } from 'vitest';
import { activityOutcomeOf, isTerminalActivityStatus } from '../market-activity-outcome.js';

describe('activityOutcomeOf', () => {
  it('module / plugin / dependency / package 按 result 归一 installed / removed', () => {
    expect(
      activityOutcomeOf({
        target: 'unit:@a/widget',
        result: 'installed',
        status: 'succeeded',
        kind: 'updating',
        version: '1.2.0',
      }),
    ).toEqual({ kind: 'module', unit: '@a/widget', state: 'installed', version: '1.2.0' });
    expect(activityOutcomeOf({ target: 'unit:@a/widget', result: 'removed', status: 'succeeded' })).toEqual({
      kind: 'module',
      unit: '@a/widget',
      state: 'removed',
    });
    expect(activityOutcomeOf({ target: 'plugin:opencli-x', result: 'installed', status: 'succeeded' })).toEqual({
      kind: 'plugin',
      pkg: 'opencli-x',
      state: 'installed',
    });
    expect(activityOutcomeOf({ target: 'shared:lib:x', result: 'removed', status: 'succeeded' })).toEqual({
      kind: 'dependency',
      id: 'lib:x',
      state: 'installed',
    });
  });

  it('spec 目标拆出包名（@scope/pkg@1.2.3 → @scope/pkg）', () => {
    expect(
      activityOutcomeOf({ target: 'spec:@scope/pkg@1.2.3', result: 'installed', status: 'succeeded' }),
    ).toEqual({ kind: 'package', pkg: '@scope/pkg', state: 'installed' });
    expect(activityOutcomeOf({ target: 'spec:plain', result: 'removed', status: 'succeeded' })).toEqual({
      kind: 'package',
      pkg: 'plain',
      state: 'removed',
    });
  });

  it('workbench 只有 succeeded 才是 ok；migrating / dismissing 独立成 outcome', () => {
    expect(
      activityOutcomeOf({ target: 'workbench:self', result: 'installed', status: 'succeeded', version: '1.0.0' }),
    ).toEqual({ kind: 'workbench', state: 'ok', version: '1.0.0' });
    expect(
      activityOutcomeOf({ target: 'workbench:self', result: 'installed', status: 'failed' }),
    ).toBeUndefined();
    expect(activityOutcomeOf({ target: 'workbench:self', kind: 'migrating', status: 'working' })).toEqual({
      kind: 'migrate',
    });
    expect(activityOutcomeOf({ target: 'unit:x', kind: 'dismissing', status: 'working' })).toEqual({
      kind: 'dismiss',
    });
    expect(activityOutcomeOf({ target: 'unit:x', result: 'installed', status: 'working' })).toBeUndefined();
  });

  it('终态集合来自 shared TERMINAL_STATUSES', () => {
    expect(isTerminalActivityStatus('succeeded')).toBe(true);
    expect(isTerminalActivityStatus('overridden')).toBe(true);
    expect(isTerminalActivityStatus('unconfirmed')).toBe(true);
    expect(isTerminalActivityStatus('working')).toBe(false);
    expect(isTerminalActivityStatus('awaiting-landing')).toBe(false);
  });
});
