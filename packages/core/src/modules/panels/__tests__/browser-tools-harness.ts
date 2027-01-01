import { afterEach } from 'vitest';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { DshHostContext, DshToolDefinition, DshToolRegistry, DshToolRunContext } from '@dsh-workbench/shared/host-internal/dsh';
import { WORKBENCH_ADAPTERS } from '@dsh-workbench/shared/host-internal/adapters';
import { DIY_DEBUG_SERVICE } from '@dsh-workbench/shared/host-internal/runtime';
import { UNITS_SERVICE } from '@dsh-workbench/shared/host-internal/unit';
import { createDebugStore } from '@dsh-workbench/shared/host-internal/diy';
import { createSeam } from '@dsh-workbench/shared/host-internal/seam';
import { opencliSurface } from './test-adapters';
import { fakeBrowserBridgeOf } from './fake-browser-bridge';
import { registerPanelsToolSurface } from '../model/tools/tool-surface';
import type { RecordSession } from '../model/diy-record/diy-record-tab';
import { fakeWorkspace, fakeWorkspaceRegistry } from './fake-workspace-registry';

export const PAGE = JSON.stringify({
  plugin: '@dsh-workbench/core',
  pid: 1,
  url: 'https://workbench.example/',
  open: true,
  shown: true,
  title: 't',
});

export interface Outcome {
  readonly workshop?: string;
  readonly unit?: string;
  readonly session?: string;
  readonly opened?: boolean;
  readonly verb: string;
  readonly argv: readonly string[];
  readonly ok: boolean;
  readonly exitCode: number | null;
  readonly timedOut: boolean;
  readonly truncated: boolean;
  readonly stdout: string;
  readonly stderr: string;
  readonly file?: string;
  readonly cropped?: boolean;
  readonly cropReason?: string;
}

interface Answer {
  readonly stdout?: string;
  readonly stderr?: string;
  readonly exitCode?: number | null;
  readonly timedOut?: boolean;
  readonly truncated?: boolean;
}

export function createBrowserRig() {
  const roots: string[] = [];

  afterEach(() => {
    while (roots.length > 0) {
      const root = roots.pop();
      if (root !== undefined) rmSync(root, { recursive: true, force: true });
    }
    delete process.env.DSH_WORKBENCH_HOME;
  });

  function browserRig(plan: {
    readonly pact?: boolean;
    readonly scaffold?: boolean;
    readonly record?: RecordSession;
    readonly answer: (line: string, index: number) => Answer;
  }) {
    const root = mkdtempSync(join(tmpdir(), 'wb-browser-tools-'));
    roots.push(root);
    process.env.DSH_WORKBENCH_HOME = join(root, 'workbench');
    const workshop = join(root, 'workbench', 'diy');
    const profile = join(root, 'profiles', 'workbench');
    const packages = join(workshop, 'packages');
    mkdirSync(profile, { recursive: true });
    if (plan.scaffold !== false) {
      mkdirSync(workshop, { recursive: true });
      writeFileSync(join(workshop, 'pnpm-workspace.yaml'), 'packages:\n  - packages/*\n');
      const dir = join(packages, 'module-demo');
      mkdirSync(dir, { recursive: true });
      writeFileSync(
        join(dir, 'package.json'),
        JSON.stringify({
          name: '@dsh-workbench/module-demo',
          version: '0.0.0',
          dsh: { workbench: { unit: 'demo' } },
        }),
      );
    }
    const commands: string[] = [];
    let index = 0;
    const shell = {
      resolve(request: { command: string }) {
        commands.push(request.command);
        return request;
      },
      async execute() {
        const line = commands[commands.length - 1] ?? '';
        const answer = plan.answer(line, index);
        index += 1;
        return {
          result: async () => ({
            exitCode: answer.exitCode === undefined ? 0 : answer.exitCode,
            timedOut: answer.timedOut ?? false,
            aborted: false,
            stdout: { text: answer.stdout ?? '', truncated: answer.truncated ?? false },
            stderr: { text: answer.stderr ?? '', truncated: false },
          }),
        };
      },
    };
    const seam = createSeam({
      shell: shell as never,
      runtimeRoot: join(root, 'workbench'),
      grantOf: () => ({ mode: 'workspace-write', workspaceRoot: workshop }),
    });
    const registered: DshToolDefinition[] = [];
    const registry = {
      register(definition: DshToolDefinition) {
        registered.push(definition);
        return () => {};
      },
    };
    const store = createDebugStore();
    if (plan.pact !== false) {
      store.begin({
        sessionId: 's1',
        workspacePath: workshop,
        title: '工坊',
        board: workshop,
        unit: 'demo',
        name: 'demo',
        now: Date.now(),
      });
    }
    const ctx = {
      get: (key: string) => {
        if (key === 'tools') return registry as unknown as DshToolRegistry;
        if (key === 'shell') return shell;
        if (key === 'workbenchSeam') return seam;
        if (key === UNITS_SERVICE) {
          return { all: () => [{ unit: 'demo' }], refusals: () => [] };
        }
        if (key === DIY_DEBUG_SERVICE) return store;
        if (key === WORKBENCH_ADAPTERS) {
          return {
            runtime: {
              commandSurface: () => opencliSurface,
              browserBridge: () => fakeBrowserBridgeOf(seam, 'opencli'),
              capabilities: () => ({ browserBridge: true }),
            },
          } as never;
        }
        if (key === 'dshHomePath') return (relative: string) => join(root, relative);
        if (key === 'workspaceRegistry') return fakeWorkspaceRegistry(fakeWorkspace(workshop));
        if (key === 'profileContext') return { dir: profile };
        return undefined;
      },
      logger: { info: () => {}, warn: () => {} },
    } as unknown as DshHostContext;
    const disposers = registerPanelsToolSurface(
      ctx,
      { state: { record: plan.record } } as never,
      ['browser'],
    );
    const exec = { agent: { session: { id: 's1', header: { cwd: workshop } } } } as unknown as DshToolRunContext;
    const toolOf = (name: string): DshToolDefinition => {
      const found = registered.find((one) => one.name === name);
      if (found === undefined) {
        throw new Error(`没有注册 ${name}（注册了：${registered.map((one) => one.name).join(', ')}）`);
      }
      return found;
    };
    return {
      root,
      workshop,
      packages,
      commands,
      registered,
      ctx,
      exec,
      tool: toolOf,
      dispose: () => {
        for (const one of disposers) one();
      },
    };
  }

  async function run(
    rig: ReturnType<typeof browserRig>,
    tool: string,
    raw: Record<string, unknown>,
  ): Promise<Outcome> {
    return (await rig.tool(tool).execute(raw, rig.exec)) as unknown as Outcome;
  }

  return { browserRig, run };
}
