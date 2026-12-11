import { join } from 'node:path';
import type { DshHostContext, DshToolRegistry, DshToolRunContext } from '@dsh-workbench/shared/host';
import {
  BUILD_ARTIFACTS,
  buildPushFilesOf,
  buildPushRecordOf,
  pathsWrite,
  workbenchRoot,
  workspaceWrite,
  writeBuildPush,
  type WriteIntent,
} from '@dsh-workbench/shared/host';
import type { DiyModule } from '@/shared/api/host/diy-modules';
import { insideRoot } from '@/shared/api/host/diy-modules';
import { toolchainArgvOf } from '@/shared/api/host/diy-surface';
import { plainJson, unitTool } from './diy-context';
import { toolchainRun, unitToolchainOf } from './diy-toolchain';
import { DIY_BUILD_TOOL } from '../unit';

export const BUILD_TIMEOUT_MS = 10 * 60 * 1000;

const TAIL_LINES = 4;

export interface BuildToolDeps {
  readonly resolve: (root: string, raw: unknown) => DiyModule;
}

interface RunEnd {
  readonly exitCode: number | null;
  readonly stdout: string;
  readonly stderr: string;
}

function tailOf(result: RunEnd): string {
  return `${result.stderr}\n${result.stdout}`
    .trim()
    .split('\n')
    .slice(-TAIL_LINES)
    .join(' | ');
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

export function registerBuildTool(
  ctx: DshHostContext,
  tools: DshToolRegistry,
  deps: BuildToolDeps,
): () => void {
  const buildTool = unitTool({
    name: DIY_BUILD_TOOL,
    description:
      '改了模块源码后构建一次：产物写进模块目录，投放与热换交给宿主侧；不要在 shell 里自己跑 build。',
    unitHint: '模块标识（workbench_diy_status 会给出）。',
    required: true,
    async run(raw: unknown, exec: DshToolRunContext) {
      const scopeSession = exec.agent?.session;
      const { root, found, seam, bin } = await unitToolchainOf(ctx, exec, deps.resolve, raw, '构建');
      const scope = buildScopeOf({ root, dir: found.dir, session: scopeSession });
      const result = await toolchainRun(
        seam,
        {
          argv: [...toolchainArgvOf(bin), 'build', '--no-push'],
          intent: scope.intent,
          ...(scope.session === undefined ? {} : { session: scope.session }),
          cwd: found.dir,
          timeoutMs: BUILD_TIMEOUT_MS,
        },
      );
      const tail = tailOf(result);
      if (result.exitCode !== 0) {
        throw new Error(`构建没走通（exit ${String(result.exitCode)}）${tail === '' ? '' : `：${tail}`}`);
      }
      const files = buildPushFilesOf(found.dir);
      if (files.length === 0) {
        throw new Error(`构建结束了，但模块目录里没有产物（${found.dir}）：源入口或 package.json 有问题`);
      }
      const pushed = writeBuildPush(workbenchRoot(), buildPushRecordOf({ unit: found.unit, dir: found.dir, files }));
      const text = [
        `${found.unit}：已构建（${files.map((one) => one.path).join('、')}）`,
        '投放已交给宿主侧：面板里的卡片会自动热换；改了 client.js 就刷新一次页面。',
      ].join('\n');
      return plainJson({ workspace: root, unit: found.unit, path: found.dir, files, pushed, text });
    },
  });

  return tools.register(buildTool);
}
