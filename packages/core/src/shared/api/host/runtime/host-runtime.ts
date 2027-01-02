import { createLifetime } from '@dsh-workbench/shared/host';
import type { DshHostContext } from '@dsh-workbench/shared/host-internal/dsh';
import { workbenchRoot } from '@dsh-workbench/shared/host-internal/data';
import type { DiagHost, DiagRecorder } from '@dsh-workbench/shared/host-internal/runtime';
import { providePort, portOf } from '@/kernel/host/host-ports';
import { createDiagRouteCache, diagHostOf, type DiagRoutesDeps } from '../diag/diag-routes';
import { createHeldNotices, type HeldNotices } from '../diy/held-notices';
import { createGitProbeCache, type GitProbeCache } from '../git/git-probe';
import { createPublicTypeMemo, type PublicTypeMemo } from '../diy-recon/diy-types';

export const HOST_RUNTIME_SERVICE = 'workbenchHostRuntime';

declare module '@/kernel/host/host-ports' {
  interface HostPorts {
    [HOST_RUNTIME_SERVICE]: HostRuntime;
  }
}

export interface HostRuntimeOptions {
  readonly root?: string | undefined;
  readonly host?: DiagHost | undefined;
}

export interface HostRuntime {
  readonly root: string;
  readonly heldNotices: HeldNotices;
  readonly gitProbe: GitProbeCache;
  readonly diyTypesMemo: PublicTypeMemo;
  diagRoutesOf(host?: DiagHost): DiagRoutesDeps;
  diagRoutes(): DiagRoutesDeps;
  diagRecorder(): DiagRecorder;
  recorder(): DiagRecorder;
  holdLog(): Map<string, string>;
  refusalLog(): Map<string, string>;
  publishSupported(): Set<string>;
  dispose(): void;
}

export function createHostRuntime(options: HostRuntimeOptions = {}): HostRuntime {
  const root = options.root ?? workbenchRoot();
  const diagCache = createDiagRouteCache();
  const currentHost = options.host;
  let diag = diagCache.routesOf(root, currentHost);
  const currentDiagRoutes = (): DiagRoutesDeps => {
    if (currentHost !== undefined) diag = diagCache.routesOf(root, currentHost);
    return diag;
  };
  const heldNotices = createHeldNotices({ diag: () => diag.recorder });
  const gitProbe = createGitProbeCache();
  const diyTypesMemo = createPublicTypeMemo();
  const holdLog = new Map<string, string>();
  const refusalLog = new Map<string, string>();
  const publishSupported = new Set<string>();
  const lifetime = createLifetime();
  lifetime.onDispose(() => {
    diagCache.dispose();
    heldNotices.clear();
    gitProbe.clear();
    diyTypesMemo.clear();
    holdLog.clear();
    refusalLog.clear();
    publishSupported.clear();
  });
  return {
    root,
    heldNotices,
    gitProbe,
    diyTypesMemo,
    diagRoutesOf(host?: DiagHost): DiagRoutesDeps {
      if (host !== undefined) diag = diagCache.routesOf(root, host);
      return diag;
    },
    diagRoutes: currentDiagRoutes,
    diagRecorder: () => currentDiagRoutes().recorder,
    recorder: () => diag.recorder,
    holdLog: () => holdLog,
    refusalLog: () => refusalLog,
    publishSupported: () => publishSupported,
    dispose(): void {
      lifetime.dispose();
    },
  };
}

const lazyRuntimes = new WeakMap<DshHostContext, HostRuntime>();

export function hostRuntimeOf(ctx: DshHostContext): HostRuntime {
  const installed = portOf(ctx, HOST_RUNTIME_SERVICE);
  if (installed !== undefined) return installed;
  let runtime = lazyRuntimes.get(ctx);
  if (runtime === undefined) {
    runtime = createHostRuntime({ root: workbenchRoot(), host: diagHostOf(ctx) });
    lazyRuntimes.set(ctx, runtime);
  }
  return runtime;
}

export function installHostRuntime(ctx: DshHostContext): HostRuntime {
  const runtime = createHostRuntime({ root: workbenchRoot(), host: diagHostOf(ctx) });
  providePort(ctx, HOST_RUNTIME_SERVICE, runtime);
  ctx.effect?.(() => () => runtime.dispose(), 'dsh-workbench: 卸载时收起宿主运行时');
  return runtime;
}
