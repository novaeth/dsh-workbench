import { Fragment, createElement as h, useState } from 'react';
import type { Translate } from '@dsh-workbench/shared';
import { Switch } from '@deepseek-ai/dsh-client-ui-primitives';
import { Tip } from '@/shared/components/Tip';
import rightStyles from '../market-rightbar.module.css';
import { MarketDefaultConfirm } from './MarketDefaultConfirm';

export function MarketDefaultSwitch({
  t,
  name,
  plugin = false,
  label,
  hint,
  defaultShown,
  fallbackDefault,
  disabled,
  onDefault,
}: {
  readonly t: Translate;
  readonly name: string;
  readonly plugin?: boolean | undefined;
  readonly label: string;
  readonly hint: string;
  readonly defaultShown: boolean | undefined;
  readonly fallbackDefault: boolean;
  readonly disabled: boolean;
  readonly onDefault: ((next: boolean) => void) | undefined;
}) {
  const [confirmDefaultOn, setConfirmDefaultOn] = useState(false);
  const [lastDefault, setLastDefault] = useState(defaultShown);
  if (defaultShown !== undefined && defaultShown !== lastDefault) setLastDefault(defaultShown);
  const shownDefault = defaultShown ?? (fallbackDefault ? lastDefault : undefined);
  if (shownDefault === undefined) return null;
  return (
    <>
      <Tip label={hint}>
        <span className={rightStyles.marketSwitchSeat}>
          <Switch
            checked={shownDefault}
            disabled={disabled}
            label={`${name} · ${label}`}
            onChange={(next) => {
              if (next) setConfirmDefaultOn(true);
              else onDefault?.(false);
            }}
          />
        </span>
      </Tip>
      {confirmDefaultOn ? (
        <MarketDefaultConfirm
          t={t}
          name={name}
          plugin={plugin}
          onCancel={() => setConfirmDefaultOn(false)}
          onConfirm={() => {
            setConfirmDefaultOn(false);
            onDefault?.(true);
          }}
        />
      ) : null}
    </>
  );
}
