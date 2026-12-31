import { describe, expect, it } from 'vitest';
import type { ApiResponse } from '@dsh-workbench/shared';
import type {
  BundleInspectionAccepted,
  BundleInspectionPayload,
} from '@dsh-workbench/shared/contract/protocol/bundle-install';
import { createAddModuleSession } from '../add/add-module-session';
import { inspectOutcomeOf } from '../add/add-module-session-support';
import { addModuleHarness, deferred } from './add-module-session-harness';

const ACCEPTED: BundleInspectionAccepted = {
  status: 'accepted',
  kind: 'registry',
  name: '@a/m',
  version: '1.0.0',
  bundle: null,
  registry: 'https://registry.npmjs.org/',
};

async function flush(): Promise<void> {
  for (let turn = 0; turn < 12; turn += 1) await Promise.resolve();
}

function accepted(inspection: BundleInspectionAccepted | { status: 'plugin'; pkg: string; registry: string }): ApiResponse<BundleInspectionPayload> {
  return { ok: true, inspection } as ApiResponse<BundleInspectionPayload>;
}

describe('添加模块：预检的有界行为（session interface）', () => {
  it('★ 挂起 20s 折成超时失败', async () => {
    const pending = new Promise<ApiResponse<BundleInspectionPayload>>(() => undefined);
    const h = addModuleHarness({ readInspection: () => pending });
    const session = createAddModuleSession(h.deps);
    session.setSpec('@a/m');
    session.check();

    h.clock.advance(19_999);
    expect(session.snapshot().phase).toBe('inspecting');
    h.clock.advance(1);
    await flush();
    expect(session.snapshot().failure).toBe('inspection timeout');
    expect(session.snapshot().phase).toBe('idle');
    expect(h.clock.pending()).toBe(0);
  });

  it('★ 网络 reject 折成失败消息，清掉超时定时器', async () => {
    const inspection = deferred<ApiResponse<BundleInspectionPayload>>();
    const h = addModuleHarness({ readInspection: () => inspection.promise });
    const session = createAddModuleSession(h.deps);
    session.setSpec('@a/m');
    session.check();

    inspection.reject(new Error('offline'));
    await flush();
    expect(session.snapshot().failure).toBe('inspection failed');
    h.clock.advance(500);
    expect(session.snapshot().phase).toBe('idle');
    expect(h.clock.pending()).toBe(0);
  });

  it('宿主 ok:false 折成失败并留下宿主原话', async () => {
    const h = addModuleHarness({
      readInspection: () =>
        Promise.resolve<ApiResponse<BundleInspectionPayload>>({
          ok: false,
          error: { code: 'inspect', message: '宿主不认这个 spec' },
        }),
    });
    const session = createAddModuleSession(h.deps);
    session.setSpec('@a/m');
    session.check();
    await flush();
    h.clock.advance(500);
    expect(session.snapshot().failure).toBe('宿主不认这个 spec');
    expect(session.snapshot().phase).toBe('idle');
  });

  it('正常认下来 / 拒掉：结果原样带着', async () => {
    const acceptedH = addModuleHarness({ readInspection: () => Promise.resolve(accepted(ACCEPTED)) });
    const acceptedSession = createAddModuleSession(acceptedH.deps);
    acceptedSession.setSpec('@a/m');
    acceptedSession.check();
    await flush();
    expect(acceptedSession.snapshot().preview?.name).toBe('@a/m');

    const refusedH = addModuleHarness({
      readInspection: () =>
        Promise.resolve<ApiResponse<BundleInspectionPayload>>({
          ok: true,
          inspection: { status: 'refused', problem: 'not-found', reason: '没这个包' },
        }),
    });
    const refusedSession = createAddModuleSession(refusedH.deps);
    refusedSession.setSpec('@a/m');
    refusedSession.check();
    await flush();
    expect(refusedSession.snapshot().problem).toEqual({
      problem: 'not-found',
      reason: '没这个包',
    });
  });
});

describe('添加模块：读票结果到预览态的唯一映射', () => {
  const texts = { inspectTimeout: 'inspection timeout', inspectFailed: 'inspection failed' };

  it('★ 五档：超时 / 取消 / 失败 / 拒绝 / 接受', () => {
    expect(inspectOutcomeOf({ kind: 'aborted', timedOut: true, message: 'x' }, texts)).toEqual({
      kind: 'failure',
      message: 'inspection timeout',
    });
    expect(inspectOutcomeOf({ kind: 'aborted', timedOut: false, message: 'x' }, texts)).toEqual({
      kind: 'cancelled',
    });
    expect(inspectOutcomeOf({ kind: 'error', error: { code: 'inspect', message: 'bad' } }, texts)).toEqual({
      kind: 'failure',
      message: 'bad',
    });
    expect(inspectOutcomeOf({ kind: 'empty' }, texts)).toEqual({
      kind: 'failure',
      message: 'inspection failed',
    });
    expect(
      inspectOutcomeOf(
        { kind: 'ok', value: { inspection: { status: 'refused', problem: 'not-found', reason: 'missing' } } },
        texts,
      ),
    ).toEqual({ kind: 'problem', problem: { problem: 'not-found', reason: 'missing' } });
    expect(inspectOutcomeOf({ kind: 'ok', value: { inspection: ACCEPTED } }, texts)).toEqual({
      kind: 'inspection',
      inspection: ACCEPTED,
    });
  });
});
