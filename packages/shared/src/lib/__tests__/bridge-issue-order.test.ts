import { describe, expect, it } from 'vitest';
import {
  BRIDGE_ISSUE_ORDER,
  bridgeIssuesInOrder,
  primaryBridgeIssueOf,
  type BridgeIssue,
} from '../bridge/bridge-issue-order';

const ALL: readonly BridgeIssue[] = [
  'daemon',
  'daemon-stale',
  'extension',
  'extension-incompatible',
  'profile',
  'profile-stale',
  'unknown',
];

describe('BRIDGE_ISSUE_ORDER', () => {
  it('唯一全序：daemon-stale → daemon → extension-incompatible → extension → profile → profile-stale → unknown', () => {
    expect(BRIDGE_ISSUE_ORDER).toEqual([
      'daemon-stale',
      'daemon',
      'extension-incompatible',
      'extension',
      'profile',
      'profile-stale',
      'unknown',
    ]);
  });
});

describe('bridgeIssuesInOrder', () => {
  it('按全序排序、去重、丢掉不认识的串', () => {
    expect(bridgeIssuesInOrder(ALL)).toEqual([...BRIDGE_ISSUE_ORDER]);
    expect(bridgeIssuesInOrder(['profile', 'daemon'])).toEqual(['daemon', 'profile']);
    expect(bridgeIssuesInOrder(['unknown', 'profile-stale', 'extension'])).toEqual([
      'extension',
      'profile-stale',
      'unknown',
    ]);
    expect(bridgeIssuesInOrder(['daemon', 'daemon'])).toEqual(['daemon']);
    expect(bridgeIssuesInOrder(new Set(['profile', 'daemon-stale']))).toEqual(['daemon-stale', 'profile']);
    expect(bridgeIssuesInOrder(['mystery', 'daemon'])).toEqual(['daemon']);
    expect(bridgeIssuesInOrder([])).toEqual([]);
  });

  it('任意两两组合都按全序排，不丢不重', () => {
    for (const first of ALL) {
      for (const second of ALL) {
        if (first === second) continue;
        const out = bridgeIssuesInOrder([second, first]);
        expect(out).toHaveLength(2);
        expect(BRIDGE_ISSUE_ORDER.indexOf(out[0] as BridgeIssue)).toBeLessThan(
          BRIDGE_ISSUE_ORDER.indexOf(out[1] as BridgeIssue),
        );
      }
    }
  });
});

describe('primaryBridgeIssueOf', () => {
  it('取全序最靠前的那个；空数组 undefined；认不出的回第一个', () => {
    expect(primaryBridgeIssueOf([])).toBeUndefined();
    expect(primaryBridgeIssueOf(['profile', 'daemon'])).toBe('daemon');
    expect(primaryBridgeIssueOf(['profile-stale', 'profile'])).toBe('profile');
    expect(primaryBridgeIssueOf(['extension', 'extension-incompatible'])).toBe('extension-incompatible');
    expect(primaryBridgeIssueOf(['unknown', 'profile'])).toBe('profile');
    expect(primaryBridgeIssueOf(['unknown'])).toBe('unknown');
    expect(primaryBridgeIssueOf(['mystery'])).toBe('mystery');
    expect(primaryBridgeIssueOf(['mystery', 'daemon'])).toBe('daemon');
  });

  it('每个 issue 单独出现时就是它自己', () => {
    for (const one of ALL) expect(primaryBridgeIssueOf([one])).toBe(one);
  });
});
