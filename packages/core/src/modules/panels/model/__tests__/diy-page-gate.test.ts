import { describe, expect, it } from 'vitest';
import type { DebugState } from '@dsh-workbench/shared/host-internal/diy';
import type { PageHandshake, WorkbenchPage } from '../diy-browser/diy-browser';
import { pageGateOf, type PageGateFacts, type PageGateRefusal } from '../diy-browser/diy-page-gate';

const PAGE: WorkbenchPage = {
  ok: true,
  url: 'http://127.0.0.1:3081/',
  title: '工作台',
  where: '/w/x',
  board: '/w/x',
  open: true,
  shown: true,
};

const OTHER: WorkbenchPage = {
  ok: false,
  url: 'https://example.com/',
  title: '别的站',
  where: '',
  board: '',
  open: null,
  shown: false,
};

const HANDSHAKE: PageHandshake = { ok: true, bound: false, page: PAGE, reason: '' };

const HELD: DebugState = {
  phase: 'debugging',
  sessionId: 's1',
  workspacePath: '/w/x',
  title: '工坊',
  board: '/w/x',
  unit: 'demo',
  name: 'demo',
  startedAt: 0,
  at: 0,
};

function held(over: Partial<DebugState> = {}): DebugState {
  return { ...HELD, ...over };
}

function handshake(over: Partial<PageHandshake> = {}): PageHandshake {
  return { ...HANDSHAKE, ...over };
}

function facts(over: Partial<PageGateFacts> = {}): PageGateFacts {
  return {
    options: {},
    pageDebug: true,
    bridge: true,
    held: null,
    sessionId: 's1',
    unit: 'demo',
    pool: ['demo'],
    title: '工坊',
    ...over,
  };
}

function refused(over: Partial<PageGateFacts>): { code: PageGateRefusal; text: string } {
  const result = pageGateOf(facts(over));
  if (result.verdict !== 'refuse') throw new Error(`expected refuse for ${result.code}`);
  return { code: result.code, text: result.text };
}

describe('pageGateOf：按一条顺序裁决', () => {
  it('★ 早退顺序：单元 → 桥 → 约定/桌面 → 占用 → 暂停', () => {
    expect(refused({ unit: '', pool: [] }).code).toBe('unit-required');
    expect(refused({ unit: '', pool: [] }).text).toContain('要一个 unit');
    expect(refused({ unit: '', options: { requireUnit: false }, bridge: false }).code).toBe('no-bridge');
    expect(refused({}).code).toBe('no-pact');
    expect(refused({ pageDebug: false }).code).toBe('desktop');
    expect(refused({ held: held({ sessionId: 's9', phase: 'paused' }) }).code).toBe('foreign-pact');
    expect(refused({ held: held({ phase: 'paused' }) }).code).toBe('paused');
    expect(refused({ options: { requirePact: false }, bridge: false }).code).toBe('no-bridge');
  });

  it('★ 没有握手事实时只判早退，允许去 bind', () => {
    expect(pageGateOf(facts({ held: held() }))).toEqual({
      verdict: 'allow',
      code: 'allow',
      text: undefined,
    });
  });

  it('★ 握手后：桌面 → 连不上 → 不是工作台 → 离板 → 板闸', () => {
    const desktop = refused({
      pageDebug: false,
      options: { requirePact: false },
      handshake: handshake({ ok: false, bound: false, page: OTHER }),
    });
    expect(desktop.code).toBe('desktop');
    expect(desktop.text).toContain('https://example.com/');

    const connect = refused({
      options: { requirePact: false },
      handshake: handshake({ ok: false, bound: false, reason: '超时' }),
    });
    expect(connect.code).toBe('connect-failed');
    expect(connect.text).toContain('超时');
    expect(connect.text).toContain('doctor');

    const notWorkbench = refused({
      options: { requirePact: false },
      handshake: handshake({ ok: false, bound: true, page: OTHER }),
    });
    expect(notWorkbench.code).toBe('not-workbench');
    expect(notWorkbench.text).toContain('不是工作台');

    const offBoard = refused({
      held: held(),
      handshake: HANDSHAKE,
      board: 'hidden',
      situation: 'panel-closed',
    });
    expect(offBoard.code).toBe('off-board');
    expect(offBoard.text).toContain('工作台看板未显示在页面上');

    const boardGate = refused({
      options: { requirePact: false },
      handshake: HANDSHAKE,
      board: 'other',
      situation: 'off-workspace',
    });
    expect(boardGate.code).toBe('board-gate');
    expect(boardGate.text).toContain('不在「工坊」');
    expect(boardGate.text).toContain('/w/x');
    expect(boardGate.text).toContain('demo 的模块界面');
  });

  it('★ 开关松开对应的闸：requireWorkbench 只松桌面与不是工作台，requireBoard 只松板闸，约定仍管离板', () => {
    const looseConnect = refused({
      options: { requirePact: false, requireWorkbench: false },
      handshake: handshake({ ok: false, bound: false, reason: '没有标签' }),
    });
    expect(looseConnect.code).toBe('connect-failed');

    expect(
      pageGateOf(
        facts({
          options: { requirePact: false, requireWorkbench: false },
          handshake: handshake({ ok: false, bound: true, page: OTHER }),
          board: 'unknown',
        }),
      ).verdict,
    ).toBe('allow');

    expect(
      pageGateOf(
        facts({
          options: { requirePact: false, requireBoard: false },
          handshake: HANDSHAKE,
          board: 'other',
          situation: 'off-workspace',
        }),
      ).verdict,
    ).toBe('allow');

    expect(
      refused({
        options: { requireBoard: false },
        held: held(),
        handshake: HANDSHAKE,
        board: 'hidden',
        situation: 'panel-closed',
      }).code,
    ).toBe('off-board');
  });

  it('★ 全部通过 ⇒ allow', () => {
    expect(
      pageGateOf(facts({ held: held(), handshake: HANDSHAKE, board: 'workshop' })),
    ).toEqual({ verdict: 'allow', code: 'allow', text: undefined });
  });
});
