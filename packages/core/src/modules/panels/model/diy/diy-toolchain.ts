import { join } from 'node:path';
import type { DshHostContext, DshToolRunContext, Seam, ShellResult, WriteIntent } from '@dsh-workbench/shared/host-internal';
import { seamOf } from '@dsh-workbench/shared/host-internal';
import type { DiyModule } from '@/shared/api/host/diy/diy-modules';
import { toolchainBinAmong, toolchainBinOf } from '@/shared/api/host/diy-recon/diy-surface';
import { workspaceOf } from './diy-context';

export interface ToolchainLocation {
  readonly bin: string;
  readonly dir: string;
}

export function toolchainIn(root: string, dirs: readonly string[]): ToolchainLocation | null {
  const bin = toolchainBinAmong(root, dirs);
  if (bin === null) return null;
  const dir = [root, ...dirs].find((one) => toolchainBinOf(one) === bin) ?? root;
  return { bin, dir };
}

export interface ToolchainRun {
  readonly argv?: readonly string[] | undefined;
  readonly command?: string | undefined;
  readonly intent: WriteIntent;
  readonly session?: unknown;
  readonly env?: Readonly<Record<string, string>> | undefined;
  readonly cwd: string;
  readonly timeoutMs: number;
}

export interface UnitToolchain {
  readonly root: string;
  readonly found: DiyModule;
  readonly seam: Seam;
  readonly bin: string;
}

export async function unitToolchainOf(
  ctx: DshHostContext,
  exec: DshToolRunContext,
  resolve: (root: string, raw: unknown) => DiyModule,
  raw: unknown,
  doing: string,
): Promise<UnitToolchain> {
  const { root } = await workspaceOf(ctx, exec);
  const found = resolve(root, raw);
  const seam = seamOf(ctx);
  if (seam === undefined) throw new Error(`本机没有 shell 服务，无法${doing}`);
  const located = toolchainIn(root, [found.dir]);
  if (located === null) {
    throw new Error(
      `找不到 dsh-wb-module（${join(root, 'node_modules')} 下不存在）。先执行 pnpm install。`,
    );
  }
  return { root, found, seam, bin: located.bin };
}

export function toolchainRun(seam: Seam, request: ToolchainRun): Promise<ShellResult> {
  return seam.run({
    ...(request.argv === undefined ? {} : { argv: request.argv }),
    ...(request.command === undefined ? {} : { command: request.command }),
    intent: request.intent,
    ...(request.session === undefined ? {} : { session: request.session }),
    ...(request.env === undefined ? {} : { env: request.env }),
    workdir: request.cwd,
    timeoutMs: request.timeoutMs,
  });
}
