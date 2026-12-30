import type { DshHostContext } from '@dsh-workbench/shared/host-internal/base';
import type { ProfileReload } from '@dsh-workbench/shared/host-internal/profile';
import { UNITS_SERVICE } from '@dsh-workbench/shared/host-internal/base';
import { reconcileProfileRows } from '@dsh-workbench/shared/host-internal/profile';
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
