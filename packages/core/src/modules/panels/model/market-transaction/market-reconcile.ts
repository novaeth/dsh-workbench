import type { DshHostContext, ProfileReload } from '@dsh-workbench/shared/host-internal';
import { UNITS_SERVICE, reconcileProfileRows } from '@dsh-workbench/shared/host-internal';
import type { UnitRegistry } from '@/kernel/host/unit-registry';

export function createProfileReconcile(
  ctx: DshHostContext,
): (rows: readonly string[]) => Promise<ProfileReload> {
  return async (rows) => {
    try {
      return await reconcileProfileRows(ctx, rows);
    } finally {
      (ctx.get(UNITS_SERVICE) as UnitRegistry | undefined)?.refreshNeeds();
    }
  };
}
