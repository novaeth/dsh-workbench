import type { DshHostContext, ProfileReload } from '@dsh-workbench/shared/host-internal';
import { UNITS_SERVICE, reconcileProfileRows } from '@dsh-workbench/shared/host-internal';
import { portOf } from '@/kernel/host/host-ports';

export function createProfileReconcile(
  ctx: DshHostContext,
): (rows: readonly string[]) => Promise<ProfileReload> {
  return async (rows) => {
    try {
      return await reconcileProfileRows(ctx, rows);
    } finally {
      portOf(ctx, UNITS_SERVICE)?.refreshNeeds();
    }
  };
}
