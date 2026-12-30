import type { HostContext, HostSurface } from '@dsh-workbench/shared';
import type { AiPort } from '@dsh-workbench/shared/host-internal/ai';
import type { FlowAgentPort } from '@dsh-workbench/shared/host-internal/flow';
import type { DshHostContext } from '@dsh-workbench/shared/host-internal/base';
import type { DshToolDefinition, DshToolRegistry } from '@dsh-workbench/shared/host-internal/base';
import type { ParseTable } from '@dsh-workbench/shared/host-internal/unit';
import { APPROVAL_NOTE_ARG, WRITE_TOOL_MARK, parseDenyOf } from '@dsh-workbench/shared/host-internal/unit';
import type { UnitManifest } from '@dsh-workbench/shared/host-internal/base';
import { adaptersOf } from '@dsh-workbench/shared/host-internal/adapters';
import { workbenchRoot } from '@dsh-workbench/shared/host-internal/data';
import { hostSurface } from '@dsh-workbench/shared/host-internal/platform';
import { createUnitSeam } from '@dsh-workbench/shared/host-internal/seam';
import {
  createHostKit,
  createLongTaskHost,
  declaredEnvOf,
  scopedDataReader,
} from '@dsh-workbench/shared/host-internal/unit';
import { homedir } from 'node:os';
import type { LongTaskTreeChange } from '@dsh-workbench/shared/host-internal/base';
import type { DraftStore } from '@dsh-workbench/shared/host-internal/drafts';
import type { Seam, UnitSeam } from '@dsh-workbench/shared/host-internal/seam';
import type {
  LongTaskTreeRuns,
  LongTaskRegistryPort,
  UnitMountDeps,
  UnitMountResult,
} from '@dsh-workbench/shared/host-internal/unit';
import type { DataReader } from '@dsh-workbench/shared/host-internal/base';
import type { HostUnit } from './unit-registry';
import { unitReadiness, type UnitReadiness } from './unit-readiness';
import { withRunsRoute } from './unit-runs';
import { portOf } from '@/kernel/host/host-ports';
import { TOOL_NAMES_SERVICE, toolNameLedgerOf, type ToolNameLedger } from './tool-output-budget';
import { createWorkspaceStore } from '@dsh-workbench/shared/host-internal/runtime';

function declaresNote(definition: DshToolDefinition): boolean {
  const parameters = definition.parameters;
  if (typeof parameters !== 'object' || parameters === null) return false;
  const properties = (parameters as Record<string, unknown>)['properties'];
  if (typeof properties !== 'object' || properties === null) return false;
  return APPROVAL_NOTE_ARG in (properties as Record<string, unknown>);
}

export function declaredNotesOf(
  plans: Iterable<{ readonly declaredNotes: ReadonlySet<string> }>,
): ReadonlySet<string> {
  return new Set([...plans].flatMap((plan) => [...plan.declaredNotes]));
}

const RECHECK_MARK = Symbol.for('dsh-workbench.parse-recheck');

function parseRecheck(definition: DshToolDefinition, parses: () => ParseTable | undefined): DshToolDefinition {
  if (Object.getOwnPropertyDescriptor(definition, WRITE_TOOL_MARK) !== undefined) return definition;
  if (Object.getOwnPropertyDescriptor(definition, RECHECK_MARK) !== undefined) return definition;
  if (typeof definition.execute !== 'function') return definition;
  if (!Object.isExtensible(definition)) return definition;
  const execute = definition.execute.bind(definition);
  Object.defineProperty(definition, RECHECK_MARK, { value: true, enumerable: false });
  const tool = definition as { execute: DshToolDefinition['execute'] };
  tool.execute = async (raw, exec) => {
    const table = parses();
    const denied = table === undefined ? undefined : parseDenyOf(table, { name: definition.name, arguments: raw });
    if (denied !== undefined) throw new Error(denied);
    return execute(raw, exec);
  };
  return definition;
}

function journaledRegistry(
  registry: DshToolRegistry,
  journal: Array<() => void>,
  declaredNotes: Set<string>,
  names: ToolNameLedger | undefined,
  parses: () => ParseTable | undefined,
): DshToolRegistry {
  return {
    register(definition: DshToolDefinition) {
      const registered = registry.register(parseRecheck(definition, parses));
      names?.add(definition.name);
      journal.push(registered);
      if (declaresNote(definition)) declaredNotes.add(definition.name);
      return registered;
    },
  };
}

function scopedMountCtx(
  ctx: DshHostContext,
  registry: DshToolRegistry,
  journal: Array<() => void>,
  declaredNotes: Set<string>,
  names: ToolNameLedger | undefined,
  parses: () => ParseTable | undefined,
): DshHostContext {
  const tools = journaledRegistry(registry, journal, declaredNotes, names, parses);
  const get = (name: string, strict?: boolean): unknown => {
    const value = ctx.get(name, strict);
    return name === 'tools' && value !== undefined ? tools : value;
  };
  return new Proxy(ctx, {
    get(target, key) {
      if (key === 'get') return get;
      const value = Reflect.get(target, key, target) as unknown;
      return typeof value === 'function' ? (value as (...args: unknown[]) => unknown).bind(target) : value;
    },
  }) as DshHostContext;
}

export interface UnitFailure {
  readonly id: string;
  readonly reason: string;
  readonly host: HostUnit;
  readonly release: () => void;
}

export interface MountedUnit {
  readonly host: HostUnit;
  readonly result: UnitMountResult;
  readonly readiness: UnitReadiness;
  readonly declaredNotes: ReadonlySet<string>;
  readonly rollbackTools: () => void;
  readonly disposeLongTasks: () => void;
  readonly treeRuns?: LongTaskTreeRuns | undefined;
}

export interface UnitsPlan {
  readonly mounted: readonly MountedUnit[];
  readonly skipped: ReadonlyArray<{ readonly id: string; readonly missing: readonly string[] }>;
  readonly failed: readonly UnitFailure[];
}

export function failureReasonOf(error: unknown): string {
  if (error instanceof Error) return error.message;
  return typeof error === 'string' ? error : String(error);
}

function unitSeamOf(seam: Seam | undefined, unit: string, manifest: UnitManifest): UnitSeam | undefined {
  const declared = manifest.host.writes ?? [];
  if (seam === undefined || declared.length === 0) return undefined;
  return createUnitSeam({ seam, unit, runtimeRoot: workbenchRoot(), declared, realHome: homedir() });
}

export function mountUnits(
  units: readonly HostUnit[],
  deps: {
    ctx: DshHostContext;
    logger?: { info?(m: string): void; warn?(m: string): void } | undefined;
    manifests: () => readonly UnitManifest[];
    ownedUnits?: () => readonly string[];
    installable?: () => readonly string[];
    data?: DataReader;
    libs?: UnitMountDeps['libs'];
    git?: UnitMountDeps['git'];
    commands?: UnitMountDeps['commands'];
    probe?: UnitMountDeps['probe'];
    store?: UnitMountDeps['store'];
    bumpFacts?: UnitMountDeps['bumpFacts'];
    drafts?: DraftStore;
    values?: UnitMountDeps['values'];
    surface?: HostSurface | undefined;
    seam?: Seam | undefined;
    longTasks?:
      | {
          readonly registries: LongTaskRegistryPort;
          readonly bump: (facts: readonly string[]) => void;
          readonly notifyTree?: ((change: LongTaskTreeChange) => void) | undefined;
        }
      | undefined;
    longTaskRuns?: Map<string, LongTaskTreeRuns> | undefined;
    agents?: FlowAgentPort | undefined;
    ai?: AiPort | undefined;
    workspaceRootOf: UnitMountDeps['workspaceRootOf'];
  },
): UnitsPlan {
  const store = deps.store ?? createWorkspaceStore({ root: null });
  const missingData = async () => ({
    ok: false as const,
    error: { code: 'invalid-request' as const, message: '没有注入 DataReader：模块只能走 deps.data 读数据' },
  });
  const failEach = async (plan: { readonly steps?: readonly { readonly name: string }[] }) => {
    const steps = Array.isArray(plan?.steps) ? plan.steps : [];
    const out: Record<string, Awaited<ReturnType<typeof missingData>>> = Object.create(null) as Record<
      string,
      Awaited<ReturnType<typeof missingData>>
    >;
    for (const step of steps) {
      if (typeof step?.name === 'string') out[step.name] = await missingData();
    }
    return out;
  };
  const data: DataReader = deps.data ?? {
    read: missingData,
    request: missingData,
    requestMany: async (_recipe, calls) => {
      const out: Record<string, Awaited<ReturnType<typeof missingData>>> = {};
      for (const name of Object.keys(calls)) out[name] = await missingData();
      return out;
    },
    submit: missingData,
    plan: failEach,
    submitPlan: failEach,
  };
  const ownedUnits = deps.ownedUnits ?? (() => []);
  const mounted: MountedUnit[] = [];
  const skipped: Array<{ id: string; missing: readonly string[] }> = [];
  const longTaskRuns = deps.longTaskRuns ?? new Map<string, LongTaskTreeRuns>();
  const failed: UnitFailure[] = [];
  const workspaceRootOf = deps.workspaceRootOf;

  for (const host of units) {
    const readiness = unitReadiness(host.manifest, (dep) => deps.ctx.get(dep));
    if (!readiness.canMount) {
      skipped.push({ id: host.manifest.id, missing: readiness.missingHard });
      continue;
    }
    const unit = host.manifest.id;
    const unitData = scopedDataReader(data, host.manifest.host.origins, host.manifest.host.sites);
    const unitHostKit = createHostKit({
      libInstallCommand: (options) => adaptersOf(deps.ctx).supply.env.libInstallCommand(options),
      surface: deps.surface ?? hostSurface(),
      workspaceRootOf,
      ...(deps.agents === undefined ? {} : { agents: deps.agents }),
      ...(deps.ai === undefined ? {} : { ai: deps.ai }),
      ...(deps.data === undefined ? {} : { data: unitData }),
      ...(deps.drafts === undefined ? {} : { drafts: deps.drafts }),
    });
    const tools = deps.ctx.get('tools');
    const toolNames = toolNameLedgerOf(portOf(deps.ctx, TOOL_NAMES_SERVICE));
    const toolJournal: Array<() => void> = [];
    const declaredNotes = new Set<string>();
    const parsesAt: { current: ParseTable | undefined } = { current: undefined };
    const mountCtx =
      tools === undefined
        ? deps.ctx
        : scopedMountCtx(deps.ctx, tools, toolJournal, declaredNotes, toolNames, () => parsesAt.current);
    const longTasks =
      deps.longTasks === undefined
        ? undefined
        : createLongTaskHost({
            registries: deps.longTasks.registries,
            unit,
            bump: deps.longTasks.bump,
            ...(deps.longTasks.notifyTree === undefined
              ? {}
              : { notifyTree: deps.longTasks.notifyTree }),
          });
    let result: UnitMountResult;
    try {
      const seam = unitSeamOf(deps.seam, unit, host.manifest);
      result = host.face.mount({
        manifest: host.manifest,
        ctx: mountCtx as unknown as HostContext,
        logger: deps.logger,
        manifests: deps.manifests,
        ownedUnits,
        ...(deps.installable === undefined ? {} : { installable: deps.installable }),
        data: unitData,
        ...unitHostKit,
        ...(seam === undefined ? {} : { seam }),
        env: declaredEnvOf(host.manifest),
        ...(deps.libs === undefined ? {} : { libs: deps.libs }),
        ...(deps.git === undefined ? {} : { git: deps.git }),
        ...(deps.commands === undefined ? {} : { commands: deps.commands }),
        ...(deps.probe === undefined ? {} : { probe: deps.probe }),
        ...(deps.values === undefined ? {} : { values: deps.values }),
        ...(deps.bumpFacts === undefined ? {} : { bumpFacts: deps.bumpFacts }),
        ...(longTasks === undefined ? {} : { longTasks: longTasks.host }),
        longTaskRuns: () => longTaskRuns,
        store,
      });
    } catch (error) {
      failed.push({
        id: unit,
        reason: failureReasonOf(error),
        host,
        release: () => {
          for (const dispose of toolJournal.splice(0)) dispose();
          longTasks?.dispose();
        },
      });
      continue;
    }
    parsesAt.current = result.parses;
    const treeRuns = longTasks?.host.runs();
    mounted.push({
      host,
      result: treeRuns === undefined ? result : withRunsRoute(result, unit, treeRuns),
      readiness,
      declaredNotes,
      rollbackTools: () => {
        for (const dispose of toolJournal.splice(0)) dispose();
      },
      disposeLongTasks: () => longTasks?.dispose(),
      ...(treeRuns === undefined ? {} : { treeRuns }),
    });
  }

  return { mounted, skipped, failed };
}
