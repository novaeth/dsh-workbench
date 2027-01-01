import { messageOf } from '@dsh-workbench/shared/host-internal/guards';
import type { DshHostContext } from '@dsh-workbench/shared/host-internal/dsh';
import { now } from '@dsh-workbench/shared/host-internal/runtime';
import {
  GATE_PASS_TTL_MINUTES,
  gatePassInputOf,
  gatePassKeyOf,
  gatePassProblemOfState,
  gatePassStateOf,
  issueGatePass,
  type GatePass,
  type GatePassScope,
} from '@/shared/api/host/diy/diy-gate-pass';
import { toolchainIn, toolchainStampOf } from '@/shared/api/host/diy/diy-toolchain';
import type { BuildToolDeps } from './diy-build';
import { runUnitCli, tailOf } from './diy-build';
import { UNIT_PARAMETERS, unitParseOf } from './diy-unit-param';
import { DIY_OUTPUT as OUTPUT, plainJson } from '../tools/tool-output';
import { text as asText } from '@dsh-workbench/shared/host-internal/guards';
import { jsonOf } from '../diy-browser/browser-result';
import { shellClientEnvOf } from '@/shared/api/host/workbench/shell-client-env';
import { DIY_GATE_TOOL } from '../../unit';
import type { PanelsToolDescriptor } from '../tools/tool-descriptor';

export const GATE_TIMEOUT_MS = 20 * 60 * 1000;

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

export type GateScopeBase = GatePassScope;

export interface GateScope extends GateScopeBase {
  readonly dir: string;
}

export function gateStateOf(gates: GatePassStore, scope: GateScope, now: number): GateState {
  if (scope.dir === '') return { state: 'unknown', problem: '无法判定 —— 模块不在当前工作区' };
  try {
    const located = toolchainIn(scope.workspace, [scope.dir]);
    const input = gatePassInputOf(scope, scope.dir, toolchainStampOf(located?.bin ?? ''));
    const pass = gates.get(gatePassKeyOf(scope));
    const state = gatePassStateOf(pass, input, now);
    if (state.kind === 'fresh' && state.pass !== undefined) {
      return { state: 'fresh', at: state.pass.issuedAt, expiresAt: state.pass.expiresAt };
    }
    const problem = gatePassProblemOfState(state);
    if (problem === undefined) {
      return { state: 'unknown', problem: '无法判定自动检查（没有可用的检查结果）' };
    }
    const at = state.pass === undefined ? undefined : state.pass.issuedAt;
    if (state.kind === 'missing') return { state: 'none', problem };
    if (state.kind === 'expired') {
      return { state: 'expired', problem, ...(at === undefined ? {} : { at }) };
    }
    if (state.kind === 'other-scope') return { state: 'other', problem };
    return { state: 'stale', problem, ...(at === undefined ? {} : { at }) };
  } catch (error) {
    return {
      state: 'unknown',
      problem: `无法判定自动检查（${messageOf(error)}）`,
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
      `结果 ${GATE_PASS_TTL_MINUTES} 分钟内有效，源码、产物或工具链变动、工作台重启后要重新运行。发布时会再运行一次。`,
    parameters: UNIT_PARAMETERS,
    output: OUTPUT,
    parse: unitParseOf(DIY_GATE_TOOL),
    approval: () => ({ kind: 'allow' }),
    async execute(raw, exec, runtime) {
      const { root, found, bin, result } = await runUnitCli(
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
        issueGatePass(gatePassInputOf(scope, found.dir, toolchainStampOf(bin)), now()),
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

export function gateToolRuntimeOf(
  ctx: DshHostContext,
  deps: GateToolDeps,
  gates: GatePassStore,
): GateToolRuntime {
  return { ctx, resolve: deps.resolve, gates };
}
