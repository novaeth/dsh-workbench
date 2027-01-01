import dayjs from 'dayjs';
import utc from 'dayjs/plugin/utc.js';

dayjs.extend(utc);
import type { SyncState, Toolchain } from '@/shared/api/host/diy/diy-modules';
import { seedLog, workshopDir } from '@dsh-workbench/shared/host-internal/data';
import { now as clockNow } from '@dsh-workbench/shared/host-internal/runtime';

export const SYNC_STALE_MINUTES = 15;
export const SYNC_STALE_MS = SYNC_STALE_MINUTES * 60_000;

function fixText(): string {
  return `   修复方法：在工坊目录中运行一次 pnpm install（${workshopDir()}）。若仍失败，删除该目录后重启工作台（骨架会自动重建；\`packages/\` 下已创建的模块需先保留或另存）。`;
}

function syncingStillRunning(at: string, now: number, windowMs: number): boolean {
  const started = dayjs(at).valueOf();
  if (!Number.isFinite(started)) return true;
  return now - started <= windowMs;
}

function toolchainGap(toolchain: Toolchain | undefined, shellVersion: string): string | undefined {
  if (toolchain === undefined) return undefined;
  const parts: readonly (readonly [string, string])[] = [
    ['core', toolchain.core],
    ['module-tools', toolchain.moduleTools],
    ['shared', toolchain.shared],
  ];
  const gaps = parts.filter((one) => one[1] !== shellVersion);
  return gaps.length === 0 ? undefined : gaps.map((one) => `${one[0]} ${one[1]}`).join(' / ');
}

export function syncNotice(input: {
  readonly sync: SyncState | undefined;
  readonly shellVersion: string | undefined;
  readonly toolchain: Toolchain | undefined;
  readonly now?: number;
  readonly windowMs?: number;
}): string | undefined {
  const { sync, shellVersion, toolchain } = input;
  const now = input.now ?? clockNow();
  const windowMs = input.windowMs ?? SYNC_STALE_MS;
  if (shellVersion === undefined) return undefined;
  const gap = toolchainGap(toolchain, shellVersion);
  if (toolchain !== undefined && gap === undefined) return undefined;
  const about = sync !== undefined && sync.version === shellVersion ? sync : undefined;
  if (about === undefined && gap === undefined) return undefined;
  const where = gap === undefined ? '工坊中读不到那三个包的版本' : `工坊中 ${gap}`;
  if (about !== undefined && about.state === 'failed') {
    return [
      `工坊工具链仍为上一代（${where}；工作台已是 ${shellVersion}）：${about.reason ?? '(未提供原因)'}`,
      fixText(),
    ].join('\n');
  }
  if (about !== undefined && about.state === 'syncing') {
    if (syncingStillRunning(about.at, now, windowMs)) {
      return `工坊工具链正在后台同步到 ${shellVersion}。同步期间按上一代版本运行，无需等待。`;
    }
    return [
      `工坊工具链上次同步未完成（记录停在 ${about.at}，已超过 ${String(Math.round(windowMs / 60_000))} 分钟）：` +
        `${where}；工作台已是 ${shellVersion}。`,
      fixText(),
    ].join('\n');
  }
  if (gap === undefined) return undefined;
  return (
    `工坊工具链仍为上一代（工坊中 ${gap}，工作台 ${shellVersion}）。` +
    `下一轮工作台启动时会同步到 ${shellVersion}；若持续如此，查看工坊的 seed.log（${seedLog()}）。`
  );
}
