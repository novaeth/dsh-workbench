import type { Translate } from '@dsh-workbench/shared';

export function riskConfirmationCommon(
  t: Translate,
  acknowledged: boolean,
  setAcknowledged: (next: boolean) => void,
  onCancel: () => void,
  onConfirm: () => void,
) {
  return {
    cancelLabel: t('panels.market.confirmNo'),
    closeLabel: t('panels.market.confirmNo'),
    acknowledged,
    onAcknowledgedChange: setAcknowledged,
    onCancel,
    onConfirm,
  };
}
