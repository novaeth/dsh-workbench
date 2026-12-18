import type { FactoryComponentPropsOf } from '@dsh-workbench/shared';

export function PanelIcon({
  id,
  size,
  active,
  renderSlot,
}: FactoryComponentPropsOf<'sidebar.panel.icon'>) {
  return renderSlot('sidebar.panellist', { size, active }, { only: id });
}
