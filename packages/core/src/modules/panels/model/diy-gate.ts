import type { DshHostContext, DshToolRegistry } from '@dsh-workbench/shared/host';
import {
  commandsDigestOf,
  gatePassKeyOf,
  issueGatePass,
  type GatePass,
} from '@/shared/api/host/diy-gate-pass';
import type { BuildToolDeps, UnitCliToolSpec } from './diy-build';
import { tailOf, unitCliTool } from './diy-build';
import { plainJson } from './diy-context';
import { DIY_GATE_TOOL } from '../unit';

export const GATE_TIMEOUT_MS = 20 * 60 * 1000;

export const GATE_COMMANDS = ['build', 'typecheck', 'test', 'selfcheck', 'check', 'design'];

export const GATE_PASSES = new Map<string, GatePass>();

export type GateToolDeps = BuildToolDeps;

const GATE_SPEC: UnitCliToolSpec = {
    name: DIY_GATE_TOOL,
    description:
      '发布前运行自动检查：构建、类型、测试、自检、模块检查、设计检查六项；不发布、不推送。发布时会再运行一次，它只回答现在能不能发。',
    label: '自动检查',
    argv: ['release', '--gate'],
    timeoutMs: GATE_TIMEOUT_MS,
    contract: true,
    done({ root, found, result, toolchain }) {
      if (result.exitCode !== 0) {
        throw new Error(`自动检查没通过（exit ${String(result.exitCode)}）：${tailOf(result)}。先修再发布；这次没有发起发布。`);
      }
      const scope = { workspace: root, unit: found.unit, name: found.name };
      GATE_PASSES.set(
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
};

export function registerGateTool(
  ctx: DshHostContext,
  tools: DshToolRegistry,
  deps: GateToolDeps,
): () => void {
  return unitCliTool(ctx, tools, deps, GATE_SPEC);
}
