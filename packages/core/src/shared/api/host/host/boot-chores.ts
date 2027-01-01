import { existsSync } from 'node:fs';
import type { AdapterSet } from '@dsh-workbench/shared/host-internal/adapters';
import type { DshHostContext } from '@dsh-workbench/shared/host-internal/dsh';
import type { ModulePort } from '@dsh-workbench/shared/host-internal/adapters';
import { messageOf } from '@dsh-workbench/shared/host-internal/guards';
import { workbenchRoot, workbenchSelfUpdateMarker } from '@dsh-workbench/shared/host-internal/data';
import {
  nowIso,
  runningVersionOf,
  workbenchBootFile,
  workbenchUpFile,
  writeBootRecord,
} from '@dsh-workbench/shared/host-internal/runtime';
import {
  ensureReleaseAge,
  generationDirOf,
  generationMatchesInstalled,
  reconcileWorkbenchLinks,
  readUpdateJournal,
  recoverUpdateJournal,
  updateJournalFile,
} from '@dsh-workbench/shared/host-internal/supply';
import { resumeQueuedSelfUpdate } from '../release/self-update-resume';
import { settlePendingSelfUpdate } from '../release/self-update-settle';
import { warn } from './host-log';
import { syncModuleRows } from '../module/module-rows-sync';
import { logLineOf } from '@dsh-workbench/shared/host-internal/text';

export interface BootNoteInput {
  readonly version?: string | undefined;
  readonly log?: ((message: string) => void) | undefined;
}

export interface BootChoresInput extends BootNoteInput {
  readonly ctx: DshHostContext;
  readonly supply: Pick<ModulePort, 'startSelfUpdate' | 'installedRoster'> | undefined;
  readonly home: string;
  readonly profileDir: string | null;
}

export function noteBoot(input: BootNoteInput = {}): string | undefined {
  const version = input.version ?? runningVersionOf(import.meta.url);
  if (version !== undefined) {
    try {
      writeBootRecord({ version, at: nowIso(), pid: process.pid }, workbenchBootFile());
    } catch (error) {
      input.log?.(`启动记录没写成：${messageOf(error)}`);
    }
    try {
      if (settlePendingSelfUpdate(version)) input.log?.(`自更新已生效：${version}`);
    } catch (error) {
      input.log?.(`待重启处理没做成：${messageOf(error)}`);
    }
  }
  const journal = updateJournalFile(workbenchRoot());
  try {
    recoverUpdateJournal({
      file: journal,
      bootFile: workbenchBootFile(),
      upFile: workbenchUpFile(),
      markerPath: workbenchSelfUpdateMarker(),
      ...(input.log === undefined ? {} : { log: input.log }),
    });
  } catch (error) {
    input.log?.(`换版日志没处理成：${messageOf(error)}`);
  }
  if (existsSync(journal) && readUpdateJournal(journal) === undefined) {
    input.log?.('换版日志读不出来，这次不动迁移现场；先跑 setup 或看诊断');
  }
  return version;
}

export function bootChores(input: BootChoresInput): string | undefined {
  const version = noteBoot(input);
  if (version !== undefined && input.profileDir !== null) {
    const generationDir = generationDirOf(import.meta.url);
    if (
      generationDir !== undefined &&
      !existsSync(updateJournalFile(workbenchRoot())) &&
      generationMatchesInstalled(input.profileDir, generationDir)
    ) {
      try {
        const aligned = reconcileWorkbenchLinks({ profileDir: input.profileDir, versionDir: generationDir });
        if (aligned.changed.length > 0) input.log?.(`工作台已迁到稳定指针（${aligned.changed.join('、')}）`);
        if (aligned.unsupported.length > 0) {
          input.log?.(`这几条启动期不迁（不是托管链接，或版本目录里没有）：${aligned.unsupported.join('、')}`);
        }
      } catch (error) {
        input.log?.(`工作台指针没迁成：${messageOf(error)}`);
      }
    }
    try {
      ensureReleaseAge({ dir: input.profileDir });
    } catch (error) {
      input.log?.(`放行发布龄没做成：${messageOf(error)}`);
    }
    if (input.supply !== undefined) {
      try {
        const sync = syncModuleRows({
          profileDir: input.profileDir,
          modules: input.supply.installedRoster(input.profileDir).modules(),
        });
        if (sync.added.length > 0 || sync.removed.length > 0) {
          input.log?.(logLineOf(`模块行已同步：添加 ${sync.added.join('、') || '无'}；移除 ${sync.removed.join('、') || '无'}`),
          );
        }
        if (sync.legacy.length > 0) {
          input.log?.(logLineOf(`${sync.legacy.join('、')} 仍声明着 dsh.bundle（旧包兼容，按组合包装载）：请重新发布一版去掉这个字段；下次启动会自动改走模块行`),
          );
        }
        if (sync.stuck.length > 0) {
          input.log?.(logLineOf(`${sync.stuck.join('、')} 还声明着 dsh.bundle，没有为它写模块行：请先在模块自己的仓库里去掉这个字段并重新发布，再迁移`),
          );
        }
      } catch (error) {
        input.log?.(`模块行没有同步：${messageOf(error)}`);
      }
    }
  }
  try {
    resumeQueuedSelfUpdate(input.ctx, { supply: input.supply, home: input.home, profileDir: input.profileDir });
  } catch (error) {
    input.log?.(`未完成的更新未能接续：${messageOf(error)}`);
  }
  return version;
}

export function seedRuntime(ctx: DshHostContext, adapters: AdapterSet, corePackageUrl: string): void {
  try {
    adapters.runtime.seed(ctx, { corePackageUrl, log: (message) => warn(ctx, message) });
  } catch (error) {
    warn(ctx, `运行时自举没做成：${messageOf(error)}`);
  }
}

