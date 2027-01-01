import { createElement as h } from 'react';
import type { Translate } from '@dsh-workbench/shared';
import { WarningConfirm } from '@dsh-workbench/shared';

export function MarketDefaultConfirm({
  t,
  name,
  plugin = false,
  onCancel,
  onConfirm,
}: {
  readonly t: Translate;
  readonly name: string;
  readonly plugin?: boolean | undefined;
  readonly onCancel: () => void;
  readonly onConfirm: () => void;
}) {
  return (
    <WarningConfirm
      open
      title={t(plugin ? 'panels.market.defaultConfirmPluginTitle' : 'panels.market.defaultConfirmModuleTitle', { name })}
      description={t('panels.market.defaultConfirmGuide')}
      cancelLabel={t('panels.market.confirmNo')}
      confirmLabel={t('panels.market.defaultConfirmYes')}
      onCancel={onCancel}
      onConfirm={onConfirm}
    />
  );
}
