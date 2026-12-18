import type { FactoryComponentPropsOf } from '@dsh-workbench/shared';

export function PanelTrailing({ id, wide, active, renderSlot }: FactoryComponentPropsOf<'sidebar.panel.trailing'>) {
  return renderSlot('sidebar.panellist.trailing', { wide, active }, { only: id });
}
