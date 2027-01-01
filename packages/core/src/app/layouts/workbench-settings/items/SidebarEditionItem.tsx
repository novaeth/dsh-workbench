import { createElement as h, useEffect, useState } from 'react';
import type {
  SidebarEdition,
  SidebarEditionApplied,
  SidebarEditionSnapshot,
} from '@dsh-workbench/shared/contract/protocol/sidebar-edition';
import {
  SIDEBAR_EDITION_RESOURCE,
  SIDEBAR_EDITION_ROUTE,
} from '@dsh-workbench/shared/contract/protocol/sidebar-edition';
import type { Translate } from '@dsh-workbench/shared';

import { Button, SegmentedControl } from '@deepseek-ai/dsh-client-ui-primitives';
import { useApiResource } from '@/shared/hooks/data/use-api-resource';
import { useHostWrite } from '@/shared/hooks/runtime/use-host-write';
import { useVisibleBusy } from '@/shared/hooks/data/use-visible-busy';
import { runtimeSidebarEdition, subscribeSidebarEdition } from '@/app/layouts/sidebar/edition';
import { useOptimisticWrite } from '../options/use-optimistic-write';
import { SettingsRow } from '../rows/SettingsRow';

export interface SidebarEditionItemProps {
  readonly t: Translate;
}

export function SidebarEditionItem({ t }: SidebarEditionItemProps): JSX.Element {
  const [runtime, setRuntime] = useState<SidebarEdition>(runtimeSidebarEdition);
  const [revision, setRevision] = useState(0);
  const snapshot = useApiResource<SidebarEditionSnapshot>(SIDEBAR_EDITION_ROUTE, {}, revision);
  const write = useHostWrite<SidebarEditionApplied>({
    channel: 'actions',
    resource: SIDEBAR_EDITION_RESOURCE,
    networkText: t('sidebarEdition.failed'),
  });
  const busy = useVisibleBusy(write.busy);
  const readFailed = snapshot.phase === 'error';
  const stored =
    snapshot.phase === 'ready' && snapshot.value !== undefined ? snapshot.value.preferred : undefined;

  useEffect(() => subscribeSidebarEdition(() => setRuntime(runtimeSidebarEdition())), []);

  const chosen = useOptimisticWrite<SidebarEdition>({
    stored: stored ?? runtime,
    send: (next) =>
      write.send({ edition: next }).then((outcome) => ({
        ok: outcome.ok,
        confirmed: outcome.ok ? outcome.value.edition : undefined,
      })),
    onConfirmed: () => globalThis.location?.reload(),
  });
  const current: SidebarEdition = chosen.value;
  const description = busy.busy
    ? t('sidebarEdition.saving')
    : current === 'official'
      ? t('sidebarEdition.officialHint')
      : t('sidebarEdition.customHint');

  return (
    <SettingsRow
      title={t('sidebarEdition.nav')}
      description={description}
      error={write.failed ?? (readFailed ? t('workbenchSettings.readFailed') : null)}
      control={
        readFailed ? (
          <Button variant="ghost" size="sm" onClick={() => setRevision((value) => value + 1)}>
            {t('blocker.retry')}
          </Button>
        ) : (
          <SegmentedControl
            id="sidebar-edition"
            label={t('sidebarEdition.nav')}
            value={current}
            disabled={stored === undefined || busy.busy}
            onChange={chosen.choose}
            options={[
              { value: 'official', label: t('sidebarEdition.official') },
              { value: 'custom', label: t('sidebarEdition.custom') },
            ]}
          />
        )
      }
    />
  );
}
