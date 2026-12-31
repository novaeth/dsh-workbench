import { createElement } from 'react';
import type {
  DshClientContext,
  MessagesContribution,
  UnitClientApi,
  UnitClientFace,
  WorkspaceId,
} from '@dsh-workbench/shared';
import {
  LOCALE_NS,
  UNITS_SERVICE,
  dictionaries,
  mergeMessagesSkipping,
} from '@dsh-workbench/shared';
import { createClientUnitRegistry } from '@/kernel/client/registry';
import { currentSessionId } from '@/modules/sessions';
import { SchemaCard } from '@/shared/components/SchemaCard';
import { createWorkspaceSnapshotAdapter } from '@/shared/api/workspace-snapshot';
import { findWorkshop } from '@/shared/api/workshop-state';
import { setRuntimeTextResolver } from '@/shared/hooks/runtime/locale-text';
import { setWriteSessionSource } from '@/shared/hooks/runtime/write-session';
import { attemptEntry, guardedEffect } from '@/shared/hooks/runtime/entry-report';
import { assembleClientUnits } from '@/app/units';
import { createUnitManifestsReader } from '@/app/units/manifests';
import { unitTitlesOf } from '@/app/units/unit-titles';
import { startSessionOf } from '@/app/layouts/sidebar/workspace-state/start-session';
import { assembleSidebarSeats } from './slots-sidebar';
import { assembleMarketSeats } from './slots-market';
import { assembleWorkbenchSeats } from './slots-workbench';
import { assembleGateSeats } from './slots-gate';

export { CLIENT_SEATS, type ClientSeatSpec, type ClientSlotName } from './seat-table';

function messagesOf(units: readonly UnitClientFace[]): MessagesContribution[] {
  return units.map((face) => ({
    unit: face.unit,
    ...(face.messages === undefined ? {} : { messages: face.messages }),
  }));
}

export function assembleClientSlots(ctx: DshClientContext): void {
  attemptEntry('locale', () => {
    setRuntimeTextResolver((text) => ctx.locale.resolveText?.({ zh: text.zh, en: text.en }) ?? text.zh);
  });
  const manifestReads = createUnitManifestsReader();
  const units = createClientUnitRegistry({
    manifests: manifestReads,
    onUnknownUnit: () => manifestReads.refresh(),
    viewOf: (view, manifest) => (props) =>
      createElement(SchemaCard, { ...props, unit: manifest.id, view }),
  });
  attemptEntry('units', () => {
    ctx.provide(UNITS_SERVICE, {
      registerUnit: (face: UnitClientFace) => units.register(face),
      manifests: () => units.manifests(),
    } satisfies UnitClientApi);
    assembleClientUnits(units);
  });
  attemptEntry('units-manifests', () => manifestReads.refresh());
  const sessionNow = (): string | undefined => {
    const sessions = ctx.get('sessions');
    const snapshot = sessions?.list.getSnapshot();
    return snapshot === undefined ? undefined : currentSessionId(snapshot, false);
  };
  const workspaceSnapshots = createWorkspaceSnapshotAdapter({
    workspaces: ctx.workspaces.list,
    environments: ctx.workspaces.environments,
  });
  ctx.effect(() => {
    const dispose = ctx.slots.provideRoot({
      hooks: {
        environments: workspaceSnapshots.environments,
        workbenchWorkspaces: workspaceSnapshots.workspaces,
      },
    });
    return () => {
      dispose();
      workspaceSnapshots.dispose();
    };
  }, 'dsh-workbench: environments hook');
  setWriteSessionSource(sessionNow);
  ctx.effect(() => guardedEffect('dictionaries', () => {
    let disposeDictionary: (() => void) | undefined;
    const publish = (): void => {
      disposeDictionary?.();
      const { dictionaries: merged, problems } = mergeMessagesSkipping(dictionaries, [
        unitTitlesOf(units.manifests()),
        ...messagesOf(units.all()),
      ]);
      for (const problem of problems) {
        console.warn(`[dsh-workbench] 模块 ${problem.unit} 的文案未合并（只有它少了这几句）：${problem.reason}`);
      }
      disposeDictionary = ctx.locale.register(LOCALE_NS, merged);
    };
    publish();
    const unsubscribe = units.subscribe(publish);
    return () => {
      unsubscribe();
      disposeDictionary?.();
    };
  }), 'dsh-workbench: dictionaries');

  const workshopOf = () =>
    findWorkshop(
      workspaceSnapshots.workspaces.getSnapshot().items,
      workspaceSnapshots.environments.getSnapshot(),
    );

  const startSessionIn = startSessionOf(ctx, workspaceSnapshots);

  const buildModule = (prompt?: string): void => {
    const workshop = workshopOf();
    if (workshop === null) {
      console.warn('[dsh-workbench] 工坊还没登记成工作区 —— 重启一次工作台');
      return;
    }
    if (workshop.state !== 'ready') {
      ctx.get('contextMenus')?.notify(ctx.locale.bind(LOCALE_NS)('project.workshop.notMain'), false);
      return;
    }
    startSessionIn(workshop.workspace.workspaceId as WorkspaceId, prompt);
  };

  assembleSidebarSeats({ ctx, workspaceSnapshots, startSessionIn, workshopOf });
  assembleMarketSeats({ ctx, units, manifestReads, workspaceSnapshots, buildModule });
  assembleWorkbenchSeats({ ctx, sessionNow });
  assembleGateSeats({ ctx });
}
