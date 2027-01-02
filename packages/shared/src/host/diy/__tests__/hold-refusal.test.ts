import { describe, expect, expectTypeOf, it } from 'vitest';
import type { DebugState } from '../diy-debug.js';
import type { RecordState } from '../diy-record.js';
import {
  type HoldBusy,
  type HoldMiss,
  debugRefusalOf,
  holdAccessRefusalOf,
  holdBeginRefusalOf,
  recordRefusalOf,
} from '../hold-refusal.js';
import type { HoldBusy as HoldBusyPublic, HoldCode, HoldMiss as HoldMissPublic } from '../hold.js';

function debug(overrides: Partial<DebugState> = {}): DebugState {
  return {
    phase: 'debugging',
    sessionId: 's1',
    workspacePath: '/w',
    title: '演示',
    board: '/w',
    unit: 'demo',
    name: 'demo',
    startedAt: 1000,
    at: 1000,
    ...overrides,
  };
}

function record(overrides: Partial<RecordState> = {}): RecordState {
  return {
    phase: 'armed',
    sessionId: 's1',
    workspace: '/w',
    unit: 'demo',
    name: 'demo',
    url: 'https://example.com',
    title: '演示',
    action: '发布',
    expect: null,
    captureFile: '/w/rec.jsonl',
    startedAt: 1000,
    t0: null,
    t1: null,
    shotsSeen: 0,
    at: 1000,
    ...overrides,
  };
}

describe('hold refusal：持有与访问的拒绝码只由这里判定', () => {
  it('begin：没有约定放行；同会话 already-held；别的会话 held-by-other', () => {
    expect(holdBeginRefusalOf(null, 's1')).toBeNull();
    expect(holdBeginRefusalOf({ sessionId: 's1' }, 's1')).toBe('already-held');
    expect(holdBeginRefusalOf({ sessionId: 's1' }, 's2')).toBe('held-by-other');
  });

  it('access：没有约定 none；同会话放行；别的会话 not-owner', () => {
    expect(holdAccessRefusalOf(null, 's1')).toBe('none');
    expect(holdAccessRefusalOf({ sessionId: 's1' }, 's1')).toBeNull();
    expect(holdAccessRefusalOf({ sessionId: 's1' }, 's2')).toBe('not-owner');
  });
});

describe('debug refusal：start 先判持有，其余动作先判访问，再判相位', () => {
  it('start 沿用 begin 的三态', () => {
    expect(debugRefusalOf(null, 'start', 's1')).toBeNull();
    expect(debugRefusalOf(debug(), 'start', 's1')).toBe('already-held');
    expect(debugRefusalOf(debug(), 'start', 's2')).toBe('held-by-other');
  });

  it('没有约定时 pause / resume / stop 都是 none', () => {
    expect(debugRefusalOf(null, 'pause', 's1')).toBe('none');
    expect(debugRefusalOf(null, 'resume', 's1')).toBe('none');
    expect(debugRefusalOf(null, 'stop', 's1')).toBe('none');
  });

  it('别的会话拥有约定时是 not-owner，先于相位判断', () => {
    for (const phase of ['debugging', 'paused'] as const) {
      const held = debug({ phase });
      expect(debugRefusalOf(held, 'pause', 's2')).toBe('not-owner');
      expect(debugRefusalOf(held, 'resume', 's2')).toBe('not-owner');
      expect(debugRefusalOf(held, 'stop', 's2')).toBe('not-owner');
    }
  });

  it('pause 在暂停态 already-paused；resume 在调试中 already-debugging；stop 没有相位拒绝', () => {
    expect(debugRefusalOf(debug({ phase: 'paused' }), 'pause', 's1')).toBe('already-paused');
    expect(debugRefusalOf(debug({ phase: 'paused' }), 'resume', 's1')).toBeNull();
    expect(debugRefusalOf(debug({ phase: 'paused' }), 'stop', 's1')).toBeNull();
    expect(debugRefusalOf(debug({ phase: 'debugging' }), 'pause', 's1')).toBeNull();
    expect(debugRefusalOf(debug({ phase: 'debugging' }), 'resume', 's1')).toBe('already-debugging');
    expect(debugRefusalOf(debug({ phase: 'debugging' }), 'stop', 's1')).toBeNull();
  });
});

describe('record refusal：start 对 finished 放行；其余动作先判访问再判相位', () => {
  it('start：没有约定或 finished 放行；armed / recording 按会话给出 already-held / held-by-other', () => {
    expect(recordRefusalOf(null, 'start', 's1')).toBeNull();
    expect(recordRefusalOf(record({ phase: 'finished' }), 'start', 's1')).toBeNull();
    expect(recordRefusalOf(record({ phase: 'finished' }), 'start', 's2')).toBeNull();
    for (const phase of ['armed', 'recording'] as const) {
      expect(recordRefusalOf(record({ phase }), 'start', 's1')).toBe('already-held');
      expect(recordRefusalOf(record({ phase }), 'start', 's2')).toBe('held-by-other');
    }
  });

  it('read / stop：没有约定 none；别的会话 not-owner；同会话放行（含 finished）', () => {
    expect(recordRefusalOf(null, 'read', 's1')).toBe('none');
    expect(recordRefusalOf(null, 'stop', 's1')).toBe('none');
    for (const phase of ['armed', 'recording', 'finished'] as const) {
      const held = record({ phase });
      expect(recordRefusalOf(held, 'read', 's1')).toBeNull();
      expect(recordRefusalOf(held, 'read', 's2')).toBe('not-owner');
      expect(recordRefusalOf(held, 'stop', 's1')).toBeNull();
      expect(recordRefusalOf(held, 'stop', 's2')).toBe('not-owner');
    }
  });

  it('started：先会话，再 already-recording / not-armed', () => {
    expect(recordRefusalOf(null, 'started', 's1')).toBe('none');
    expect(recordRefusalOf(record({ phase: 'armed' }), 'started', 's1')).toBeNull();
    expect(recordRefusalOf(record({ phase: 'recording' }), 'started', 's1')).toBe('already-recording');
    expect(recordRefusalOf(record({ phase: 'finished' }), 'started', 's1')).toBe('not-armed');
    expect(recordRefusalOf(record({ phase: 'recording' }), 'started', 's2')).toBe('not-owner');
  });

  it('finished：先会话，再 not-recording', () => {
    expect(recordRefusalOf(null, 'finished', 's1')).toBe('none');
    expect(recordRefusalOf(record({ phase: 'recording' }), 'finished', 's1')).toBeNull();
    expect(recordRefusalOf(record({ phase: 'armed' }), 'finished', 's1')).toBe('not-recording');
    expect(recordRefusalOf(record({ phase: 'finished' }), 'finished', 's1')).toBe('not-recording');
    expect(recordRefusalOf(record({ phase: 'armed' }), 'finished', 's2')).toBe('not-owner');
  });
});

describe('hold 拒绝码：低层 hold-refusal 是唯一 owner，hold 只转出', () => {
  it('HoldBusy / HoldMiss 与 hold.ts 的公开名同型，HoldCode 是两者之并', () => {
    expectTypeOf<HoldBusyPublic>().toEqualTypeOf<HoldBusy>();
    expectTypeOf<HoldMissPublic>().toEqualTypeOf<HoldMiss>();
    expectTypeOf<HoldCode>().toEqualTypeOf<HoldMiss | HoldBusy>();
  });
});
