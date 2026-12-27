import type { WorkbenchSelfUpdate, WorkbenchVersion } from '@dsh-workbench/shared/contract/protocol/bundle-install';
import {
  selfUpdateMark,
  selfUpdateNote,
  selfUpdateSlow,
  selfUpdateSwapping,
  type SelfUpdateMark,
} from '../market-state/market-settle';
import { finalizeRow } from './market-row-projection';
import type { MarketHint, MarketNote, MarketRow, MarketRowAction } from './market-row-types';
import { updateBlockHintOf } from './market-update-block';

export const WORKBENCH_ROW_ID = 'workbench:self';

export const WORKBENCH_TITLE_KEY = 'panels.market.workbenchName';

const RESULT_KINDS: ReadonlySet<SelfUpdateMark['kind']> = new Set(['restored', 'failed']);

function brokenRow(version: WorkbenchVersion): MarketRow {
  const command = version.rescue ?? '';
  return finalizeRow({
    id: WORKBENCH_ROW_ID,
    kind: 'workbench',
    titleKey: WORKBENCH_TITLE_KEY,
    broken: true,
    state: 'broken',
    canInstall: false,
    canUpdate: false,
    canUninstall: false,
    updateFix: false,
    updateDependency: false,
    askAgent: false,
    installDeps: false,
    removeViaBundle: false,
    ...(version.spec === undefined ? {} : { spec: version.spec }),
    note:
      command === ''
        ? { key: 'panels.market.workbenchBrokenNoFix', params: {}, tone: 'alert' }
        : { key: 'panels.market.workbenchBroken', params: { command }, tone: 'alert' },
    problem:
      command === ''
        ? { kind: 'workbench-broken' as const }
        : { kind: 'workbench-broken' as const, command },
    pkg: version.pkg,
  });
}

export function workbenchRow(
  version: WorkbenchVersion | null | undefined,
  selfUpdate?: WorkbenchSelfUpdate | null,
  toldAt?: string | null,
  now: number = Date.now(),
): MarketRow | undefined {
  if (version === null || version === undefined) return undefined;
  if (version.broken === true) return brokenRow(version);
  if (version.installed === '') return undefined;
  const mark = selfUpdateMark({ update: selfUpdate, toldAt });
  const local = version.local === true;
  const retry = !local && mark !== undefined && RESULT_KINDS.has(mark.kind);
  const swapping = selfUpdateSwapping(selfUpdate);
  const busy = selfUpdate?.busy === true;
  const running = version.running;
  const older = !local && version.diskOlder === true && running !== undefined;
  const latest = local ? undefined : version.latest;
  const learned =
    latest !== undefined &&
    selfUpdate?.state === 'failed' &&
    selfUpdate.failure === 'incompatible' &&
    selfUpdate.to === latest &&
    selfUpdate.requirements !== undefined &&
    selfUpdate.runtimeVersion !== undefined &&
    selfUpdate.runtimeVersion === version.dshVersion
      ? {
          kind: 'incompatible' as const,
          requirements: selfUpdate.requirements,
          ...(selfUpdate.runtimeVersion === undefined ? {} : { runtimeVersion: selfUpdate.runtimeVersion }),
        }
      : undefined;
  const latestBlocked = learned ?? version.latestBlocked;
  const latestBlocking =
    latestBlocked === undefined || latestBlocked.kind === 'unverified' ? undefined : latestBlocked;
  const target = older ? (latest !== undefined && latestBlocking === undefined ? latest : running) : latest;
  const update =
    target !== undefined && target !== version.installed
      ? { installed: version.installed, latest: target }
      : undefined;
  const staleNote = mark !== undefined && mark.kind === 'pending-restart' && update !== undefined;
  const reinstallNote = reinstallNoteOf(selfUpdate);
  const updateNote = mark === undefined || staleNote ? undefined : selfUpdateNote(mark, selfUpdate);
  const stopped = mark?.kind === 'failed' || mark?.kind === 'restored' ? mark : undefined;
  const stopDetail = selfUpdate?.tail ?? stopped?.fix ?? '';
  const progress = swapping ? selfUpdate?.progress : undefined;
  const slow = progress === undefined ? false : selfUpdateSlow(selfUpdate, now);
  const busyNote: MarketNote | undefined =
    busy && !swapping && progress === undefined
      ? { key: 'panels.market.selfUpdateBusy', params: {}, tone: 'plain' }
      : undefined;
  const olderNote: MarketNote | undefined = older
    ? {
        key: 'panels.market.olderOnDiskNote',
        params: {},
        tone: 'alert',
      }
    : undefined;
  const note =
    olderNote ??
    (reinstallNote !== undefined && (updateNote === undefined || updateNote.tone !== 'alert')
      ? reinstallNote
      : (updateNote ?? busyNote));
  const blocked = older || update === undefined ? undefined : latestBlocked;
  const blocking = older || update === undefined ? undefined : latestBlocking;
  const blockedHint: MarketHint | undefined =
    blocked === undefined ? undefined : updateBlockHintOf(blocked);
  const stale =
    !swapping &&
    !older &&
    !local &&
    update === undefined &&
    running !== undefined &&
    running !== version.installed;
  const followUp = version.followUp;
  const followUpState = !swapping && !older && !stale && followUp !== undefined;
  const rowState = older
    ? 'older-on-disk'
    : stale
      ? 'pending-restart'
      : followUpState
        ? 'pending-followup'
        : update === undefined
          ? 'installed'
          : 'outdated';
  const level = rowState === 'installed' ? 'usable' : 'attention';
  const blockedNotice =
    blocked === undefined
      ? undefined
      : blocked.kind === 'needs-workbench'
        ? 'panels.market.notice.needsWorkbench'
        : blocked.kind === 'incompatible'
          ? 'panels.market.notice.needsDsh'
          : 'panels.market.notice.unverifiedVersion';
  return finalizeRow({
    id: WORKBENCH_ROW_ID,
    kind: 'workbench',
    titleKey: WORKBENCH_TITLE_KEY,
    state: rowState,
    ...(rowState === 'installed' ? {} : { level }),
    ...(older ? { stateKey: 'panels.market.pendingRestartState' } : {}),
    ...(older
      ? { noticeKey: 'panels.market.notice.restartRollback', noticeParams: { version: version.installed } }
      : blockedNotice === undefined
        ? {}
        : {
            noticeKey: blockedNotice,
            ...(blocked?.requirements === undefined || blocked.runtimeVersion === undefined
              ? {}
              : {
                  noticeParams: {
                    requirement: Object.values(blocked.requirements)[0] ?? '',
                    runtime: blocked.runtimeVersion,
                  },
                }),
          }),
    ...(!local && rowState !== 'pending-restart' ? { canCheckUpdate: true } : {}),
    ...(local ? { local: true } : {}),
    ...(stale || followUpState || blockedHint === undefined ? {} : { hint: blockedHint }),
    ...(note === undefined ? {} : { note }),
    version: {
      installed: version.installed,
      ...(target === undefined ? {} : { latest: target }),
    },
    ...(update === undefined
      ? {}
      : { moduleUpdate: { ...update, ...(blocked === undefined ? {} : { blocked }) } }),
    ...(followUp === undefined ? {} : { followUp }),
    ...(followUpState ? { hint: { key: 'panels.market.migrationHint' } } : {}),
    ...(stopped === undefined
      ? {}
      : { problem: { kind: 'self-update' as const, ...(stopDetail === '' ? {} : { detail: stopDetail }) } }),
    ...(selfUpdate?.reinstall?.state === 'failed'
      ? {
          problem: {
            kind: 'reinstall' as const,
            ...(selfUpdate.reinstall.reason === undefined ? {} : { detail: selfUpdate.reinstall.reason }),
          },
        }
      : {}),
    pkg: version.pkg,
    ...(version.spec === undefined ? {} : { spec: version.spec }),
    ...(version.registry === undefined ? {} : { registry: version.registry }),
    ...(version.registryManaged === true ? { registryManaged: true } : {}),
    ...(progress === undefined
      ? {}
      : { selfUpdateProgress: { ...progress, ...(slow ? { slow: true as const } : {}) } }),
    canInstall: false,
    canUpdate: !swapping && !busy && blocking === undefined && (update !== undefined || retry),
    canUninstall: false,
    updateFix: false,
    updateDependency: false,
    askAgent: false,
    installDeps: false,
    removeViaBundle: false,
    broken: false,
  });
}

export function workbenchActionsOf(row: MarketRow): MarketRowAction[] {
  return [...row.actions];
}

function reinstallNoteOf(update: WorkbenchSelfUpdate | null | undefined): MarketNote | undefined {
  const reinstall = update?.reinstall;
  if (reinstall?.state !== 'failed') return undefined;
  if (reinstall.attempts !== undefined && reinstall.attempts >= 3) {
    return { key: 'panels.market.selfUpdateReinstallStopped', params: {}, tone: 'alert' };
  }
  return { key: 'panels.market.selfUpdateReinstallFailed', params: {}, tone: 'alert' };
}
