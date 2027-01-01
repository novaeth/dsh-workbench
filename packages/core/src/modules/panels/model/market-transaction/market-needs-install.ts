import type { Need, NeedState, PluginPlanStep, UnitManifest } from '@dsh-workbench/shared/host-internal/base';
import type { BinNeed } from '@dsh-workbench/shared/host-internal/base';
import { sourceEnvOf, sourceProblemText } from './market-dependency';
import { runInstallStep, type BuildApproval } from './market-pending-builds';

export interface MissingNeedsDeps {
  readonly declared: readonly Need[] | undefined;
  readonly installRelease: ((need: BinNeed) => Promise<string>) | undefined;
  readonly approvedBuilds: readonly string[] | undefined;
  readonly buildApproval: BuildApproval;
  readonly run: (command: string, quiet?: boolean) => Promise<unknown>;
  readonly runAll: (steps: readonly PluginPlanStep[]) => Promise<void>;
  readonly beforeLib: () => void;
  readonly afterLib: () => void;
  readonly logger?: { info?(message: string): void } | undefined;
}

export function releaseBinOf(
  manifests: readonly UnitManifest[],
  id: string,
): { readonly unit: string; readonly need: BinNeed } | undefined {
  if (!id.startsWith('bin:')) return undefined;
  const name = id.slice('bin:'.length);
  for (const manifest of manifests) {
    const need = (manifest.needs ?? []).find(
      (item): item is BinNeed =>
        item.kind === 'bin' && item.name === name && item.install?.kind === 'release',
    );
    if (need !== undefined) return { unit: manifest.id, need };
  }
  return undefined;
}

function releaseNeedOf(declared: readonly Need[] | undefined, name: string): BinNeed | undefined {
  const need = (declared ?? []).find((item) => item.name === name);
  if (need === undefined || need.kind !== 'bin' || need.install?.kind !== 'release') return undefined;
  return need;
}

export async function installMissingNeed(state: NeedState, deps: MissingNeedsDeps): Promise<void> {
  const release = releaseNeedOf(deps.declared, state.name);
  if (release !== undefined) {
    if (deps.installRelease === undefined) {
      throw new Error('这份工作台没有接上二进制安装（install.kind: "release"）');
    }
    deps.logger?.info?.(`[dsh-workbench] 装发布产物：${release.name}`);
    await deps.installRelease(release);
    return;
  }
  const need = (deps.declared ?? []).find((item) => item.name === state.name);
  if (state.provision !== undefined && state.provision !== 'ready') {
    throw new Error(sourceProblemText(state.provision, sourceEnvOf(need)));
  }
  if (state.command === undefined) {
    throw new Error(`没有可执行的安装命令（${state.detail}）`);
  }
  deps.logger?.info?.(`[dsh-workbench] 跑安装命令：${state.kind}:${state.name} → ${state.command}`);
  const step = { command: state.command, ...(state.steps === undefined ? {} : { steps: state.steps }) };
  if (state.kind === 'lib') deps.beforeLib();
  try {
    await runInstallStep(step, deps.approvedBuilds, deps.buildApproval, {
      run: (line) => deps.run(line).then(() => undefined),
      runAll: deps.runAll,
    });
  } finally {
    if (state.kind === 'lib') deps.afterLib();
  }
}
