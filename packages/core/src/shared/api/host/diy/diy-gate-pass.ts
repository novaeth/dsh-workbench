import { createHash } from 'node:crypto';
import {
  artifactDigestOf as artifactDigestFor,
  sourceDigestOf as sourceDigestFor,
} from '@dsh-workbench/shared/host-internal/plugin';

export const GATE_PASS_TTL_MS = 15 * 60 * 1000;

export const GATE_PASS_TTL_MINUTES = GATE_PASS_TTL_MS / 60000;

export const GATE_COMMANDS = ['build', 'typecheck', 'test', 'selfcheck', 'check', 'design'];

function digestOf(text: string): string {
  return createHash('sha256').update(text).digest('hex');
}

export function sourceDigestOf(root: string): string {
  return sourceDigestFor(root, 'gate');
}

export function artifactDigestOf(root: string): string {
  return artifactDigestFor(root, 'gate');
}

export function commandsDigestOf(names: readonly string[]): string {
  return digestOf([...names].join('\n'));
}

export interface GatePassScope {
  readonly workspace: string;
  readonly unit: string;
  readonly name: string;
}

export function gatePassKeyOf(scope: GatePassScope): string {
  return [scope.workspace, scope.unit, scope.name].join('\u0000');
}

export interface GatePass {
  readonly key: string;
  readonly source: string;
  readonly artifacts: string;
  readonly toolchain: string;
  readonly commands: string;
  readonly issuedAt: number;
  readonly expiresAt: number;
}

export interface GatePassInput extends GatePassScope {
  readonly root: string;
  readonly toolchain: string;
  readonly commands: string;
}

export function gatePassInputOf(scope: GatePassScope, root: string, toolchain: string): GatePassInput {
  return { ...scope, root, toolchain, commands: commandsDigestOf(GATE_COMMANDS) };
}

export type GatePassStateKind =
  | 'fresh'
  | 'missing'
  | 'other-scope'
  | 'stale-source'
  | 'stale-artifacts'
  | 'changed-toolchain'
  | 'expired';

export interface GatePassState {
  readonly kind: GatePassStateKind;
  readonly pass?: GatePass;
}

export function issueGatePass(input: GatePassInput, now: number): GatePass {
  return {
    key: gatePassKeyOf(input),
    source: sourceDigestOf(input.root),
    artifacts: artifactDigestOf(input.root),
    toolchain: input.toolchain,
    commands: input.commands,
    issuedAt: now,
    expiresAt: now + GATE_PASS_TTL_MS,
  };
}

export function gatePassProblemOfState(state: GatePassState): string | undefined {
  switch (state.kind) {
    case 'fresh':
      return undefined;
    case 'missing':
      return (
        '这次发布还没有跑过自动检查：先调用 workbench_diy_gate（unit=…）；' +
        `结果 ${GATE_PASS_TTL_MINUTES} 分钟内有效，源码、产物或工具链变动、工作台重启后要重新运行；发布时会再运行一次。`
      );
    case 'other-scope':
      return '这次的自动检查不是这个工作区、这个模块的：重新运行一次 workbench_diy_gate。';
    case 'stale-source':
      return '源码在自动检查之后改过：重新运行一次 workbench_diy_gate 再发。';
    case 'stale-artifacts':
      return '产物在自动检查之后改过：重新运行一次 workbench_diy_gate 再发。';
    case 'changed-toolchain':
      return '工具链在自动检查之后变过：重新运行一次 workbench_diy_gate 再发。';
    case 'expired':
      return `自动检查的结果已经过期（超过 ${GATE_PASS_TTL_MINUTES} 分钟）：重新运行一次 workbench_diy_gate。`;
  }
}

export function gatePassProblemOf(
  pass: GatePass | undefined,
  input: GatePassInput,
  now: number,
): string | undefined {
  return gatePassProblemOfState(gatePassStateOf(pass, input, now));
}

export function gatePassStateOf(
  pass: GatePass | undefined,
  input: GatePassInput,
  now: number,
): GatePassState {
  if (pass === undefined) return { kind: 'missing' };
  if (pass.key !== gatePassKeyOf(input)) return { kind: 'other-scope', pass };
  if (pass.source !== sourceDigestOf(input.root)) return { kind: 'stale-source', pass };
  if (pass.artifacts !== artifactDigestOf(input.root)) return { kind: 'stale-artifacts', pass };
  if (pass.toolchain !== input.toolchain) return { kind: 'changed-toolchain', pass };
  if (now > pass.expiresAt) return { kind: 'expired', pass };
  return { kind: 'fresh', pass };
}
