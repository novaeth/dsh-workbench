import { mkdtempSync, rmSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';
import type { UnitManifest } from '../contract/unit.js';
import type { HostContext, ToolDefinition } from '../contract/unit/module-context.js';
import type { DataFailure, DataReader, DataResult, PlanResults, RecipeCalls, RecipeResults, RequestPlan, RequestRecipe, SubmitPlanOptions } from '../contract/readers/data.js';
import type { GitReader } from '../contract/readers/git.js';
import type { LibReader } from '../contract/readers/lib.js';
import type { LongTaskSnapshot, LongTaskTreeDefinition, LongTaskTreeRegistry } from '../contract/long-task/tree.js';
import { scopedDataReader } from '../host/unit/face/unit-data.js';
import { createHostKit } from '../host/unit/face/host-kit.js';
import type { UnitModuleFace, UnitMountDeps, UnitMountResult } from '../host/unit/face/unit-face.js';
import { UNIT_MOUNT_DEP_NAMES } from '../host/unit/face/unit-mount-deps.js';
import type { LongTaskHost, LongTaskTreeRuns } from '../host/unit/long-task-host.js';
import { declaredEnvOf } from '../host/unit/needs.js';
import { hostSurface } from '../host/platform/integration/host-surface.js';
import type { ModuleStore, WorkspaceStore } from '../host/runtime/fs/workspace-store.js';
import { createSeam } from '../host/seam/run.js';
import { createUnitSeam, type UnitSeam } from '../host/seam/unit-seam.js';
import { createFakeShell } from './host-fakes.js';

export interface UnitMountProbe {
  readonly result: UnitMountResult | undefined;
  readonly error?: string;
  readonly longTasks: readonly unknown[];
  toolNames(): readonly string[];
  toolDefinitions(): readonly unknown[];
  registerTools(): void;
  dispose(): void;
}

type CompleteMountDeps = {
  [K in (typeof UNIT_MOUNT_DEP_NAMES)[number]]-?: UnitMountDeps[K];
};

interface ToolEntry {
  readonly name: string;
  readonly definition: unknown;
  active: boolean;
}

interface ProbeSeam {
  readonly seam: UnitSeam | undefined;
  readonly root: string | undefined;
}

function recordMountError(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function missingData(): DataFailure {
  return {
    ok: false,
    error: { code: 'invalid-request', message: 'gate: 没有注入 DataReader（模块只能通过 deps.data 读取数据）' },
  };
}

function probeDataReader(): DataReader {
  const planFailures = (plan: RequestPlan): PlanResults => {
    const out: Record<string, DataFailure> = {};
    const steps = Array.isArray(plan?.steps) ? plan.steps : [];
    for (const step of steps) {
      if (typeof step?.name === 'string') out[step.name] = missingData();
    }
    return out;
  };
  return {
    read: async <T = unknown>(): Promise<DataResult<T>> => missingData(),
    request: async <T = unknown>(): Promise<DataResult<T>> => missingData(),
    requestMany: async <T = unknown>(_recipe: RequestRecipe, calls: RecipeCalls): Promise<RecipeResults<T>> => {
      const out: Record<string, DataFailure> = {};
      for (const name of Object.keys(calls)) out[name] = missingData();
      return out;
    },
    submit: async <T = unknown>(): Promise<DataResult<T>> => missingData(),
    plan: async (plan: RequestPlan) => planFailures(plan),
    submitPlan: async (plan: RequestPlan, _options: SubmitPlanOptions) => planFailures(plan),
  };
}

function probeStore(): WorkspaceStore {
  const files = new Map<string, unknown>();
  const one = (): ModuleStore => ({
    dir: 'memory',
    read: (name) => (files.has(name) ? files.get(name) : null),
    write: (name, value) => {
      files.set(name, value);
    },
    remove: (name) => {
      files.delete(name);
    },
    list: () => [...files.keys()],
  });
  return { for: () => one(), machine: () => one(), scan: () => [one()] };
}

function probeLibs(): LibReader {
  return {
    load: async <T = unknown>(): Promise<T> => {
      throw new Error('gate: libs 未装');
    },
  };
}

function probeGit(): GitReader {
  return {
    origin: async () => ({ kind: 'no-origin' }),
    branch: async () => ({ kind: 'no-branch' }),
    head: async () => ({ kind: 'no-head' }),
  };
}

function probeLongTasks(definitions: unknown[]): { readonly host: LongTaskHost; dispose(): void } {
  const empty: readonly LongTaskSnapshot[] = [];
  const runs: LongTaskTreeRuns = {
    recent: () => empty,
    current: () => empty,
    snapshot: () => null,
    stop: () => false,
    seen: () => false,
    recheck: () => false,
    answer: () => false,
    stoppableOf: () => false,
  };
  const host: LongTaskHost = {
    define<S>(definition: LongTaskTreeDefinition<S>): LongTaskTreeRegistry<S> {
      definitions.push(definition);
      const snapshot: LongTaskSnapshot = {
        id: '',
        key: definition.key,
        workspace: '',
        target: '',
        status: 'ok',
        progress: { done: 0, total: 0 },
        stages: [],
        startedAt: '',
        at: '',
        seen: false,
      };
      return {
        key: definition.key,
        stoppable: definition.stoppable === true,
        start: () => snapshot,
        rebind: () => {},
        snapshot: () => null,
        current: () => empty,
        live: () => empty,
        recent: () => empty,
        stop: () => false,
        seen: () => false,
        recheck: () => false,
        answer: () => false,
        onChange: () => () => {},
      };
    },
    treeSnapshots: () => empty,
    runs: () => runs,
  };
  return { host, dispose: () => {} };
}

function probeShell(): unknown {
  return {
    resolve: () => undefined,
    execute: async () => ({
      result: async () => ({
        exitCode: null,
        timedOut: false,
        aborted: false,
        stdout: { text: '', truncated: false },
        stderr: { text: '', truncated: false },
      }),
    }),
  };
}

function probeWorkspaceRegistry(): unknown {
  return {
    get: () => undefined,
    resolveByPath: async () => undefined,
    create: async () => undefined,
  };
}

function createProbeSeam(manifest: UnitManifest): ProbeSeam {
  const declared = manifest.host.writes ?? [];
  if (declared.length === 0) return { seam: undefined, root: undefined };
  const root = mkdtempSync(join(tmpdir(), 'dsh-wb-mount-probe-'));
  const base = createSeam({
    shell: createFakeShell().shell,
    runtimeRoot: root,
    realHome: homedir(),
  });
  const seam = createUnitSeam({
    seam: base,
    unit: manifest.id,
    runtimeRoot: root,
    declared,
    realHome: homedir(),
  });
  return { seam, root };
}

function createToolRegistry(entries: ToolEntry[], journal: Array<() => void>) {
  return {
    register(definition: ToolDefinition): () => void {
      const name = typeof definition?.name === 'string' ? definition.name : '';
      const entry: ToolEntry = { name, definition, active: true };
      entries.push(entry);
      let active = true;
      const dispose = (): void => {
        if (!active) return;
        active = false;
        entry.active = false;
      };
      journal.push(dispose);
      return dispose;
    },
  };
}

function probeContext(
  services: Readonly<Record<string, unknown>>,
  effects: Array<() => void>,
): HostContext {
  return {
    get: ((name: string) => services[name]) as HostContext['get'],
    effect: (effect) => {
      const cleanup = effect();
      if (typeof cleanup === 'function') effects.push(cleanup);
      return undefined;
    },
    logger: { warn: () => {}, info: () => {} },
  };
}

function assertDepKeys(deps: object): void {
  const expected = new Set<string>(UNIT_MOUNT_DEP_NAMES);
  const actual = new Set(Object.keys(deps));
  const missing = [...expected].filter((name) => !actual.has(name));
  const extra = [...actual].filter((name) => !expected.has(name));
  if (missing.length > 0 || extra.length > 0) {
    throw new Error(
      `挂载探针的 deps 与 UNIT_MOUNT_DEP_NAMES 不一致：缺 [${missing.join(', ')}]、多 [${extra.join(', ')}]`,
    );
  }
}

export function probeUnitMount(face: UnitModuleFace, manifest: UnitManifest): UnitMountProbe {
  if (typeof face?.mount !== 'function') {
    return {
      result: undefined,
      error: '宿主面没有 mount(deps)',
      longTasks: [],
      toolNames: () => [],
      toolDefinitions: () => [],
      registerTools: () => {},
      dispose: () => {},
    };
  }
  const definitions: unknown[] = [];
  const effects: Array<() => void> = [];
  const toolJournal: Array<() => void> = [];
  const toolEntries: ToolEntry[] = [];
  const toolDisposers: Array<() => void> = [];
  const longTasks = probeLongTasks(definitions);
  const probeSeam = createProbeSeam(manifest);
  const toolRegistry = createToolRegistry(toolEntries, toolJournal);
  const ctx = probeContext(
    {
      tools: toolRegistry,
      shell: probeShell(),
      workspaceRegistry: probeWorkspaceRegistry(),
    },
    effects,
  );
  const released = new Set<() => void>();
  let finished = false;
  let rootRemoved = false;
  const release = (dispose: () => void): void => {
    if (released.has(dispose)) return;
    released.add(dispose);
    dispose();
  };
  const releaseEffects = (): void => {
    for (const cleanup of effects.splice(0).reverse()) release(cleanup);
  };
  const cleanup = (rollback: boolean): void => {
    if (finished) return;
    finished = true;
    if (rollback) {
      for (const dispose of toolJournal.splice(0)) release(dispose);
    } else {
      for (const dispose of toolDisposers.splice(0)) release(dispose);
    }
    releaseEffects();
    longTasks.dispose();
    if (!rootRemoved && probeSeam.root !== undefined) {
      rootRemoved = true;
      rmSync(probeSeam.root, { recursive: true, force: true });
    }
  };
  const data = scopedDataReader(probeDataReader(), manifest.host.origins, manifest.host.sites);
  const kit = createHostKit({
    libInstallCommand: () => '',
    surface: hostSurface(),
    workspaceRootOf: async () => null,
    data,
    ...(probeSeam.seam === undefined ? {} : { seam: probeSeam.seam }),
  });
  const deps = {
    ...kit,
    manifest,
    ctx,
    logger: { warn: () => {}, info: () => {} },
    manifests: () => [],
    ownedUnits: () => [],
    installable: () => [],
    data,
    env: declaredEnvOf(manifest),
    libs: probeLibs(),
    git: probeGit(),
    commands: undefined,
    store: probeStore(),
    values: undefined,
    probe: undefined,
    bumpFacts: undefined,
    longTasks: longTasks.host,
    longTaskRuns: () => new Map<string, LongTaskTreeRuns>(),
    seam: probeSeam.seam,
    ai: kit.ai,
    drafts: kit.drafts,
  } satisfies CompleteMountDeps;
  try {
    assertDepKeys(deps);
  } catch (caught) {
    cleanup(true);
    throw caught;
  }
  let result: UnitMountResult | undefined;
  let error: string | undefined;
  try {
    result = face.mount(deps);
  } catch (caught) {
    error = recordMountError(caught);
    cleanup(true);
  }
  let registerCalled = false;
  return {
    result,
    ...(error === undefined ? {} : { error }),
    longTasks: definitions,
    toolNames: () =>
      toolEntries
        .filter((entry) => entry.active && entry.name !== '')
        .map((entry) => entry.name),
    toolDefinitions: () => toolEntries.filter((entry) => entry.active).map((entry) => entry.definition),
    registerTools() {
      if (result === undefined || registerCalled) return;
      registerCalled = true;
      try {
        const returned = result.registerTools();
        toolDisposers.push(...returned);
      } catch (caught) {
        cleanup(true);
        throw caught;
      }
    },
    dispose() {
      cleanup(false);
    },
  };
}
