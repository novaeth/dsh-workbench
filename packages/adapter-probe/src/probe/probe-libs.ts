import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { LibNeed, NeedState } from '@dsh-workbench/shared/host-internal/unit';
import type { Seam } from '@dsh-workbench/shared/host-internal/seam';
import type { SupplyIndex } from '@dsh-workbench/shared/host-internal/supply';
import { libInstallCommand } from '@dsh-workbench/adapter-runtime';
import { mapWithLimit } from '@dsh-workbench/shared/host-internal/runtime';
import { needIdOf } from '@dsh-workbench/shared/host-internal/unit';
import { npmSourceOf, npmRegistryOf } from '@dsh-workbench/shared/host-internal/supply';
import { libDir } from '@dsh-workbench/adapter-runtime';
import { isNewerVersion } from '@dsh-workbench/shared/host-internal/runtime';
import { checkVersionRange } from '../self-update/version/version-range.js';
import { probeContextOf, type ProbeContext } from './probe-context.js';
import { createProbeInstanceState, type ProbeInstanceState } from './probe-instance.js';
import { worstOf } from './probe-verdict.js';

const PROBE_CONCURRENCY = 4;

export function libStateKeyOf(need: { readonly name: string; readonly version?: string | undefined }): string {
  return `${need.name}@${need.version ?? ''}`;
}

export function installedLibVersion(name: string): string | undefined {
  try {
    const parsed = JSON.parse(readFileSync(join(libDir(name), 'package.json'), 'utf8')) as {
      version?: unknown;
    };
    const version = parsed.version;
    return typeof version === 'string' && version.trim() !== '' ? version.trim() : undefined;
  } catch {
    return undefined;
  }
}

function stateOf(need: LibNeed, status: NeedState['status'], detail: string, extra: Partial<NeedState> = {}): NeedState {
  return {
    id: needIdOf(need),
    kind: 'lib',
    name: need.name,
    status,
    detail,
    ...extra,
  };
}

function installOf(
  need: LibNeed,
  source: ReturnType<typeof npmSourceOf>,
  env: ProbeContext['env'],
  version?: string,
): { command?: string } {
  if (source === undefined) return {};
  const spec = version ?? need.version;
  return {
    command: libInstallCommand({
      need,
      source,
      env: { ...env },
      ...(spec === undefined ? {} : { version: spec }),
    }),
  };
}

export async function probeLibs(options: {
  readonly needs: readonly LibNeed[];
  readonly seam: Seam;
  readonly force: boolean;
  readonly index?: SupplyIndex | undefined;
  readonly context?: ProbeContext | undefined;
  readonly instance?: ProbeInstanceState | undefined;
}): Promise<ReadonlyMap<string, NeedState>> {
  const { needs, seam, force, index } = options;
  const context = options.context ?? probeContextOf();
  const instance = options.instance ?? createProbeInstanceState();
  const groups = new Map<string, LibNeed[]>();
  for (const need of needs) {
    const list = groups.get(need.name);
    if (list === undefined) groups.set(need.name, [need]);
    else list.push(need);
  }
  const probed = await mapWithLimit([...groups.values()], PROBE_CONCURRENCY, async (group) => {
    const sample = group[0];
    if (sample === undefined) return [];
    const source = npmSourceOf(index?.sourcesOf('lib', sample.name) ?? sample.sources);
    const installed = installedLibVersion(sample.name);
    if (installed === undefined) {
      return group.map((need) =>
        stateOf(need, 'missing', `共用依赖 ${need.name} 没装`, installOf(need, source, context.env)),
      );
    }
    const registry = source === undefined ? undefined : npmRegistryOf(source, context.env);
    const latest =
      registry === undefined || !registry.ok
        ? undefined
        : await instance.release.latestVersion({
            seam,
            name: sample.name,
            registry: registry.value,
            force,
          });
    const behind = latest !== undefined && isNewerVersion(latest, installed);
    return group.map((need): NeedState => {
      if (checkVersionRange(need.version, installed) !== 'satisfied') {
        return stateOf(
          need,
          'unsatisfied',
          `装的是 ${installed}，声明要 ${need.version ?? '任意版本'}`,
          { installed, ...installOf(need, source, context.env) },
        );
      }
      return stateOf(
        need,
        behind ? 'outdated' : 'ok',
        behind ? `装的 ${installed}，源上最新 ${latest ?? ''}` : `${installed} 版本对`,
        {
          installed,
          ...(latest === undefined ? {} : { latest }),
          ...installOf(need, source, context.env, latest),
        },
      );
    });
  });
  const states = new Map<string, NeedState>();
  const grouped = [...groups.values()];
  grouped.forEach((group, at) => {
    const perNeed = probed[at] ?? [];
    group.forEach((need, index) => {
      const state = perNeed[index];
      if (state !== undefined) states.set(libStateKeyOf(need), state);
    });
    if (perNeed.length > 0) states.set(group[0]?.name ?? '', worstOf(perNeed));
  });
  return states;
}
