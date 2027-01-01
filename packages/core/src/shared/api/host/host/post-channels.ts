import type { DshHostContext } from '@dsh-workbench/shared/host-internal/dsh';
import type { DiagRecorder, PostResource } from '@dsh-workbench/shared/host-internal/runtime';
import { withDiagProvision } from '../diag/diag-provision.js';
import { diagHostOf } from '../diag/diag-routes.js';
import { hostRuntimeOf } from '../runtime/host-runtime.js';
import { ACTIONS_PREFIX, PREFS_PREFIX, PROVISION_PREFIX } from '@dsh-workbench/shared/host-internal/runtime';
import {
  registerActions,
  registerPrefs,
  registerProvision,
} from '@dsh-workbench/shared/host-internal/runtime';
import type { PostChannelBinding, PostChannelSource } from '@/kernel/host/unit-lifecycle.js';

export interface PostChannelDeps {
  readonly ctx: DshHostContext;
  readonly facts: { bump(names: readonly string[]): unknown };
  readonly shellActions: readonly PostResource[];
  readonly diag?: DiagRecorder | undefined;
}

export type PostChannels = PostChannelSource;

export function createPostChannels(deps: PostChannelDeps): PostChannels {
  const { ctx, facts, shellActions, diag } = deps;
  return {
    bindings(resources, wrote) {
      const bindings: PostChannelBinding[] = [];
      if (resources.prefs.length > 0) {
        bindings.push({
          label: PREFS_PREFIX,
          register: () => registerPrefs(ctx, resources.prefs, wrote, diag),
        });
      }
      const actions = [...shellActions, ...resources.actions];
      if (actions.length > 0) {
        bindings.push({
          label: ACTIONS_PREFIX,
          register: () => registerActions(ctx, actions, wrote, diag),
        });
      }
      if (resources.provision !== undefined) {
        const provision = resources.provision;
        bindings.push({
          label: PROVISION_PREFIX,
          register: () =>
            registerProvision(
              ctx,
              withDiagProvision(provision, hostRuntimeOf(ctx).diagRoutesOf(diagHostOf(ctx)).recorder),
              facts,
            ),
        });
      }
      return bindings;
    },
  };
}
