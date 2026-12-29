import { createElement as h } from 'react';
import type {
  ApprovalDetailProps,
  ApprovalInput,
  EnvironmentView,
  ReactNode,
  SnapshotSelectorHook,
  Translate,
  UnitManifest,
  UnitToolRuntime,
} from '@dsh-workbench/shared';
import { ApprovalDetail } from '@dsh-workbench/shared';
import { approvalScreenOf, pluginToolIndexOf, type ApprovalScreenDeps, type ApprovalScreenId } from './approval-screens';
import { approvalSeatOf } from './approval-seat';

export type { ApprovalRow } from './approval-rows';
export type { ApprovalScreenId };

export function shellApprovalRenderer(
  manifests: () => readonly UnitManifest[],
  workspaceOf?: (() => string | null) | undefined,
  sessionOf?: (() => string | null) | undefined,
): (input: ApprovalInput, t: Translate) => ReactNode {
  return (input, t) => {
    const list = manifests();
    return shellApprovalDetail(
      input,
      t,
      pluginToolIndexOf(list),
      list,
      workspaceOf?.() ?? undefined,
      sessionOf?.() ?? undefined,
    );
  };
}

export interface WorkbenchApprovalDetailProps extends ApprovalDetailProps {
  readonly useEnvironments: SnapshotSelectorHook<readonly EnvironmentView[]>;
}

export function WorkbenchApprovalDetail(props: WorkbenchApprovalDetailProps) {
  props.useEnvironments((snapshot) => snapshot);
  return h(ApprovalDetail, props);
}

export function shellApprovalDetail(
  input: ApprovalInput,
  t: Translate,
  pluginTools?: ReadonlyMap<string, UnitToolRuntime> | undefined,
  manifests?: readonly UnitManifest[] | undefined,
  workspace?: string | undefined,
  session?: string | undefined,
): ReactNode {
  const deps: ApprovalScreenDeps = { pluginTools, manifests, workspace, session };
  const screen = approvalScreenOf(input, deps);
  if (screen === undefined) return undefined;
  return approvalSeatOf(screen, input, t, deps);
}
