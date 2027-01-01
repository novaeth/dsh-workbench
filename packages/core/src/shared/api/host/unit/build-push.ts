import { readFileSync, readdirSync, statSync, watch } from 'node:fs';
import { join } from 'node:path';
import { PLUGIN_ID } from '@dsh-workbench/shared/host-internal/plugin';
import { workbenchRoot } from '@dsh-workbench/shared/host-internal/data';
import { systemTimers, writeTextFile } from '@dsh-workbench/shared/host-internal/runtime';
import { buildPushOf, buildPushDirOf } from '@dsh-workbench/shared/host-internal/unit';
import type { DshHostContext } from '@dsh-workbench/shared/host-internal/dsh';
import type { BuildPush } from '@dsh-workbench/shared/host-internal/unit';
import type { UnitApplyRecord } from '@/kernel/host/unit-registry';
import { createBuildApplier, installedBuildTargets, type BuildApplyOutcome } from './unit-builds';
import { createLifetime } from '@dsh-workbench/shared/host';
import { hostLogOf } from '@dsh-workbench/shared/host-internal/text';

const KEEP_FILE = '.keep';

export interface BuildPushWatchOptions {
  readonly onPush: (push: BuildPush) => void;
  readonly logger?: { warn?(message: string): void } | undefined;
  readonly settleMs?: number | undefined;
}

function stampsOf(dir: string, logger: BuildPushWatchOptions['logger']): Map<string, number> {
  const stamps = new Map<string, number>();
  let names: readonly string[];
  try {
    names = readdirSync(dir);
  } catch (error) {
    logger?.warn?.('无法读取构建推送目录 ' + dir + '：' + String(error));
    return stamps;
  }
  for (const name of names) {
    if (!name.endsWith('.json')) continue;
    try {
      stamps.set(name, statSync(join(dir, name)).mtimeMs);
    } catch (error) {
      logger?.warn?.('无法读取构建推送状态 ' + name + '：' + String(error));
    }
  }
  return stamps;
}

export function watchBuildPush(dir: string, options: BuildPushWatchOptions): () => void {
  const settleMs = options.settleMs ?? 100;
  try {
    writeTextFile(join(dir, KEEP_FILE), '');
  } catch (error) {
    options.logger?.warn?.('无法创建构建推送目录 ' + dir + '：' + String(error));
    return () => {};
  }

  const seen = stampsOf(dir, options.logger);
  let timer: unknown | null = null;
  const lifetime = createLifetime();

  const drain = (): void => {
    const current = stampsOf(dir, options.logger);
    for (const [name, at] of current) {
      const before = seen.get(name);
      seen.set(name, at);
      if (before !== undefined && at <= before) continue;
      let parsed: unknown;
      try {
        parsed = JSON.parse(readFileSync(join(dir, name), 'utf8'));
      } catch (error) {
        options.logger?.warn?.('无法读取构建推送 ' + name + '：' + String(error));
        continue;
      }
      const push = buildPushOf(parsed);
      if (push === undefined) {
        options.logger?.warn?.('构建推送缺少 unit（' + name + '）：跳过');
        continue;
      }
      options.onPush(push);
    }
    for (const name of [...seen.keys()]) {
      if (!current.has(name)) seen.delete(name);
    }
  };

  const schedule = (): void => {
    if (lifetime.disposed) return;
    if (timer !== null) systemTimers.clearTimeout(timer);
    timer = systemTimers.setTimeout(() => {
      timer = null;
      if (!lifetime.disposed) drain();
    }, settleMs);
  };

  let watcher: ReturnType<typeof watch>;
  try {
    watcher = watch(dir, { persistent: false });
  } catch (error) {
    options.logger?.warn?.('无法监听构建推送目录 ' + dir + '：' + String(error));
    return () => {};
  }
  watcher.on('error', (error) => {
    options.logger?.warn?.('构建推送监听出错：' + String(error));
  });
  watcher.on('change', schedule);
  lifetime.onDispose(() => {
    if (timer !== null) systemTimers.clearTimeout(timer);
    watcher.close();
  });

  return () => {
    lifetime.dispose();
  };
}

export interface BuildPushMountOptions {
  readonly ctx: DshHostContext;
  readonly units: { noteApply(unit: string, record: UnitApplyRecord): void };
  readonly apply: () => Promise<BuildApplyOutcome>;
  readonly profileDir: string | null;
  readonly outbox?: string | undefined;
}

export function mountBuildPush(options: BuildPushMountOptions): void {
  const logger = options.ctx.logger === undefined ? undefined : hostLogOf(options.ctx);
  const applier = createBuildApplier({
    targets: () => installedBuildTargets(options.profileDir, (message) => logger?.warn?.(message)),
    apply: options.apply,
    record: (unit, record) => options.units.noteApply(unit, record),
    ...(logger === undefined ? {} : { logger }),
  });
  const close = watchBuildPush(options.outbox ?? buildPushDirOf(workbenchRoot()), {
    onPush: (push) => applier.push(push.unit),
    ...(logger === undefined ? {} : { logger }),
  });
  options.ctx.effect(
    () => () => {
      close();
      applier.dispose();
    },
    `${PLUGIN_ID}: 构建推送（模块构建完成后直接应用，不轮询）`,
  );
}
