import { createElement as h } from 'react';
import type { Translate } from '@dsh-workbench/shared';

import { Switch } from '@deepseek-ai/dsh-client-ui-primitives';
import type { WorkbenchSettings } from '@dsh-workbench/shared/contract/protocol/workbench-settings';
import { SettingsControl } from '../rows/SettingsControl';
import { SettingsRow } from '../rows/SettingsRow';
import { useOptimisticWrite } from '../options/use-optimistic-write';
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
  const busy = useVisibleBusy(settings.busy);
  const stored: WorkbenchSettings[WorkbenchToggleField] | undefined = settings.snapshot?.settings[field];
  const checked = useOptimisticWrite<boolean>({
    stored: stored ?? false,
    send: (next) => settings.send({ [field]: next }),
  });

  return (
    <SettingsRow
      title={title}
      description={description}
      error={settings.error}
      control={
        <SettingsControl t={t} readFailed={settings.readFailed} onRetry={settings.retry}>
          <Switch
            checked={checked.value}
            disabled={stored === undefined || busy.busy}
            label={title}
            onChange={checked.choose}
          />
        </SettingsControl>
      }
    />
  );
}
