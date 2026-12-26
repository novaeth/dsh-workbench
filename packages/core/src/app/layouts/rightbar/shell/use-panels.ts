import { useEffect, useRef, useState } from 'react';
import { apiGet } from '@dsh-workbench/shared';
import { PANELS_FACT } from '@dsh-workbench/shared/contract/facts';
import {
  PANELS_ROUTE,
  type PanelPluginView as PanelPluginUnit,
  type PanelUnitView as PanelUnit,
  type PanelsPayload,
} from '@dsh-workbench/shared/contract/protocol/panels';

import { useFactRevision } from '@/shared/hooks/data/use-facts';
import type { EnvironmentView, SessionsSnapshot, WorkspaceSnapshot, WorkspaceView } from '@dsh-workbench/shared';
import { selectedProjectId, subscribeProject } from '@/app/layouts/project-selection';
import { currentContextOf } from '@/app/layouts/current-context';

export type { PanelPluginUnit, PanelUnit };

export type PanelBoardView = Omit<PanelsPayload, 'ok'>;

export function shouldDropPanels(workspace: string | null, previous: string | null): boolean {
  return workspace !== previous;
}

export interface PanelBoardRead {
  readonly board: PanelBoardView | null;
  readonly failed: boolean;
  readonly detail: string | null;
  readonly code: string | null;
  readonly stale: boolean;
}

export function useEnabledUnitsState(
  refreshToken: number,
  workspace: string | null,
  active = true,
): PanelBoardRead {
  const [enabled, setEnabled] = useState<PanelBoardView | null>(null);
  const [failure, setFailure] = useState<string | null>(null);
  const [failureCode, setFailureCode] = useState<string | null>(null);
  const [stale, setStale] = useState(false);
  const boardRef = useRef<PanelBoardView | null>(null);
  const lastWorkspace = useRef<string | null>(workspace);
  const factRev = useFactRevision(PANELS_FACT);

  useEffect(() => {
    let cancelled = false;
    if (shouldDropPanels(workspace, lastWorkspace.current)) {
      lastWorkspace.current = workspace;
      boardRef.current = null;
      setEnabled(null);
    }
    if (!active) {
      boardRef.current = null;
      return () => {
        cancelled = true;
      };
    }

    const read = async (): Promise<void> => {
      let response: Awaited<ReturnType<typeof apiGet<PanelsPayload>>>;
      try {
        response = await apiGet<PanelsPayload>(PANELS_ROUTE, workspace === null ? {} : { path: workspace });
      } catch (error) {
        if (cancelled) return;
        setStale(boardRef.current !== null);
        setFailure(boardRef.current === null ? (error instanceof Error ? error.message : String(error)) : null);
        setFailureCode(null);
        return;
      }
      if (cancelled) return;
      if (response.ok !== true) {
        setStale(boardRef.current !== null);
        setFailure(boardRef.current === null ? response.error.message : null);
        setFailureCode(boardRef.current === null ? response.error.code : null);
        return;
      }
      setFailure(null);
      setFailureCode(null);
      setStale(false);
      if (!Array.isArray(response.units)) return;
      const next = {
        units: response.units,
        plugins: Array.isArray(response.plugins) ? response.plugins : [],
        defaults: Array.isArray(response.defaults) ? response.defaults : [],
        own: response.own === true,
        changed: response.changed ?? {},
      };
      boardRef.current = next;
      setEnabled(next);
    };

    void read();
    return () => {
      cancelled = true;
    };
  }, [refreshToken, factRev, workspace, active]);

  return {
    board: active ? enabled : null,
    failed: active && failure !== null,
    detail: active ? failure : null,
    code: active ? failureCode : null,
    stale: active && stale,
  };
}

export function useEnabledUnits(
  refreshToken: number,
  workspace: string | null,
): PanelBoardView | null {
  return useEnabledUnitsState(refreshToken, workspace).board;
}

export function useSelectedProjectId(): string | null {
  const [id, setId] = useState(() => selectedProjectId());
  useEffect(() => subscribeProject(() => setId(selectedProjectId())), []);
  return id;
}

export function useBoardWorkspace(
  workspaces: WorkspaceSnapshot,
  sessions: SessionsSnapshot,
  environments: readonly EnvironmentView[] = [],
  panelActive = false,
): {
  readonly workspace: WorkspaceView | null;
  readonly path: string | null;
  readonly noProject: boolean;
  readonly pending: boolean;
} {
  const projectId = useSelectedProjectId();
  if (workspaces.phase === 'pending' || sessions.phase === 'pending') {
    return { workspace: null, path: null, noProject: false, pending: true };
  }
  const context = currentContextOf({
    workspaces: workspaces.items,
    sessions,
    environments,
    selectedWorkspaceId: projectId,
    panelActive,
  });
  return {
    workspace: context.workspace,
    path: context.root,
    noProject: context.sessionId !== null && context.workspace === null && context.root === null,
    pending: false,
  };
}
