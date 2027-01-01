import { join } from 'node:path';
import type { DshHostContext, DshToolRunContext } from '@dsh-workbench/shared/host-internal/base';
import { workbenchRoot } from '@dsh-workbench/shared/host-internal/data';
import { outputTailOf } from '@dsh-workbench/shared/host-internal/platform';
import { noWrite, pathsWrite, workspaceWrite } from '@dsh-workbench/shared/host-internal/seam';
import {
  BUILD_ARTIFACTS,
  buildPushFilesOf,
  buildPushRecordOf,
  releaseContractOfText,
  releaseContractProblemOf,
  writeBuildPush,
} from '@dsh-workbench/shared/host-internal/unit';
import type { WriteIntent } from '@dsh-workbench/shared/host-internal/seam';
import type { DiyModule } from '@/shared/api/host/diy/diy-modules';
import { insideRoot } from '@/shared/api/host/diy/diy-modules';
import { toolchainArgvOf } from '@/shared/api/host/diy/diy-toolchain';
import { DIY_OUTPUT as OUTPUT, plainJson } from '../tools/tool-output';
import { toolchainRun, unitToolchainOf } from './diy-toolchain';
import { DIY_BUILD_TOOL } from '../../unit';
import { requiredTextParse } from '../tools/tool-params';
import type { PanelsToolDescriptor } from '../tools/tool-descriptor';

export const BUILD_TIMEOUT_MS = 10 * 60 * 1000;

const CONTRACT_PROBE_MS = 30 * 1000;

const TAIL_LINES = 4;

export interface BuildToolDeps {
  readonly resolve: (root: string, raw: unknown) => DiyModule;
}

export interface RunEnd {
  readonly exitCode: number | null;
  readonly stdout: string;
  readonly stderr: string;
}

export function tailOf(result: RunEnd): string {
  return outputTailOf(`${result.stderr}\n${result.stdout}`, {
    lines: TAIL_LINES,
    joiner: ' | ',
    trim: 'text',
  });
}

export function failedRunText(result: RunEnd, label: string, hint = ''): string | undefined {
  if (result.exitCode === 0) return undefined;
  const tail = tailOf(result);
  return `${label}未完成（exit ${String(result.exitCode)}）${tail === '' ? '' : `：${tail}`}${hint}`;
}

export function buildScopeOf(input: {
  readonly root: string;
  readonly dir: string;
  readonly session: unknown;
}): { readonly intent: WriteIntent; readonly session?: unknown } {
  if (input.session !== undefined && insideRoot(input.root, input.dir)) {
    return { intent: workspaceWrite(), session: input.session };
  }
  return { intent: pathsWrite(BUILD_ARTIFACTS.map((one) => join(input.dir, one))) };
}

export interface UnitCliSpec {
  readonly label: string;
  readonly argv: readonly string[];
  readonly timeoutMs: number;
  readonly contract?: boolean | undefined;
  readonly envOf?: (() => Readonly<Record<string, string>>) | undefined;
}

export interface UnitCliRun {
  readonly root: string;
  readonly found: DiyModule;
  readonly bin: string;
  readonly result: RunEnd;
}

export async function runUnitCli(
  ctx: DshHostContext,
  exec: DshToolRunContext,
  deps: BuildToolDeps,
  raw: unknown,
  spec: UnitCliSpec,
): Promise<UnitCliRun> {
  const scopeSession = exec.agent?.session;
  const { root, found, seam, bin } = await unitToolchainOf(ctx, exec, deps.resolve, raw, spec.label);
  if (spec.contract === true) {
    const probed = await toolchainRun(seam, {
      argv: [...toolchainArgvOf(bin), 'release', '--contract'],
      intent: noWrite(),
      cwd: found.dir,
      timeoutMs: CONTRACT_PROBE_MS,
    });
    const problem =
      probed.exitCode === 0
        ? releaseContractProblemOf(releaseContractOfText(probed.stdout))
        : releaseContractProblemOf(undefined);
    if (problem !== undefined) throw new Error(problem);
  }
  const scope = buildScopeOf({ root, dir: found.dir, session: scopeSession });
  const env = spec.envOf?.() ?? {};
  const result = await toolchainRun(seam, {
    argv: [...toolchainArgvOf(bin), ...spec.argv],
    intent: scope.intent,
    ...(scope.session === undefined ? {} : { session: scope.session }),
    ...(Object.keys(env).length === 0 ? {} : { env }),
    cwd: found.dir,
    timeoutMs: spec.timeoutMs,
  });
  return { root, found, bin, result };
}

export interface BuildToolRuntime {
  readonly ctx: DshHostContext;
  readonly resolve: BuildToolDeps['resolve'];
}

const BUILD_SPEC: UnitCliSpec = {
  label: '构建',
  argv: ['build', '--no-push'],
  timeoutMs: BUILD_TIMEOUT_MS,
};

export function unitToolOf<Runtime>(tool: {
  readonly name: string;
  readonly description: string;
  readonly execute: (raw: unknown, exec: DshToolRunContext, runtime: Runtime) => Promise<unknown>;
}): PanelsToolDescriptor<Runtime> {
  return {
    name: tool.name,
    writes: true,
    description: tool.description,
    parameters: {
      type: 'object',
      properties: { unit: { type: 'string', description: '模块标识（见 workbench_diy_status）。' } },
      required: ['unit'],
      additionalProperties: false,
    },
    output: OUTPUT,
    parse: requiredTextParse(tool.name, 'unit', '模块标识；已安装与可用见 workbench_diy_status'),
    approval() {
      return { kind: 'allow' };
    },
    execute: tool.execute,
  };
}

export const buildToolDescriptors: readonly PanelsToolDescriptor<BuildToolRuntime>[] = [
  unitToolOf<BuildToolRuntime>({
    name: DIY_BUILD_TOOL,
    description: '改源码后构建一次：产物写入模块目录，投放与热换由宿主侧完成；不要在 shell 里自己跑 build。',
    async execute(raw, exec, runtime) {
      const { root, found, result } = await runUnitCli(
        runtime.ctx,
        exec,
        { resolve: runtime.resolve },
        raw,
        BUILD_SPEC,
      );
      const failed = failedRunText(result, '构建');
      if (failed !== undefined) throw new Error(failed);
      const files = buildPushFilesOf(found.dir);
      if (files.length === 0) {
        throw new Error(`构建结束了，但模块目录里没有产物（${found.dir}）：源入口或 package.json 有问题`);
      }
      const pushed = writeBuildPush(workbenchRoot(), buildPushRecordOf({ unit: found.unit, dir: found.dir, files }));
      const text = [
        `${found.unit}：已构建（${files.map((one) => one.path).join('、')}）`,
        '投放已交给宿主侧：宿主侧秒级热换；改了 client.js 就刷新一次页面。',
      ].join('\n');
      return plainJson({ workspace: root, unit: found.unit, path: found.dir, files, pushed, text });
    },
  }),
];

export function buildToolRuntimeOf(ctx: DshHostContext, deps: BuildToolDeps): BuildToolRuntime {
  return { ctx, resolve: deps.resolve };
}
