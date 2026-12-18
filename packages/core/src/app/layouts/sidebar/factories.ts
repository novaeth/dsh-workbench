import type { DshClientContext } from '@dsh-workbench/shared';
import { boundaryOf } from '@/shared/components/EntryBoundary';
import { PanelIcon } from './panel/PanelIcon';
import { PanelTrailing } from './panel/PanelTrailing';

export function* sidebarFactories(ctx: DshClientContext) {
  yield ctx.slots.registerFactory(
    {
      name: 'sidebar.panel.icon',
      scope: 'root',
      children: { 'sidebar.panellist': { kind: 'list', scope: 'root' } },
    },
    boundaryOf('sidebar.panel.icon', PanelIcon),
  );
  yield ctx.slots.registerFactory(
    {
      name: 'sidebar.panel.trailing',
      scope: 'root',
      inline: true,
      children: { 'sidebar.panellist.trailing': { kind: 'list', scope: 'root', inline: true } },
    },
    boundaryOf('sidebar.panel.trailing', PanelTrailing),
  );
}
