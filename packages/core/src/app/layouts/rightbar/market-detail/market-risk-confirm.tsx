import { createElement as h, useState } from 'react';
import type { Translate } from '@dsh-workbench/shared';
import { RiskConfirmation } from '@deepseek-ai/dsh-client-ui-primitives';

export function MarketRiskConfirm({
  t,
  open,
  title,
  description,
  acknowledge,
  confirm,
  onCancel,
  onConfirm,
}: {
  readonly t: Translate;
  readonly open?: boolean | undefined;
  readonly title: string;
  readonly description: string;
  readonly acknowledge: string;
  readonly confirm: string;
  readonly onCancel: () => void;
  readonly onConfirm: () => void;
}) {
  const [acknowledged, setAcknowledged] = useState(false);
  return (
    <RiskConfirmation
      open={open ?? true}
      title={title}
      description={description}
      acknowledgeLabel={acknowledge}
      confirmLabel={confirm}
      cancelLabel={t('panels.market.confirmNo')}
      closeLabel={t('panels.market.confirmNo')}
      acknowledged={acknowledged}
      onAcknowledgedChange={setAcknowledged}
      onCancel={onCancel}
      onConfirm={onConfirm}
    />
  );
}
