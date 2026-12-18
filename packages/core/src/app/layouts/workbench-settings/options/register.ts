import { LOCALE_NS } from '@dsh-workbench/shared';
import type { DshClientContext } from '@dsh-workbench/shared';
import { WorkbenchSettingsIcon } from '../rows/WorkbenchSettingsIcon';
import { WorkbenchSettingsSection } from '../rows/WorkbenchSettingsSection';

const WORKBENCH_SETTINGS_SECTION_ID = 'workbench-settings';
const AGENT_PRESET_LOCALE_NS = 'settings.agentPreset';

export function registerWorkbenchSettings(ctx: DshClientContext): void {
  ctx.slots.inject('settings.section', () =>
    ctx.slots.register(
      {
        name: 'settings.section',
        id: WORKBENCH_SETTINGS_SECTION_ID,
        order: 40,
        locale: LOCALE_NS,
        label: () => ctx.locale.bind(LOCALE_NS)('workbenchSettings.nav'),
        inject: () => ({
          t: ctx.locale.bind(LOCALE_NS),
          official: ctx.locale.bind(AGENT_PRESET_LOCALE_NS),
        }),
      },
      WorkbenchSettingsSection,
    ),
  );
  ctx.slots.inject('settings.section.icon', () =>
    ctx.slots.register(
      {
        name: 'settings.section.icon',
        id: WORKBENCH_SETTINGS_SECTION_ID,
      },
      WorkbenchSettingsIcon,
    ),
  );
}
