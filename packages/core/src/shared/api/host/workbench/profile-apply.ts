import { messageOf } from '@dsh-workbench/shared/host-internal/guards';
import type { DshHostContext, DshHmr } from '@dsh-workbench/shared/host-internal/dsh';
import type { BuildApplyOutcome } from '../unit/unit-builds';

export interface ProfileApply {
  apply(): Promise<BuildApplyOutcome>;
  reconcile(): Promise<boolean>;
}

export function createProfileApply(ctx: DshHostContext): ProfileApply {
  const apply = async (): Promise<BuildApplyOutcome> => {
    const hmr: DshHmr | undefined = ctx.get('hmr');
    if (hmr?.runExclusive === undefined || hmr.reconcileProfile === undefined) return { ran: false, reason: 'no-hmr' };
    const reconcileProfile = hmr.reconcileProfile;
    try {
      const result = await hmr.runExclusive(() => reconcileProfile.call(hmr));
      const pending = result?.pending;
      return pending === undefined ? { ran: true } : { ran: true, pending };
    } catch (error) {
      return { ran: false, reason: 'error', detail: messageOf(error) };
    }
  };
  return {
    apply,
    reconcile: async () => {
      const outcome = await apply();
      if (!outcome.ran && outcome.reason === 'error') throw new Error(outcome.detail ?? '对账失败');
      return outcome.ran;
    },
  };
}
