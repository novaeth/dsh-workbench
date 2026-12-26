import type { DshHostContext, DshToolRegistry, DshToolRunContext } from '@dsh-workbench/shared/host';
import {
  commandsDigestOf,
  gatePassKeyOf,
  gatePassStateOf,
  issueGatePass,
  type GatePass,
} from '@/shared/api/host/diy/diy-gate-pass';
import type { BuildToolDeps } from './diy-build';
import { runUnitCli, tailOf } from './diy-build';
import { asText, OUTPUT, plainJson } from './diy-context';
import { jsonOf } from '../diy-browser/diy-browser';
import { shellClientEnvOf } from '@/shared/api/host/workbench/shell-client-env';
import { DIY_GATE_TOOL } from '../../unit';
import { requiredTextParse } from '../tools/tool-params';
import type { PanelsToolDescriptor } from '../tools/tool-descriptor';
import { panelsToolDefinitionOf } from '../tools/tool-registry-guard';

export const GATE_TIMEOUT_MS = 20 * 60 * 1000;

export const GATE_COMMANDS = ['build', 'typecheck', 'test', 'selfcheck', 'check', 'design'];

export interface GatePassStore {
  get(key: string): GatePass | undefined;
  set(key: string, pass: GatePass): void;
  delete(key: string): void;
  clear(): void;
}

export function createGatePassStore(): GatePassStore {
  const passes = new Map<string, GatePass>();
  return {
    get: (key) => passes.get(key),
    set: (key, pass) => {
      passes.set(key, pass);
    },
    delete: (key) => {
      passes.delete(key);
    },
    clear: () => {
      passes.clear();
    },
  };
}

export type GateToolDeps = BuildToolDeps;

export type GateState =
  | { readonly state: 'fresh'; readonly at: number; readonly expiresAt: number }
  | {
      readonly state: 'none' | 'stale' | 'expired' | 'other' | 'unknown';
      readonly problem: string;
      readonly at?: number;
    };

export interface GateScopeBase {
  readonly workspace: string;
  readonly unit: string;
  readonly name: string;
}

export interface GateScope extends GateScopeBase {
  readonly dir: string;
}

export function gateStateOf(gates: GatePassStore, scope: GateScope, now: number): GateState {
  if (scope.dir === '') return { state: 'unknown', problem: '无法判定 —— 模块不在当前工作区' };
  const stale = (problem: string, at: number | undefined): GateState => ({
    state: 'stale',
    problem,
    ...(at === undefined ? {} : { at }),
  });
  try {
    const input = { ...scope, root: scope.dir, commands: commandsDigestOf(GATE_COMMANDS) };
    const pass = gates.get(gatePassKeyOf(scope));
    const state = gatePassStateOf(pass, input, now);
    if (state.kind === 'fresh' && state.pass !== undefined) {
      return { state: 'fresh', at: state.pass.issuedAt, expiresAt: state.pass.expiresAt };
    }
    if (state.kind === 'missing') {
      return {
        state: 'none',
        problem: '未运行 —— 先调 workbench_diy_gate（unit=…）；15 分钟内有效，源码、产物或工具链变动、工作台重启后要重新运行',
      };
    }
    if (state.kind === 'expired') {
      return {
        state: 'expired',
        problem: '已过期（超过 15 分钟）—— 重新运行 workbench_diy_gate',
        ...(state.pass === undefined ? {} : { at: state.pass.issuedAt }),
      };
    }
    if (state.kind === 'other-scope') {
      return { state: 'other', problem: '上次是在另一个工作区 / 模块上运行的 —— 重新运行' };
    }
    const at = state.pass?.issuedAt;
    if (state.kind === 'stale-source') return stale('源码在检查之后改过 —— 重新运行 workbench_diy_gate', at);
    if (state.kind === 'stale-artifacts') return stale('产物在检查之后改过 —— 重新运行 workbench_diy_gate', at);
    return stale('工具链在检查之后变过 —— 重新运行 workbench_diy_gate', at);
  } catch (error) {
    return {
      state: 'unknown',
      problem: `无法判定自动检查（${error instanceof Error ? error.message : String(error)}）`,
    };
  }
}

export function clearGatePass(gates: GatePassStore, scope: GateScopeBase): void {
  gates.delete(gatePassKeyOf(scope));
}

export interface GateToolRuntime {
  readonly ctx: DshHostContext;
  readonly resolve: BuildToolDeps['resolve'];
  readonly gates: GatePassStore;
}

const GATE_SPEC = {
  label: '自动检查',
  argv: ['release', '--gate', '--json'],
  timeoutMs: GATE_TIMEOUT_MS,
  contract: true,
  envOf: () => shellClientEnvOf(import.meta.url),
};

export const gateToolDescriptors: readonly PanelsToolDescriptor<GateToolRuntime>[] = [
  {
    name: DIY_GATE_TOOL,
    writes: true,
    description:
      '发布前运行自动检查：构建、类型、测试、自检、模块检查、设计检查六项；' +
      '结果 15 分钟内有效，源码、产物或工具链变动、工作台重启后要重新运行。发布时会再运行一次。',
    parameters: {
      type: 'object',
      properties: { unit: { type: 'string', description: '模块标识（见 workbench_diy_status）。' } },
      required: ['unit'],
      additionalProperties: false,
    },
    output: OUTPUT,
    parse: requiredTextParse(DIY_GATE_TOOL, 'unit', '模块标识；已安装与可用见 workbench_diy_status'),
    approval() {
      return { kind: 'allow' };
    },
    async execute(raw: unknown, exec: DshToolRunContext, runtime: GateToolRuntime) {
      const { root, found, result, toolchain } = await runUnitCli(
        runtime.ctx,
        exec,
        { resolve: runtime.resolve },
        raw,
        GATE_SPEC,
      );
      if (result.exitCode !== 0) {
        const reason = asText(jsonOf(result.stdout)?.['reason']);
        throw new Error(
          reason === ''
            ? `自动检查没通过（exit ${String(result.exitCode)}）：${tailOf(result)}。先修再发布；这次没有发起发布。`
            : `自动检查没通过：${reason}`,
        );
      }
      const scope = { workspace: root, unit: found.unit, name: found.name };
      runtime.gates.set(
        gatePassKeyOf(scope),
        issueGatePass(
          { ...scope, root: found.dir, toolchain: toolchain ?? '', commands: commandsDigestOf(GATE_COMMANDS) },
          Date.now(),
        ),
      );
      return plainJson({
        unit: found.unit,
        path: found.dir,
        passed: true,
        text: '自动检查六项都过了：构建 / 类型 / 测试 / 自检 / 模块检查 / 设计检查。发布时会再运行一次，这次没有发布。',
      });
    },
  },
];

export function registerGateTool(
  ctx: DshHostContext,
  tools: DshToolRegistry,
  deps: GateToolDeps,
  gates: GatePassStore,
): () => void {
  return tools.register(
    panelsToolDefinitionOf(gateToolDescriptors[0] as PanelsToolDescriptor<GateToolRuntime>, {
      ctx,
      resolve: deps.resolve,
      gates,
    }),
  );
}
