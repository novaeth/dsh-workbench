import { messageOf } from '@dsh-workbench/shared/host-internal/guards';
import { basename, dirname } from 'node:path';
import { activeHostLeases, dshRequirementRecordOf, pollUntil } from '@dsh-workbench/shared/host-internal/runtime';
import {
  clearReinstallRecord,
  ensureReleaseAge,
  readReinstallRecord,
  realDirAt,
  reconcileWorkbenchLinks,
  reinstallRecordFile,
  restoreUpdateJournal,
  updateJournalFile,
  writeReinstallRecord,
  writeUpdateJournal,
  type UpdateJournalRecord,
} from '@dsh-workbench/shared/host-internal/supply';
import type { SelfUpdateSteps, SelfUpdateSwitchStep } from './self-update-steps.js';
import { writeCommittedMarker } from './self-update-progress.js';
import { versionGateOf } from './version/version-gate.js';
import {
  carryPreviousVersion,
  flipProfileLinks,
  unmanagedUpdateLinks,
  versionMissingOf,
  versionTreeNoteOf,
} from './version/version-dir.js';
import { switchJournalOf } from './version/version-switch.js';
import { existsSync } from 'node:fs';
import type { SelfUpdateStepContext, StepOutcome, StepRunner } from './self-update-step-types.js';

export const SELF_UPDATE_INUSE_WAIT_MS = 900_000;

export const SELF_UPDATE_INUSE_POLL_MS = 2_000;

export function selfUpdateJournalPath(plan: SelfUpdateSteps): string {
  return updateJournalFile(dirname(plan.markerPath));
}

function writePendingReinstall(plan: SelfUpdateSteps, at: string, log: (message: string) => void): void {
  try {
    const file = reinstallRecordFile(dirname(plan.markerPath));
    writeReinstallRecord(file, {
      schema: 1,
      state: 'pending',
      profile: basename(plan.profileDir),
      profileDir: plan.profileDir,
      version: plan.version,
      from: plan.marker.from,
      at,
    });
  } catch (error) {
    log(`待重装记录没写成（${messageOf(error)}），重启后要靠启动器兜底`);
  }
}

function carryDoneOf(record: UpdateJournalRecord): number {
  return record.carry.filter((item) => !realDirAt(item.from) && existsSync(item.to)).length;
}

const IN_USE_CODES = new Set(['EPERM', 'EBUSY', 'EACCES', 'ENOTEMPTY']);

function inUse(error: unknown): boolean {
  const code = (error as { readonly code?: unknown } | null | undefined)?.code;
  return typeof code === 'string' && IN_USE_CODES.has(code);
}

async function waitOutInUse(
  run: () => void,
  deps: SelfUpdateStepContext['deps'],
  now: () => string,
): Promise<{ readonly ok: true; readonly waited: boolean } | { readonly ok: false; readonly detail: string }> {
  let failed: unknown;
  let waited = false;
  const waitMs = deps.inUseWaitMs ?? SELF_UPDATE_INUSE_WAIT_MS;
  const pollMs = deps.inUsePollMs ?? SELF_UPDATE_INUSE_POLL_MS;
  const reached = await pollUntil(
    () =>
      Promise.resolve()
        .then(() => {
          run();
        })
        .then(
          () => true,
          (error: unknown) => {
            if (!inUse(error)) {
              failed = error;
              return true;
            }
            waited = true;
            return false;
          },
        ),
    {
      waitMs,
      pollMs,
      now: () => Date.parse(now()),
      ...(deps.sleep === undefined ? {} : { sleep: deps.sleep }),
    },
  );
  if (failed !== undefined) return { ok: false, detail: `切换失败：${messageOf(failed)}` };
  if (reached === 'timeout') {
    return {
      ok: false,
      detail: '更新需要先退出正在运行的 Desktop；等待超时仍未退出。请退出后再次点击「更新」。',
    };
  }
  return { ok: true, waited };
}

async function applySwitch(step: SelfUpdateSwitchStep, ctx: SelfUpdateStepContext): Promise<StepOutcome> {
  const { plan, deps, now, log } = ctx;
  const broken = versionMissingOf({ versionDir: plan.versionDir, version: plan.version, packages: plan.packages });
  if (broken.length > 0) {
    return { ok: false, detail: `版本目录不全（${broken.join('、')}），不切过去：${plan.versionDir}` };
  }
  const gate = versionGateOf({
    versionDir: plan.versionDir,
    packages: plan.packages,
    ...(plan.dshVersion === undefined ? {} : { dshVersion: plan.dshVersion }),
    ...(deps.entryProbe === undefined ? {} : { probe: deps.entryProbe }),
  });
  if (!gate.ok) {
    return { ok: false, detail: `新版本没通过切换前检查：${gate.violations.join('；')} —— 不切过去` };
  }
  if (gate.compatibility.verdict === 'incompatible') {
    const need = gate.compatibility.requirements.map((item) => `${item.pkg} 要 ${item.range}`).join('、');
    const requirements = dshRequirementRecordOf(gate.compatibility.requirements);
    return {
      ok: false,
      detail: `新版本跟这一台 dsh ${plan.dshVersion ?? ''} 不兼容（${need}），不切过去`,
      failure: 'incompatible',
      requirements,
      ...(plan.dshVersion === undefined ? {} : { runtimeVersion: plan.dshVersion }),
    };
  }
  if (gate.compatibility.verdict === 'unknown') {
    log(`兼容性未知（${gate.compatibility.reason}），已经做过隔离入口检查`);
  }
  const journalPath = selfUpdateJournalPath(plan);
  let record = switchJournalOf({
    profileDir: step.profileDir,
    versionsDir: plan.versionsDir,
    versionDir: plan.versionDir,
    from: plan.marker.from,
    to: plan.version,
    links: step.links,
    ...(step.carry === undefined ? {} : { carry: step.carry }),
    at: now(),
  });
  try {
    writeUpdateJournal(journalPath, record);
  } catch (error) {
    return { ok: false, detail: `换版事务日志没写上，这一步没动任何东西：${messageOf(error)}` };
  }
  const persist = (patch: Partial<UpdateJournalRecord>): void => {
    const next = { ...record, ...patch, updatedAt: now() };
    try {
      writeUpdateJournal(journalPath, next);
    } catch (error) {
      throw new Error(`换版事务日志没写成：${messageOf(error)}`, { cause: error });
    }
    record = next;
  };
  const flip = deps.flip;
  const recheck = (when: string): void => {
    const missing = versionMissingOf({ versionDir: plan.versionDir, version: plan.version, packages: plan.packages });
    if (missing.length === 0) return;
    const note = versionTreeNoteOf({ versionDir: plan.versionDir, packages: plan.packages });
    throw new Error(`${when}（${missing.join('、')}）${note === '' ? '' : `：${note}`}，按事务日志回到 ${plan.marker.from}`);
  };
  const run = (): void => {
    const hosts = activeHostLeases(step.profileDir).filter((lease) => lease.pid !== plan.requesterPid);
    if (step.waitForHosts === true && hosts.length > 0) {
      throw Object.assign(new Error('这个 profile 还有窗口在用'), { code: 'EBUSY' });
    }
    if (step.carry !== undefined && record.carried < record.carry.length) {
      try {
        carryPreviousVersion({ profileDir: step.profileDir, ...step.carry });
      } finally {
        persist({ state: 'carrying', carried: carryDoneOf(record) });
      }
    }
    recheck('搬完上一版之后版本目录不全');
    if (record.state !== 'flipping') persist({ state: 'flipping' });
    if (flip !== undefined) {
      flip(step.links.slice(record.cursor));
      persist({ cursor: step.links.length });
      recheck('翻完链之后版本目录不全');
      return;
    }
    while (record.cursor < step.links.length) {
      const link = step.links[record.cursor];
      if (link === undefined) break;
      flipProfileLinks([link]);
      persist({ cursor: record.cursor + 1 });
    }
    recheck('翻完链之后版本目录不全');
  };
  const unmanagedBefore = unmanagedUpdateLinks({
    profileDir: step.profileDir,
    versionsDir: plan.versionsDir,
    links: step.links,
  });
  if (unmanagedBefore.length > 0) {
    const restored = restoreUpdateJournal({ record, file: journalPath, log });
    return {
      ok: false,
      detail: `这些依赖不是托管形态，先不切过去：${unmanagedBefore.join('、')}；${restored.ok ? '现场没动' : restored.detail}`,
    };
  }
  const flipped = await waitOutInUse(run, deps, now);
  if (!flipped.ok) {
    const restored = restoreUpdateJournal({ record, file: journalPath, log });
    return { ok: false, detail: `${flipped.detail}；${restored.detail}` };
  }
  try {
    const unmanaged = unmanagedUpdateLinks({
      profileDir: step.profileDir,
      versionsDir: plan.versionsDir,
      links: step.links,
    });
    if (unmanaged.length > 0) {
      throw new Error(`这些依赖不是托管形态，先不切过去：${unmanaged.join('、')}`);
    }
    persist({ state: 'manifest' });
    const aligned = reconcileWorkbenchLinks({
      profileDir: step.profileDir,
      versionDir: plan.versionDir,
      packages: plan.packages,
    });
    if (aligned.unsupported.length > 0) {
      throw new Error(`这些依赖不是托管形态，先不切过去：${aligned.unsupported.join('、')}`);
    }
    if (aligned.changed.length > 0) {
      log(`工作台链接已对齐到 ${plan.version}（${aligned.changed.join('、')}）`);
    }
    writePendingReinstall(plan, now(), log);
    persist({ state: 'committed' });
  } catch (error) {
    const restored = restoreUpdateJournal({ record, file: journalPath, log });
    if (restored.ok && plan.version !== plan.marker.from) {
      try {
        const file = reinstallRecordFile(dirname(plan.markerPath));
        const pending = readReinstallRecord(file);
        if (pending === undefined || pending.version === plan.version) clearReinstallRecord(file);
      } catch (clearError) {
        log(`重新安装记录未清除（${messageOf(clearError)}），下次启动可能多执行一次 install`);
      }
    }
    return { ok: false, detail: `清单、锁或链接没写成（${messageOf(error)}）；${restored.detail}` };
  }
  writeCommittedMarker(plan, now, log);
  ensureReleaseAge({ dir: step.profileDir, packages: plan.packages });
  return {
    ok: true,
    detail: `${
      flipped.waited
        ? `已经指到 ${plan.versionDir}（退出当前进程后切换，重启后生效）`
        : `已经指到 ${plan.versionDir}（重启后生效）`
    }`,
    marks: 'flip',
    committed: true,
  };
}

export const switchStep: StepRunner<'switch'> = { apply: applySwitch };