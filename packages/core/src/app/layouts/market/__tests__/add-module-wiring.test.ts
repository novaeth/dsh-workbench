import { describe, expect, it } from 'vitest';
import type { BundleInspectionAccepted, BundleInstallPayload } from '@dsh-workbench/shared/contract/protocol/bundle-install';
import { createAddModuleSession } from '../add/add-module-session';
import { addModuleHarness } from './add-module-session-harness';

const ACCEPTED: BundleInspectionAccepted = {
  status: 'accepted',
  kind: 'registry',
  name: '@a/m',
  version: '1.0.0',
  bundle: null,
  registry: 'https://registry.npmjs.org/',
};

const INSTALLED: BundleInstallPayload = {
  change: { application: 'applied', stage: 'install', changed: true, target: '@a/m' },
  module: { kind: 'module', pkg: '@a/m', unit: 'demo', version: '1.0.0' },
  supply: { state: 'installed' },
};

async function flush(): Promise<void> {
  for (let turn = 0; turn < 12; turn += 1) await Promise.resolve();
}

describe('添加模块：任务跟运行时走，session 只桥接台账', () => {
  it('★ 安装开始 / 落定 / 失败 / 失联都走注入的台账接口', async () => {
    const started = addModuleHarness({
      readInspection: () => Promise.resolve({ ok: true, inspection: ACCEPTED }),
      write: () => Promise.resolve({ ok: true, value: INSTALLED }),
    });
    const session = createAddModuleSession(started.deps);
    session.setSpec('@a/m');
    session.check();
    await flush();
    started.clock.advance(500);
    session.install();
    await flush();
    expect(started.begun).toHaveLength(1);
    expect(started.settled[0]?.outcome.module.unit).toBe('demo');

    const lost = addModuleHarness({
      readInspection: () => Promise.resolve({ ok: true, inspection: ACCEPTED }),
      write: () => Promise.resolve({ ok: false, message: 'offline', origin: 'transport' as const }),
    });
    const lostSession = createAddModuleSession(lost.deps);
    lostSession.setSpec('@a/m');
    lostSession.check();
    await flush();
    lost.clock.advance(500);
    lostSession.install();
    await flush();
    expect(lost.unresponsive).toEqual(['req-1']);
    expect(lost.failed).toHaveLength(0);

    const failed = addModuleHarness({
      readInspection: () => Promise.resolve({ ok: true, inspection: ACCEPTED }),
      write: () =>
        Promise.resolve({
          ok: false,
          message: 'boom',
          origin: 'host' as const,
          pendingBuilds: ['esbuild'],
        }),
    });
    const failedSession = createAddModuleSession(failed.deps);
    failedSession.setSpec('@a/m');
    failedSession.check();
    await flush();
    failed.clock.advance(500);
    failedSession.install();
    await flush();
    expect(failed.failed[0]?.failure).toMatchObject({
      message: 'panels.market.failed:reason=boom',
      pendingBuilds: ['esbuild'],
    });
  });

  it('检查不进台账，只有安装才登记', async () => {
    const h = addModuleHarness({
      readInspection: () => Promise.resolve({ ok: true, inspection: ACCEPTED }),
    });
    const session = createAddModuleSession(h.deps);
    session.setSpec('@a/m');
    session.check();
    await flush();
    expect(h.begun).toHaveLength(0);
    h.clock.advance(500);
    expect(session.snapshot().phase).toBe('preview');
  });
});
