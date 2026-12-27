import { createElement as h } from 'react';
import type { Translate } from '@dsh-workbench/shared';

import type { MarketRow, MarketRowAction } from '../market-rows/market-rows';
import { marketRowTitle } from '../market-rows/market-rows';
import { MarketRiskConfirm } from './market-risk-confirm';

function ConfirmUninstall({
  t,
  name,
  onConfirm,
  onCancel,
}: {
  readonly t: Translate;
  readonly name: string | null;
  readonly onConfirm: () => void;
  readonly onCancel: () => void;
}) {
  return (
    <MarketRiskConfirm
      t={t}
      open={name !== null}
      title={t('panels.market.confirmUninstallTitle', { name: name ?? '' })}
      description={t('panels.market.confirmUninstallDetail')}
      acknowledge={t('panels.market.confirmUninstallAck')}
      confirm={t('panels.market.confirmYes')}
      onCancel={onCancel}
      onConfirm={onConfirm}
    />
  );
}

export function UninstallConfirm({
  t,
  confirming,
  row,
  onClose,
  act,
  rowById,
}: {
  readonly t: Translate;
  readonly confirming: string | null;
  readonly row: MarketRow | undefined;
  readonly onClose: () => void;
  readonly act: (id: string, action: MarketRowAction) => Promise<void>;
  readonly rowById: ReadonlyMap<string, MarketRow>;
}) {
  return (
    <ConfirmUninstall
      key={confirming ?? ''}
      t={t}
      name={row === undefined ? null : marketRowTitle(row, t)}
      onCancel={onClose}
      onConfirm={() => {
        const id = confirming;
        onClose();
        if (id === null) return;
        const target = rowById.get(id);
        void act(
          id,
          target?.actions.includes('uninstall-plugin') === true
            ? 'uninstall-plugin'
            : target?.actions.includes('remove-bundle') === true
              ? 'remove-bundle'
              : 'uninstall',
        );
      }}
    />
  );
}
