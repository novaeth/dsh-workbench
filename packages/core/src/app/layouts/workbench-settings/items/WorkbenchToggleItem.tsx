import { createElement as h, useState } from 'react';
import type { Translate } from '@dsh-workbench/shared';
import { MIN_BUSY_MS } from '@dsh-workbench/shared';
import { Switch } from '@deepseek-ai/dsh-client-ui-primitives';
import type { WorkbenchSettings } from '@dsh-workbench/shared/contract/protocol/workbench-settings';
import { SettingsControl } from '../rows/SettingsControl';
import { SettingsRow } from '../rows/SettingsRow';
import { useWorkbenchSettingsRow } from '../options/workbench-settings-section';
import { useVisibleBusy } from '@/shared/hooks/data/use-visible-busy';

export type WorkbenchToggleField = 'mcpOnDemand';

export interface WorkbenchToggleItemProps {
  readonly t: Translate;
  readonly field: WorkbenchToggleField;
  readonly title: string;
  readonly description: string;
  readonly failed: string;
}

export function WorkbenchToggleItem({
  t,
  field,
  title,
  description,
  failed,
}: WorkbenchToggleItemProps): JSX.Element {
  const settings = useWorkbenchSettingsRow(field, t, failed);
  const busy = useVisibleBusy(settings.busy, MIN_BUSY_MS);
  const [override, setOverride] = useState<boolean | null>(null);
  const stored: WorkbenchSettings[WorkbenchToggleField] | undefined = settings.snapshot?.settings[field];
  const checked = override ?? stored ?? false;

  const toggle = (next: boolean): void => {
    setOverride(next);
    void settings.send({ [field]: next }).then((outcome) => {
      if (!outcome.ok) setOverride(null);
    });
  };

  return (
    <SettingsRow
      title={title}
      description={description}
      error={settings.error}
      control={
        <SettingsControl t={t} readFailed={settings.readFailed} onRetry={settings.retry}>
          <Switch
            checked={checked}
            disabled={stored === undefined || busy.busy}
            label={title}
            onChange={toggle}
          />
        </SettingsControl>
      }
    />
  );
}
