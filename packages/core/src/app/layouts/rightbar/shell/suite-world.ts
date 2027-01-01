import type { EnvironmentView, SessionsSnapshot, UnitManifest, WorkspaceSnapshot, SuiteWorld } from '@dsh-workbench/shared';
import { displayWorkspaceOf } from '@/modules/sessions';
import type { CapabilityMap } from '@/shared/hooks/runtime/use-capabilities';
import { currentContextOf, type CurrentContext } from '@/app/layouts/current-context';
import type { PanelUnit } from '../../market/shared/use-panels';

export interface SuiteWorldInput {
  readonly workspaces: WorkspaceSnapshot;
  readonly sessions: SessionsSnapshot;
  readonly manifests: readonly UnitManifest[];
  readonly units: readonly PanelUnit[] | null;
  readonly capabilities: CapabilityMap | null;
  readonly environments?: readonly EnvironmentView[] | undefined;
  readonly context?: CurrentContext | undefined;
}

export function createSuiteWorld(input: SuiteWorldInput): SuiteWorld {
  const context =
    input.context ??
    currentContextOf({
      workspaces: input.workspaces.items,
      sessions: input.sessions,
      environments: input.environments ?? [],
    });
  const workspace = displayWorkspaceOf({
    workspace: context.workspace,
    sessionId: context.sessionId,
    root: context.root,
  });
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
