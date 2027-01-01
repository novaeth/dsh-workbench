import { homedir } from 'node:os';
import { providePort } from '@/kernel/host/host-ports';
import type { DshHostContext, DshSandboxPolicy } from '@dsh-workbench/shared/host-internal/dsh';
import { workbenchRoot } from '@dsh-workbench/shared/host-internal/data';
import {
  WORKBENCH_SEAM,
  createSeam,
  seamModeOf,
  type Seam,
  type SeamPolicy,
} from '@dsh-workbench/shared/host-internal/seam';
import { hostLogOf } from '@dsh-workbench/shared/host-internal/text';

type SandboxSession = NonNullable<Parameters<DshSandboxPolicy['resolve']>[0]>['session'];

export function provideWorkbenchSeam(ctx: DshHostContext): Seam | undefined {
  const shell = ctx.get('shell');
  if (shell === undefined) return undefined;
  const runtimeRoot = workbenchRoot();
  const seam = createSeam({
    shell,
    runtimeRoot,
    realHome: homedir(),
    allowHost: true,
    logger: ctx.logger,
    grantOf: (session): SeamPolicy | undefined => {
      const resolved = ctx.get('sandboxPolicy')?.resolve({ session: session as SandboxSession });
      if (resolved === undefined || resolved.mode === undefined || resolved.workspaceRoot === undefined) {
        return undefined;
      }
      return { mode: seamModeOf(resolved.mode), workspaceRoot: resolved.workspaceRoot };
    },
  });
  providePort(ctx, WORKBENCH_SEAM, seam);
  hostLogOf(ctx).info(`执行缝：产品域 ${runtimeRoot}`);
  return seam;
}
