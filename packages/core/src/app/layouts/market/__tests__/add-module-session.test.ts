import { flushTicks } from '@dsh-workbench/shared/testing';
import { describe, expect, it } from 'vitest';
import { MIN_BUSY_MS } from '@dsh-workbench/shared';
import type { ApiResponse, WriteOutcome } from '@dsh-workbench/shared';
import type {
  BundleInspectionAccepted,
  BundleInspectionPayload,
  BundleInspectionPlugin,
  BundleInstallPayload,
} from '@dsh-workbench/shared/contract/protocol/bundle-install';
import { createAddModuleSession } from '../add/add-module-session';
import { addModuleFlowViewOf } from '../add/add-module-flow';
import { addModuleHarness, deferred } from './add-module-session-harness';

function accept(inspection: BundleInspectionAccepted): ApiResponse<BundleInspectionPayload> {
  return { ok: true, inspection };
}

const ACCEPTED: BundleInspectionAccepted = {
  status: 'accepted',
  kind: 'registry',
  name: 'Fresh Name',
  version: '1.0.0',
  description: 'fresh description',
  bundle: null,
  registry: 'https://registry.npmjs.org/',
  origins: ['registry.npmjs.org'],
};

const INSTALLED: BundleInstallPayload = {
  change: {
    application: 'applied',
    stage: 'install',
    changed: true,
    target: '@a/m',
  },
  module: { kind: 'module', pkg: '@a/m', unit: 'm', version: '1.0.0' },
  supply: { state: 'installed' },
};

const PARTIAL_INSTALLED: BundleInstallPayload = {
  ...INSTALLED,
  supply: {
    state: 'failed',
    reason: '命令失败（退出码 1）：pnpm add --dir /w/libs opencli-workflow',
    need: { kind: 'lib', name: 'opencli-workflow' },
    remaining: [{ kind: 'extension', name: 'demo' }],
    cause: 'command-failed',
  },
};
function sessionWith(overrides: Parameters<typeof addModuleHarness>[0] = {}) {
  const harness = addModuleHarness(overrides);
  const session = createAddModuleSession(harness.deps);
  return { harness, session };
}

describe('add-module session：快照与启动', () => {
  it('★ 初始快照按 preset 与偏好给出，start 只读一次 registry 并只自动预检一次', async () => {
    const inspection = deferred<ApiResponse<BundleInspectionPayload>>();
    const h = addModuleHarness({
      preset: { spec: '@a/m' },
      readInspection: () => inspection.promise,
    });
    const session = createAddModuleSession(h.deps);

    expect(session.snapshot()).toMatchObject({
      spec: '@a/m',
      phase: 'idle',
      failure: null,
      preview: null,
      requestId: null,
      removing: false,
      cancelling: false,
      task: null,
    });
    expect(session.snapshot().choices.some((one) => one.choice.kind === 'custom')).toBe(true);

    session.start();
    session.start();
    expect(h.calls.registries).toBe(1);
    expect(h.clock.pending()).toBe(1);
    h.clock.advance(0);
    expect(h.calls.inspections).toEqual([{ spec: '@a/m', registry: undefined }]);
    await flushTicks();
    expect(session.snapshot().phase).toBe('inspecting');

    inspection.resolve({ ok: true, inspection: ACCEPTED });
    await flushTicks();
    expect(session.snapshot().preview?.name).toBe('Fresh Name');
    expect(session.snapshot().phase).toBe('inspecting');

    h.clock.advance(499);
    expect(session.snapshot().phase).toBe('inspecting');
    h.clock.advance(1);
    expect(session.snapshot().phase).toBe('preview');
  });

  it('★ 订阅只在快照真的变化时通知', () => {
    const { session } = sessionWith();
    let hits = 0;
    const off = session.subscribe(() => {
      hits += 1;
    });

    session.setSpec('@a/m');
    expect(hits).toBe(1);
    session.setSpec('@a/m');
    expect(hits).toBe(1);
    session.toggleGuide();
    expect(hits).toBe(2);
    off();
    session.toggleGuide();
    expect(hits).toBe(2);
  });

  it('registry 选项读回后 reconcile 已选 url，偏好写回走注入的 registryPrefs', async () => {
    const writes: string[] = [];
    const { session, harness } = sessionWith({
      readRegistries: () =>
        Promise.resolve({
          ok: true,
          available: true,
          registries: {
            registry: 'https://gone.example/',
            fallbackRegistries: [],
            resolved: null,
          },
        }),
      registryPrefs: {
        read: () => ({ choice: { kind: 'url', value: 'https://gone.example/' }, custom: '' }),
        writeChoice: (choice) => writes.push(`choice:${choice.kind}:${choice.value}`),
        writeCustom: (value) => writes.push(`custom:${value}`),
      },
    });

    session.start();
    await flushTicks();
    expect(session.snapshot().choice).toEqual({ kind: 'url', value: 'https://gone.example/' });
    expect(harness.calls.registries).toBe(1);

    session.setChoice({ kind: 'custom', value: '' });
    session.setCustom('https://npm.example/');
    expect(session.snapshot().choice).toEqual({ kind: 'custom', value: '' });
    expect(session.snapshot().custom).toBe('https://npm.example/');
    expect(writes).toEqual(['choice:custom:', 'custom:https://npm.example/']);
  });
});

describe('add-module session：预检', () => {
  it('★ 20s 挂起折成超时失败，phase 回 idle 并按注入文案显示', async () => {
    const pending = new Promise<ApiResponse<BundleInspectionPayload>>(() => undefined);
    const { session, harness } = sessionWith({ readInspection: () => pending });
    session.setSpec('@a/m');
    session.check();
    expect(session.snapshot().phase).toBe('inspecting');

    harness.clock.advance(19_999);
    expect(session.snapshot().phase).toBe('inspecting');
    harness.clock.advance(1);
    await flushTicks();

    expect(session.snapshot().failure).toBe('inspection timeout');
    expect(session.snapshot().phase).toBe('idle');
    expect(harness.clock.pending()).toBe(0);
  });

  it('★ 网络 reject 归为失败消息而不是超时', async () => {
    const inspection = deferred<ApiResponse<BundleInspectionPayload>>();
    const { session, harness } = sessionWith({ readInspection: () => inspection.promise });
    session.setSpec('@a/m');
    session.check();
    inspection.reject(new Error('offline'));
    await flushTicks();

    expect(session.snapshot().failure).toBe('inspection failed');
    expect(session.snapshot().phase).toBe('inspecting');
    harness.clock.advance(500);
    expect(session.snapshot().phase).toBe('idle');
    expect(harness.clock.pending()).toBe(0);
  });

  it('宿主 ok:false 留宿主原话，refused 走 problem，accepted 回 preview', async () => {
    const hostNo = sessionWith({
      readInspection: () =>
        Promise.resolve<ApiResponse<BundleInspectionPayload>>({
          ok: false,
          error: { code: 'inspect', message: 'host refused' },
        }),
    });
    hostNo.session.setSpec('@a/m');
    hostNo.session.check();
    await flushTicks();
    expect(hostNo.session.snapshot().failure).toBe('host refused');
    hostNo.harness.clock.advance(500);
    expect(hostNo.session.snapshot().phase).toBe('idle');

    const refused = sessionWith({
      readInspection: () =>
        Promise.resolve<ApiResponse<BundleInspectionPayload>>({
          ok: true,
          inspection: { status: 'refused', problem: 'not-found', reason: 'missing' },
        }),
    });
    refused.session.setSpec('@a/m');
    refused.session.check();
    await flushTicks();
    expect(refused.session.snapshot().problem).toEqual({ problem: 'not-found', reason: 'missing' });
    refused.harness.clock.advance(500);
    expect(refused.session.snapshot().phase).toBe('idle');

    const accepted = sessionWith({ readInspection: () => Promise.resolve(accept(ACCEPTED)) });
    accepted.session.setSpec('@a/m');
    accepted.session.check();
    await flushTicks();
    expect(accepted.session.snapshot().preview?.name).toBe('Fresh Name');
    accepted.harness.clock.advance(500);
    expect(accepted.session.snapshot().phase).toBe('preview');
  });

  it('★ edit 作废在飞预检并清字段回 idle，晚到的结果不再改快照', async () => {
    const inspection = deferred<ApiResponse<BundleInspectionPayload>>();
    const { session, harness } = sessionWith({ readInspection: () => inspection.promise });
    session.setSpec('@a/m');
    session.check();
    session.edit();
    harness.clock.advance(500);
    expect(session.snapshot().phase).toBe('idle');

    inspection.resolve(accept(ACCEPTED));
    await flushTicks();
    expect(session.snapshot().preview).toBeNull();
    expect(session.snapshot().failure).toBeNull();
    expect(harness.clock.pending()).toBe(0);
  });

  it('★ 取消在飞预检后旧结果晚到不改快照，只认最新一次预检', async () => {
    const first = deferred<ApiResponse<BundleInspectionPayload>>();
    const second = deferred<ApiResponse<BundleInspectionPayload>>();
    let reads = 0;
    const { session, harness } = sessionWith({
      readInspection: () => {
        reads += 1;
        return reads === 1 ? first.promise : second.promise;
      },
    });
    session.setSpec('@a/m');
    session.check();
    session.check();
    first.resolve(accept(ACCEPTED));
    await flushTicks();
    expect(session.snapshot().preview).toBeNull();
    expect(session.snapshot().failure).toBeNull();
    expect(harness.clock.pending()).toBe(1);

    second.reject(new Error('offline'));
    await flushTicks();
    expect(session.snapshot().failure).toBe('inspection failed');
    harness.clock.advance(500);
    expect(session.snapshot().phase).toBe('idle');
  });
});

describe('add-module session：安装、台账与回调', () => {
  it('★ 成功安装走 begin → write → settle，丢弃 applied unit 能力结论并调 onInstalled', async () => {
    const write = deferred<WriteOutcome<unknown>>();
    const h = addModuleHarness({
      preset: { spec: '@a/m', name: 'Preset Name', registry: 'https://r.example/' },
      readInspection: () => Promise.resolve(accept(ACCEPTED)),
      write: () => write.promise,
    });
    const session = createAddModuleSession(h.deps);
    session.check();
    await flushTicks();
    h.clock.advance(500);

    session.install();
    expect(h.begun).toHaveLength(1);
    expect(h.begun[0]).toMatchObject({
      requestId: 'req-1',
      spec: '@a/m',
      name: 'Preset Name',
      registry: 'https://r.example/',
      doneText: 'panels.market.add.taskDoneToast:name=Preset Name',
      failedText: 'panels.market.add.taskFailedToast:name=Preset Name',
      viewDoneText: 'panels.market.toastModuleInstalled',
    });
    expect(h.writes[0]).toMatchObject({
      action: 'install-bundle',
      spec: '@a/m',
      registry: 'https://r.example/',
      requestId: 'req-1',
      verb: 'install',
      label: 'Preset Name',
    });
    expect(session.snapshot()).toMatchObject({
      requestId: 'req-1',
      failure: null,
      phase: 'preview',
      task: { requestId: 'req-1', spec: '@a/m', phase: 'installing', outcome: null, actionFailure: null },
    });

    write.resolve({ ok: true, value: INSTALLED });
    await flushTicks();
    expect(h.settled).toHaveLength(1);
    expect(h.settled[0]).toMatchObject({
      requestId: 'req-1',
      outcome: { change: INSTALLED.change, module: INSTALLED.module, supply: INSTALLED.supply },
    });
    expect(h.dropped).toEqual(['m']);
    expect(h.installed).toEqual([undefined]);
  });

  it('★ 模块装上了但必需依赖失败 → 部分成功视图给重试依赖；重试发 unit 级 install，成功原地翻成功', async () => {
    const retry = deferred<WriteOutcome<unknown>>();
    let call = 0;
    const h = addModuleHarness({
      readInspection: () => Promise.resolve(accept(ACCEPTED)),
      write: () => {
        call += 1;
        if (call === 1) return Promise.resolve({ ok: true, value: PARTIAL_INSTALLED });
        return retry.promise;
      },
    });
    const session = createAddModuleSession(h.deps);
    session.start();
    session.setSpec('@a/m');
    session.check();
    await flushTicks();
    h.clock.advance(500);
    session.install();
    await flushTicks();

    const partialView = addModuleFlowViewOf({
      taskPhase: session.snapshot().task?.phase ?? 'settled',
      outcome: session.snapshot().task?.outcome ?? null,
    });
    expect(session.snapshot().task?.outcome?.supply).toMatchObject({
      state: 'failed',
      need: { kind: 'lib', name: 'opencli-workflow' },
      cause: 'command-failed',
    });
    expect(partialView.partial).toBe(true);
    expect(partialView.failed).toBe(false);
    expect(partialView.actions).toContain('retryDeps');

    session.retryDeps();
    expect(session.snapshot().retryingDeps).toBe(true);
    expect(h.writes).toHaveLength(2);
    expect(h.writes[1]).toEqual({
      action: 'install',
      unit: 'm',
      requestId: 'req-1',
      verb: 'install',
    });
    session.retryDeps();
    expect(h.writes).toHaveLength(2);

    retry.resolve({
      ok: true,
      value: { ok: true, action: 'install', module: { kind: 'module', pkg: '@a/m', unit: 'm', version: '1.0.0' } },
    });
    await flushTicks();
    expect(session.snapshot().retryingDeps).toBe(false);
    expect(session.snapshot().task?.outcome?.supply).toEqual({ state: 'installed' });
    expect(h.recovered).toEqual([{ requestId: 'req-1', supply: { state: 'installed' } }]);
    expect(h.dropped).toEqual(['m', 'm']);
    expect(h.installed).toEqual([undefined, undefined]);
    const doneView = addModuleFlowViewOf({
      taskPhase: session.snapshot().task?.phase ?? 'settled',
      outcome: session.snapshot().task?.outcome ?? null,
    });
    expect(doneView.partial).toBe(false);
    expect(doneView.actions).toEqual(['close']);
  });

  it('★ 重试依赖失败 → 屏上给新原因、仍是部分成功，还能再试一次', async () => {
    let call = 0;
    const h = addModuleHarness({
      readInspection: () => Promise.resolve(accept(ACCEPTED)),
      write: () => {
        call += 1;
        if (call === 1) return Promise.resolve({ ok: true, value: PARTIAL_INSTALLED });
        if (call === 2) {
          return Promise.resolve({ ok: false, message: '环境变量还是没设', origin: 'host' as const });
        }
        return Promise.resolve({
          ok: true,
          value: { ok: true, action: 'install', module: { kind: 'module', pkg: '@a/m', unit: 'm' } },
        });
      },
    });
    const session = createAddModuleSession(h.deps);
    session.setSpec('@a/m');
    session.check();
    await flushTicks();
    h.clock.advance(500);
    session.install();
    await flushTicks();

    session.retryDeps();
    await flushTicks();
    expect(session.snapshot().retryingDeps).toBe(false);
    expect(session.snapshot().task?.actionFailure?.message).toBe('panels.market.failed:reason=环境变量还是没设');
    expect(session.snapshot().task?.outcome?.supply.state).toBe('failed');

    session.retryDeps();
    await flushTicks();
    expect(session.snapshot().task?.actionFailure).toBeNull();
    expect(session.snapshot().task?.outcome?.supply).toEqual({ state: 'installed' });
  });

  it('★ 重试依赖网络 reject → 恢复可重试并给网络失败原因', async () => {
    let call = 0;
    const h = addModuleHarness({
      readInspection: () => Promise.resolve(accept(ACCEPTED)),
      write: () => {
        call += 1;
        if (call === 1) return Promise.resolve({ ok: true, value: PARTIAL_INSTALLED });
        return Promise.reject(new Error('offline'));
      },
    });
    const session = createAddModuleSession(h.deps);
    session.setSpec('@a/m');
    session.check();
    await flushTicks();
    h.clock.advance(500);
    session.install();
    await flushTicks();

    session.retryDeps();
    await flushTicks();
    expect(session.snapshot().retryingDeps).toBe(false);
    expect(session.snapshot().task?.actionFailure?.message).toBe(
      'panels.market.failed:reason=panels.market.add.failureNetwork',
    );
  });

  it('★ 接回的添加任务重试依赖：用任务自己的 requestId，成功只恢复那条任务的供给', async () => {
    const h = addModuleHarness({
      write: () =>
        Promise.resolve({
          ok: true,
          value: { ok: true, action: 'install', module: { kind: 'module', pkg: '@a/m', unit: 'm' } },
        }),
    });
    const session = createAddModuleSession(h.deps);

    session.retryDeps({ unit: 'm', requestId: 'req-task-9' });
    await flushTicks();

    expect(h.writes[0]).toEqual({
      action: 'install',
      unit: 'm',
      requestId: 'req-task-9',
      verb: 'install',
    });
    expect(h.recovered).toEqual([{ requestId: 'req-task-9', supply: { state: 'installed' } }]);
    expect(session.snapshot().task).toBeNull();
  });

  it('★ autoInstall 使用刚检出的 preview 名称，不读旧闭包', async () => {
    const h = addModuleHarness({
      preset: { spec: '@a/m', autoInstall: true },
      readInspection: () => Promise.resolve(accept(ACCEPTED)),
      write: () => Promise.resolve({ ok: true, value: INSTALLED }),
    });
    const session = createAddModuleSession(h.deps);
    session.start();
    h.clock.advance(0);
    await flushTicks();
    await flushTicks();

    expect(h.begun[0]?.name).toBe('Fresh Name');
    expect(h.writes[0]?.label).toBe('Fresh Name');
    expect(session.snapshot().preview?.name).toBe('Fresh Name');
    expect(session.snapshot().phase).toBe('inspecting');
  });

  it('ledger.begin 为 false 时什么都不发、快照也不动', async () => {
    const h = addModuleHarness({
      readInspection: () => Promise.resolve(accept(ACCEPTED)),
      ledger: { begin: () => false },
    });
    const session = createAddModuleSession(h.deps);
    session.setSpec('@a/m');
    session.check();
    await flushTicks();
    h.clock.advance(500);
    session.install();
    expect(h.writes).toHaveLength(0);
    expect(session.snapshot().requestId).toBeNull();
  });

  it('宿主失败把 message / detail / installFailure / pendingBuilds 写进任务台账', async () => {
    const failure = {
      kind: 'unknown' as const,
      command: 'pnpm add @a/m',
      exitCode: 1,
      output: 'ERR_PNPM',
      current: { uid: 0, gid: 0 },
      fix: { kind: 'handoff' as const },
    };
    const h = addModuleHarness({
      readInspection: () => Promise.resolve(accept(ACCEPTED)),
      write: () =>
        Promise.resolve({
          ok: false,
          message: 'boom',
          origin: 'host' as const,
          detail: 'detail text',
          failure,
          pendingBuilds: ['esbuild', 'sharp'],
        }),
    });
    const session = createAddModuleSession(h.deps);
    session.start();
    session.setSpec('@a/m');
    session.check();
    await flushTicks();
    h.clock.advance(500);
    session.install();
    await flushTicks();

    expect(h.failed[0]?.failure).toMatchObject({
      message: 'panels.market.failed:reason=boom',
      detail: 'detail text',
      installFailure: failure,
      pendingBuilds: ['esbuild', 'sharp'],
    });
    expect(session.snapshot().task?.phase).toBe('failed');
    expect(session.snapshot().task?.failure?.pendingBuilds).toEqual(['esbuild', 'sharp']);
    expect(session.snapshot().failure).toBeNull();
    expect(h.settled).toHaveLength(0);
  });

  it('transport 失败只标 unresponsive，缺 install 载荷按通用失败', async () => {
    const transport = addModuleHarness({
      readInspection: () => Promise.resolve(accept(ACCEPTED)),
      write: () => Promise.resolve({ ok: false, message: 'offline', origin: 'transport' as const }),
    });
    const first = createAddModuleSession(transport.deps);
    first.setSpec('@a/m');
    first.check();
    await flushTicks();
    transport.clock.advance(500);
    first.install();
    await flushTicks();
    expect(transport.unresponsive).toEqual(['req-1']);
    expect(transport.failed).toHaveLength(0);

    const empty = addModuleHarness({
      readInspection: () => Promise.resolve(accept(ACCEPTED)),
      write: () => Promise.resolve({ ok: true, value: undefined }),
    });
    const second = createAddModuleSession(empty.deps);
    second.start();
    second.setSpec('@a/m');
    second.check();
    await flushTicks();
    empty.clock.advance(500);
    second.install();
    await flushTicks();
    expect(empty.failed[0]?.failure).toEqual({ message: 'write failed' });
    expect(second.snapshot().task?.failure).toEqual({ message: 'write failed' });
  });

  it('空 spec 不发写；取消安装发 cancel-install 并清 cancelling', async () => {
    const pending = deferred<WriteOutcome<unknown>>();
    const h = addModuleHarness({ write: () => pending.promise });
    const session = createAddModuleSession(h.deps);
    session.install();
    expect(h.begun).toHaveLength(0);

    session.cancelInstall('req-explicit');
    expect(session.snapshot().cancelling).toBe(true);
    expect(h.writes[0]).toEqual({ action: 'cancel-install', requestId: 'req-explicit' });
    pending.resolve({ ok: true, value: undefined });
    await flushTicks();
    expect(session.snapshot().cancelling).toBe(false);
    expect(h.begun).toHaveLength(0);
  });

  it('★ edit 清掉认领指针 requestId，台账里的任务不动', async () => {
    const h = addModuleHarness({
      readInspection: () => Promise.resolve(accept(ACCEPTED)),
      write: () => Promise.resolve({ ok: true, value: INSTALLED }),
    });
    const session = createAddModuleSession(h.deps);
    session.start();
    session.setSpec('@a/m');
    session.check();
    await flushTicks();
    h.clock.advance(500);
    session.install();
    await flushTicks();
    expect(session.snapshot().requestId).toBe('req-1');
    expect(session.snapshot().task?.requestId).toBe('req-1');
    session.edit();
    expect(session.snapshot().requestId).toBeNull();
    expect(session.snapshot().task?.requestId).toBe('req-1');
  });

  it('★ 取消失败（宿主 ok:false）复位 cancelling、显示现有失败并保留任务；重试成功不再有失败', async () => {
    const installWrite = deferred<WriteOutcome<unknown>>();
    const cancels: Array<ReturnType<typeof deferred<WriteOutcome<unknown>>>> = [];
    const h = addModuleHarness({
      readInspection: () => Promise.resolve(accept(ACCEPTED)),
      write: (body) => {
        if (body['action'] !== 'cancel-install') return installWrite.promise;
        const next = deferred<WriteOutcome<unknown>>();
        cancels.push(next);
        return next.promise;
      },
    });
    const session = createAddModuleSession(h.deps);
    session.setSpec('@a/m');
    session.check();
    await flushTicks();
    h.clock.advance(500);
    session.install();
    await flushTicks();
    expect(h.begun).toHaveLength(1);

    session.cancelInstall();
    expect(session.snapshot().cancelling).toBe(true);
    cancels[0]?.resolve({ ok: false, message: 'cannot cancel', origin: 'host' });
    await flushTicks();
    expect(session.snapshot().cancelling).toBe(false);
    expect(session.snapshot().task?.actionFailure?.message).toBe('panels.market.failed:reason=cannot cancel');
    expect(h.failed).toHaveLength(0);
    expect(h.settled).toHaveLength(0);
    expect(h.unresponsive).toHaveLength(0);

    session.cancelInstall();
    expect(session.snapshot().task?.actionFailure).toBeNull();
    expect(session.snapshot().cancelling).toBe(true);
    cancels[1]?.resolve({ ok: true, value: undefined });
    await flushTicks();
    expect(session.snapshot().cancelling).toBe(false);
    expect(session.snapshot().task?.actionFailure).toBeNull();
  });

  it('★ 取消安装写请求 reject 也复位 cancelling 并显示现有失败，不留下未处理拒绝', async () => {
    const h = addModuleHarness({
      write: () => Promise.reject(new Error('offline')),
    });
    const session = createAddModuleSession(h.deps);
    session.cancelInstall('req-cancel');
    await flushTicks();
    expect(session.snapshot().cancelling).toBe(false);
    expect(h.actionFailures.at(-1)).toEqual({
      requestId: 'req-cancel',
      failure: { message: 'panels.market.failed:reason=panels.market.add.failureNetwork' },
    });
  });

  it('★ 安装写请求 reject 按 transport 未确认标台账，不落成失败也不留未处理拒绝', async () => {
    const h = addModuleHarness({
      readInspection: () => Promise.resolve(accept(ACCEPTED)),
      write: () => Promise.reject(new Error('offline')),
    });
    const session = createAddModuleSession(h.deps);
    session.setSpec('@a/m');
    session.check();
    await flushTicks();
    h.clock.advance(500);
    session.install();
    await flushTicks();
    expect(h.unresponsive).toEqual(['req-1']);
    expect(h.failed).toHaveLength(0);
    expect(h.settled).toHaveLength(0);
  });

  it('移除用目标 pkg，成功调 onInstalled("removed")，失败写台账的 actionFailure', async () => {
    const success = addModuleHarness({
      write: () =>
        Promise.resolve({
          ok: true,
          value: {
            change: { application: 'applied', stage: 'remove', changed: true, target: 'pkg' },
            keptFor: [],
          },
        }),
    });
    const first = createAddModuleSession(success.deps);
    first.removeIt('pkg');
    expect(first.snapshot().removing).toBe(true);
    expect(success.writes[0]).toMatchObject({
      action: 'remove-bundle',
      name: 'pkg',
      verb: 'remove',
    });
    await flushTicks();
    expect(first.snapshot().removing).toBe(false);
    expect(success.installed).toEqual(['removed']);

    const failed = addModuleHarness({
      write: () =>
        Promise.resolve({
          ok: true,
          value: {
            change: {
              application: 'failed',
              stage: 'remove',
              changed: false,
              target: 'pkg',
              errorCode: 'operation-error',
              errorDetail: 'remove exploded',
            },
            keptFor: [],
          },
        }),
    });
    const second = createAddModuleSession(failed.deps);
    failed.seedTask({
      requestId: 'req-remove',
      spec: '@a/m',
      phase: 'settled',
      since: 0,
      outcome: null,
      failure: null,
      actionFailure: null,
      late: null,
    });
    second.removeIt('pkg');
    await flushTicks();
    expect(second.snapshot().task?.actionFailure?.message).toBe('remove exploded');
    expect(failed.installed).toHaveLength(0);

    const none = createAddModuleSession(addModuleHarness().deps);
    none.removeIt();
    expect(addModuleHarness().writes).toHaveLength(0);
  });

  it('★ 移除写请求 reject 复位 removing、显示失败并可再次重试', async () => {
    let attempts = 0;
    const h = addModuleHarness({
      write: () => {
        attempts += 1;
        if (attempts === 1) return Promise.reject(new Error('offline'));
        return Promise.resolve({
          ok: true,
          value: {
            change: { application: 'applied', stage: 'remove', changed: true, target: 'pkg' },
            keptFor: [],
          },
        });
      },
    });
    const session = createAddModuleSession(h.deps);
    h.seedTask({
      requestId: 'req-remove',
      spec: '@a/m',
      phase: 'settled',
      since: 0,
      outcome: null,
      failure: null,
      actionFailure: null,
      late: null,
    });
    session.removeIt('pkg');
    expect(session.snapshot().removing).toBe(true);
    await flushTicks();
    expect(session.snapshot().removing).toBe(false);
    expect(session.snapshot().task?.actionFailure?.message).toBe(
      'panels.market.failed:reason=panels.market.add.failureNetwork',
    );
    expect(h.installed).toHaveLength(0);

    session.removeIt('pkg');
    expect(session.snapshot().task?.actionFailure).toBeNull();
    await flushTicks();
    expect(session.snapshot().removing).toBe(false);
    expect(h.installed).toEqual(['removed']);
  });
});

describe('add-module session：dispose 与后台安装', () => {
  it('dispose 清定时器并丢弃晚到预检', async () => {
    const inspection = deferred<ApiResponse<BundleInspectionPayload>>();
    const { session, harness } = sessionWith({ readInspection: () => inspection.promise });
    session.setSpec('@a/m');
    session.check();
    expect(harness.clock.pending()).toBe(1);
    session.dispose();
    expect(harness.clock.pending()).toBe(0);
    inspection.resolve(accept(ACCEPTED));
    await flushTicks();
    expect(session.snapshot().preview).toBeNull();
  });

  it('★ 在飞安装落定仍会 settle 台账并触发回调', async () => {
    const write = deferred<WriteOutcome<unknown>>();
    const h = addModuleHarness({
      readInspection: () => Promise.resolve(accept(ACCEPTED)),
      write: () => write.promise,
    });
    const session = createAddModuleSession(h.deps);
    session.setSpec('@a/m');
    session.check();
    await flushTicks();
    h.clock.advance(500);
    session.install();
    session.dispose();
    write.resolve({ ok: true, value: INSTALLED });
    await flushTicks();
    expect(h.settled).toHaveLength(1);
    expect(h.dropped).toEqual(['m']);
    expect(h.installed).toEqual([undefined]);
  });
});

describe('add-module session：预检预览的来源', () => {
  async function previewAfterCheck(
    spec: string,
    inspection: BundleInspectionAccepted | BundleInspectionPlugin,
  ) {
    const { session, harness } = sessionWith({
      readInspection: () => Promise.resolve<ApiResponse<BundleInspectionPayload>>({ ok: true, inspection }),
    });
    session.setSpec(spec);
    session.check();
    await flushTicks();
    harness.clock.advance(MIN_BUSY_MS);
    return session.snapshot().preview;
  }

  it('★ 预检那两态各画各的：模块态带简介、插件态带插件名（同一个浮层、同一条装的路）', async () => {
    const module = await previewAfterCheck('@dsh-workbench/module-hello@0.1.2', {
      status: 'accepted',
      kind: 'registry',
      name: '@dsh-workbench/module-hello',
      version: '0.1.2',
      description: '最小样本模块',
      bundle: true,
      registry: 'https://r.example/',
    });
    expect(module).toEqual({
      kind: 'module',
      name: '@dsh-workbench/module-hello',
      version: '0.1.2',
      description: '最小样本模块',
      source: { kind: 'registry', registry: 'https://r.example/' },
      origins: [],
    });

    const plugin = await previewAfterCheck('opencli-plugin-dashboards@1.0.16', {
      status: 'plugin',
      pkg: 'opencli-plugin-dashboards',
      pluginName: 'dashboards',
      version: '1.0.16',
      registry: null,
    });
    expect(plugin).toEqual({
      kind: 'plugin',
      name: 'opencli-plugin-dashboards',
      version: '1.0.16',
      description: '',
      source: { kind: 'registry', registry: '' },
      pluginName: 'dashboards',
      origins: [],
    });

    expect(
      await previewAfterCheck('/Users/me/my-module', {
        status: 'accepted',
        kind: 'path',
        bundle: null,
        registry: null,
      }),
    ).toMatchObject({
      kind: 'module',
      name: 'my-module',
      source: { kind: 'path', dir: '/Users/me/my-module' },
    });
  });

  it('★ git 规格不拿整串地址当名字：名字取 &path: 的末段，来源拆成仓库 / 提交 / 路径', async () => {
    const spec =
      'git+ssh://git@example.com/example/dsh-workbench-market.git#e87c7a16fa526028f6b13c04b021a159c5ec7c87&path:/artifacts/@dsh-workbench/module-llm-wallet-details';

    const preview = await previewAfterCheck(spec, {
      status: 'accepted',
      kind: 'git',
      bundle: true,
      registry: null,
    });

    expect(preview).toEqual({
      kind: 'module',
      name: '@dsh-workbench/module-llm-wallet-details',
      version: '',
      description: '',
      source: {
        kind: 'git',
        repo: 'example.com/example/dsh-workbench-market',
        ref: 'e87c7a1',
        refKind: 'commit',
        dir: 'artifacts/@dsh-workbench/module-llm-wallet-details',
      },
      origins: [],
    });

    const branch = await previewAfterCheck('git+https://git.example.com/a/b.git#feature/wallet-details', {
      status: 'accepted',
      kind: 'git',
      bundle: true,
      registry: null,
    });
    expect(branch?.source).toEqual({
      kind: 'git',
      repo: 'git.example.com/a/b',
      ref: 'feature/wallet-details',
      refKind: 'branch',
    });
  });

  it('★ 预览：版本、描述、来源都从检查结果来（原 add-preview*）', async () => {
    const preview = await previewAfterCheck('@acme/module-hello', {
      status: 'accepted',
      kind: 'registry',
      name: '@acme/module-hello',
      version: '0.1.2',
      description: '最小样本模块',
      bundle: true,
      registry: 'https://registry.npmmirror.com/',
    });

    expect(preview).toMatchObject({ kind: 'module', version: '0.1.2', description: '最小样本模块' });
    expect(preview?.source).toMatchObject({ kind: 'registry' });
  });

  it('★ git 来源：仓库地址与引用不丢（原 add-preview-git）', async () => {
    const preview = await previewAfterCheck('git+https://github.com/acme/module-hello.git#main', {
      status: 'accepted',
      kind: 'git',
      bundle: true,
      registry: null,
    });

    expect(preview?.source).toMatchObject({ kind: 'git', repo: 'github.com/acme/module-hello', ref: 'main' });
  });

  it('★ 插件预览：插件名与来源（原 add-preview-plugin）', async () => {
    const preview = await previewAfterCheck('acme-plugin-dashboards', {
      status: 'plugin',
      pkg: 'acme-plugin-dashboards',
      pluginName: 'dashboards',
      version: '1.0.0',
      registry: 'https://registry.npmmirror.com/',
    });

    expect(preview).toMatchObject({ kind: 'plugin', pluginName: 'dashboards', version: '1.0.0' });
  });
});
