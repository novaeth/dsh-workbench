import { createElement as h, useState } from 'react';
import type { ReactNode } from 'react';
import type { SelectFieldOption, Translate } from '@dsh-workbench/shared';
import { Note, SelectField } from '@dsh-workbench/shared';
import { Button } from '@deepseek-ai/dsh-client-ui-primitives';
import type { WorkbenchSettings } from '@dsh-workbench/shared/contract/protocol/workbench-settings';
import { useApiResource } from '@/shared/hooks/data/use-api-resource';
import { useOptimisticWrite } from '../options/use-optimistic-write';
import { useWorkbenchSettingsRow } from '../options/workbench-settings-section';
import type { SettingsRowKey } from '../options/workbench-settings-writes';
import { SettingsRow } from './SettingsRow';
import styles from './SettingsPickItem.module.css';

export interface SettingsPickView {
  readonly options: readonly SelectFieldOption[];
  readonly selected: string;
  readonly unavailable: boolean;
}

export interface SettingsPickItemProps<TCatalog> {
  readonly t: Translate;
  readonly official: Translate;
  readonly rowKey: SettingsRowKey;
  readonly title: string;
  readonly description: string;
  readonly catalogRoute: string;
  readonly settingsFailedText: string;
  readonly catalogFailedText: string;
  readonly saveFailedText: string;
  readonly loadingText: string;
  readonly searchPlaceholder: string;
  readonly emptyText?: string | undefined;
  readonly unavailableNote?: string | undefined;
  readonly incomplete?: ((catalog: TCatalog | undefined) => boolean) | undefined;
  readonly renderValue?:
    | ((option: SelectFieldOption | undefined) => ReactNode)
    | undefined;
  readonly storedOf: (settings: WorkbenchSettings) => string;
  readonly requestOf: (value: string) => Record<string, unknown>;
  readonly viewOf: (input: {
    readonly t: Translate;
    readonly official: Translate;
    readonly catalog: TCatalog | undefined;
    readonly stored: string;
  }) => SettingsPickView;
}

export function SettingsPickItem<TCatalog>(props: SettingsPickItemProps<TCatalog>): JSX.Element {
  const [revision, setRevision] = useState(0);
  const settings = useWorkbenchSettingsRow(props.rowKey, props.t, props.saveFailedText);
  const catalog = useApiResource<TCatalog>(props.catalogRoute, {}, revision);
  const settingsFailed = settings.readFailed;
  const catalogFailed = catalog.phase === 'error';
  const storedSettings = settings.snapshot?.settings;
  const stored = storedSettings === undefined ? undefined : props.storedOf(storedSettings);
  const optimistic = useOptimisticWrite<string>({
    stored: stored ?? '',
    send: (value) => settings.send(props.requestOf(value)),
  });
  const current = optimistic.value;
  const view = props.viewOf({
    t: props.t,
    official: props.official,
    catalog: catalog.value,
    stored: current,
  });
  const reading =
    (catalog.value === undefined && !catalogFailed) ||
    (stored === undefined && !settingsFailed) ||
    props.incomplete?.(catalog.value) === true;
  const failed = settingsFailed || catalogFailed;

  const retry = (): void => {
    settings.retry();
    setRevision((value) => value + 1);
  };

  return (
    <SettingsRow
      title={props.title}
      description={props.description}
      error={
        settings.writeFailed ??
        (settingsFailed ? props.settingsFailedText : catalogFailed ? props.catalogFailedText : null)
      }
      control={
        failed ? (
          <Button variant="ghost" size="sm" onClick={retry}>
            {props.t('blocker.retry')}
          </Button>
        ) : (
          <SelectField
            className={styles.picker}
            value={view.selected}
            options={view.options}
            renderValue={props.renderValue ?? ((option) => option?.label)}
            onChange={optimistic.choose}
            disabled={stored === undefined || settings.busy}
            loading={reading}
            loadingText={props.loadingText}
            search={view.options.length > 4}
            searchPlaceholder={props.searchPlaceholder}
            emptyText={props.emptyText}
            ariaLabel={props.title}
            selection="check"
          />
        )
      }
    >
      {view.unavailable && stored !== undefined && !reading && props.unavailableNote !== undefined ? (
        <Note tone="problem">{props.unavailableNote}</Note>
      ) : null}
    </SettingsRow>
  );
}
