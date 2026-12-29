import type { UnitManifest } from '@dsh-workbench/shared';
import type { DshHostContext } from '@dsh-workbench/shared/host-internal';
import { UNITS_SERVICE } from '@dsh-workbench/shared/host-internal';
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

export function unitSkillsDepsOf(input: {
  readonly ctx: DshHostContext;
  readonly manifests: () => readonly UnitManifest[];
  readonly toolbox: UnitSkillDeps['toolbox'];
  readonly panels: { subscribe(listener: () => void): () => void };
  readonly workspaceOf: (cwd: string | null) => string | null;
  readonly logger?: { warn?(message: string): void } | undefined;
}): UnitSkillDeps {
  return {
    skills: input.ctx.get('skills') as UnitSkillDeps['skills'],
    manifests: input.manifests,
    toolbox: input.toolbox,
    ...(input.logger === undefined ? {} : { logger: input.logger }),
    workspaceOf: input.workspaceOf,
    subscribe: (listener) => input.panels.subscribe(listener),
    ...unitCatalogWiring(input.ctx),
  };
}
