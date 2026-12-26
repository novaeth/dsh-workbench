import { pathBase } from '@dsh-workbench/shared';
import type { EnvironmentView, SessionsSnapshot, UnitManifest, WorkspaceSnapshot, SuiteWorld } from '@dsh-workbench/shared';
import type { CapabilityMap } from '@/shared/hooks/runtime/use-capabilities';
import { currentContextOf } from '@/app/layouts/current-context';
import type { PanelUnit } from './use-panels';

export interface SuiteWorldInput {
  readonly workspaces: WorkspaceSnapshot;
  readonly sessions: SessionsSnapshot;
  readonly manifests: readonly UnitManifest[];
  readonly units: readonly PanelUnit[] | null;
  readonly capabilities: CapabilityMap | null;
  readonly selectedWorkspaceId?: string | undefined;
  readonly environments?: readonly EnvironmentView[] | undefined;
  readonly panelActive?: boolean | undefined;
}

export function createSuiteWorld(input: SuiteWorldInput): SuiteWorld {
  const context = currentContextOf({
    workspaces: input.workspaces.items,
    sessions: input.sessions,
    environments: input.environments ?? [],
    selectedWorkspaceId: input.selectedWorkspaceId ?? null,
    panelActive: input.panelActive ?? false,
  });
  const workspace =
    context.workspace !== null
      ? { ...context.workspace, path: context.root ?? context.workspace.path }
      : context.root === null || context.sessionId === null
        ? null
        : {
            workspaceId: '',
            defaultEnvironmentId: '',
            path: context.root,
            title: pathBase(context.root),
            sessionIds: [context.sessionId],
            createdAt: '',
            updatedAt: '',
          };
  return {
    workspaces: input.workspaces,
    sessions: input.sessions,
    manifests: input.manifests,
    panelConfig:
      input.units === null
        ? null
        : { shown: Object.fromEntries(input.units.map((unit) => [unit.id, unit.shown])) },
    capabilities: input.capabilities,
    current: {
      sessionId: context.sessionId,
      workspace,
    },
  };
}
