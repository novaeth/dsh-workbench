import type { UnitModuleFace } from '@dsh-workbench/core/contract';
import { defineUnitHostPlugin } from '@dsh-workbench/shared/host';

const PLUGIN_ID = '@dsh-workbench/module-hello';

const UNIT_ID = 'hello';

const helloHost: UnitModuleFace = {
  unit: UNIT_ID,
  mount: () => ({ routes: {}, registerTools: () => [] }),
};

const plugin = defineUnitHostPlugin({ name: PLUGIN_ID, unit: UNIT_ID, face: helloHost });

export const name = plugin.name;

export const inject = plugin.inject;

export const apply = plugin.apply;
