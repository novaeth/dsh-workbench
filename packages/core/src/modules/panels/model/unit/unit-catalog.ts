import type { DshHostContext } from '@dsh-workbench/shared/host';
import { UNITS_SERVICE } from '@dsh-workbench/shared/host';
import type { UnitSkillDeps } from './unit-skills';

export function unitCatalogWiring(
  ctx: DshHostContext,
): Pick<UnitSkillDeps, 'subscribeUnits' | 'announceCatalog'> {
  return {
    announceCatalog: () => {
      const emit = (ctx as unknown as {
        emit?: (event: string, payload: { readonly reason: string }) => void;
      }).emit;
      emit?.('plugin-manager/changed', { reason: 'bundle' });
    },
    subscribeUnits: (listener) => {
      const units = ctx.get(UNITS_SERVICE) as
        | { subscribe?: (listener: () => void) => () => void }
        | undefined;
      return units?.subscribe?.(listener) ?? (() => {});
    },
  };
}
