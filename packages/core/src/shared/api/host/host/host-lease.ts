import { type DshHostContext } from '@dsh-workbench/shared/host-internal/dsh';
import { PLUGIN_ID } from '@dsh-workbench/shared/host-internal/plugin';
import { workbenchRoot } from '@dsh-workbench/shared/host-internal/data';
import {
  acquireHostLease,
  now,
  pollUntil,
  readUpdateLease,
  updateLeaseActive,
} from '@dsh-workbench/shared/host-internal/runtime';

const REINSTALL_WAIT_MS = 10 * 60_000 + 30_000;

export async function waitOutReinstall(log: (message: string) => void, deadline?: number): Promise<number> {
  const root = workbenchRoot();
  const end = deadline ?? now() + REINSTALL_WAIT_MS;
  if (now() >= end) return end;
  let warned = false;
  const outcome = await pollUntil(
    () => {
      const lease = readUpdateLease(root);
      if (lease?.kind !== 'reinstall' || !updateLeaseActive(root)) return true;
      if (!warned) {
        log('另一个窗口正在重装依赖，等它结束再启动…');
        warned = true;
      }
      return false;
    },
    { waitMs: end - now(), pollMs: 1000, now },
  );
  if (outcome === 'timeout') log('依赖重装还没结束，先继续启动（可能短暂缺包）。');
  return end;
}

export interface HostLeaseInput {
  readonly profileDir: string | null;
  readonly profile: string;
  readonly version?: string | undefined;
  readonly onProblem: (message: string) => void;
}

export function holdHostLeaseEffect(ctx: DshHostContext, input: HostLeaseInput): void {
  ctx.effect(() => holdHostLease(input), `${PLUGIN_ID}: 宿主租约（按 profile 记录活着的窗口）`);
}

export function holdHostLease(input: HostLeaseInput): () => void {
  if (input.profileDir === null || input.profileDir === '') return () => {};
  let release: (() => void) | undefined;
  try {
    release = acquireHostLease({
      profileDir: input.profileDir,
      profile: input.profile,
      ...(input.version === undefined || input.version === '' ? {} : { version: input.version }),
    }).release;
  } catch (error) {
    input.onProblem(`宿主租约没写上（自更新会少一道闸）：${String(error)}`);
    return () => {};
  }
  return () => {
    try {
      release?.();
    } catch (error) {
      input.onProblem(`宿主租约未清除（下次更新会认为它仍在运行）：${String(error)}`);
    }
  };
}
