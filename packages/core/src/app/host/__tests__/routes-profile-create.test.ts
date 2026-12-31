import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { DshHostContext } from '@dsh-workbench/shared/host-internal/base';
import type { AdapterSet } from '@dsh-workbench/shared/host-internal/adapters';
import { createFactLog, createHostActions } from '@dsh-workbench/shared/host-internal/unit';
import { WORKBENCH_SEAM, type Seam } from '@dsh-workbench/shared/host-internal/seam';
import { assembleHostRoutes } from '../routes';

describe('新建工作台：assembleHostRoutes 把 setup 执行口接给 profileCreate', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('★★ 从 hostRoutes.profileCreate 拿到的 runSetup 真的经执行缝起 bin/dsh-workbench setup', async () => {
    vi.stubEnv('DSH_HOME', mkdtempSync(join(tmpdir(), 'wb-routes-home-')));
    const requests: Record<string, unknown>[] = [];
    const seam = {
      run: async (request: Record<string, unknown>) => {
        requests.push(request);
        return { exitCode: 0, timedOut: false, aborted: false, stdout: '', stderr: '', truncated: false, stalled: false };
      },
    } as unknown as Seam;
    const ctx = {
      get: (key: unknown) => (key === WORKBENCH_SEAM ? seam : undefined),
      effect: () => undefined,
      inject: () => undefined,
      provide: () => undefined,
    } as unknown as DshHostContext;
    const profile = { dirOf: () => null, selfUpdateView: () => undefined };
    const adapters = {
      id: 'fixture',
      version: '0.0.0',
      runtime: { capabilities: () => ({}), profile: () => null },
      profile,
      supply: { modules: undefined },
    } as unknown as AdapterSet;
    const host = assembleHostRoutes({
      ctx,
      facts: createFactLog(),
      runtimes: {} as never,
      running: undefined,
      profile,
      runGit: (async () => ({ exitCode: 0, stdout: '', stderr: '', timedOut: false, aborted: false, truncated: false, stalled: false })) as never,
      adapters,
      resolution: { usedDefaults: true, defaulted: [], load: { ok: true } } as never,
      loaded: { ok: true } as never,
      adapterProblems: [],
      capabilities: { browserBridge: [] } as never,
      runtimeProfile: null,
      profileDir: null,
      packageRoot: '/pkg',
      hostActions: createHostActions(),
    });

    const result = await host.profileCreate.runSetup?.({ WORKBENCH_PROFILE: 'wb2', WORKBENCH_SOURCE_PROFILE: 'web', WB_CLONE: '1' });

    expect(result).toEqual({ ok: true, log: '' });
    expect(requests[0]).toMatchObject({
      argv: ['bash', join('/pkg', 'bin', 'dsh-workbench'), 'setup'],
      env: { WORKBENCH_PROFILE: 'wb2', WORKBENCH_SOURCE_PROFILE: 'web', WB_CLONE: '1' },
      intent: { kind: 'product' },
    });
  });
});
