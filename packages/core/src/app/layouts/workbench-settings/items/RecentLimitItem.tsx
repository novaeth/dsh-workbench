import { createElement as h, useState, useSyncExternalStore } from 'react';
import type { Translate } from '@dsh-workbench/shared';
import { TextField } from '@dsh-workbench/shared';
import { SettingsRow } from '../rows/SettingsRow';
import { useRuntimeSidebarEdition } from '@/app/layouts/sidebar/edition';
import {
  RECENT_LIMIT_MAX,
  RECENT_LIMIT_MIN,
  clampRecentLimit,
} from '@/app/layouts/sidebar/recent/recent-prefs';
import { sidebarPrefsRuntime } from '@/app/layouts/sidebar/sidebar-prefs-runtime';
import styles from './RecentLimitItem.module.css';

export interface RecentLimitItemProps {
  readonly t: Translate;
}

export function RecentLimitItem({ t }: RecentLimitItemProps): JSX.Element | null {
  const edition = useRuntimeSidebarEdition();
  const prefsStore = sidebarPrefsRuntime().prefs;
  const limit = useSyncExternalStore(
    prefsStore.subscribe,
    () => prefsStore.getSnapshot().limit,
  );
  const [draft, setDraft] = useState(() => String(limit));

  const commit = (): void => {
    const value = Number(draft.trim());
    if (draft.trim() === '' || !Number.isInteger(value)) {
      setDraft(String(limit));
      return;
    }
    const next = clampRecentLimit(value);
    prefsStore.setLimit(next);
    setDraft(String(next));
  };

  if (edition === 'official') return null;

  return (
    <SettingsRow
      title={t('recent.limit.nav')}
      description={t('recent.limit.lead')}
      control={
        <TextField
          className={styles.input}
          type="number"
          inputMode="numeric"
          min={RECENT_LIMIT_MIN}
          max={RECENT_LIMIT_MAX}
          step={1}
          aria-label={t('recent.limit.label')}
          value={draft}
          onChange={(event) => {
            const next = event.currentTarget.value;
            setDraft(next);
            const value = Number(next.trim());
            if (
              next.trim() !== '' &&
              Number.isInteger(value) &&
              value >= RECENT_LIMIT_MIN &&
              value <= RECENT_LIMIT_MAX
            ) {
              prefsStore.setLimit(value);
            }
          }}
          onBlur={commit}
          onKeyDown={(event) => {
            if (event.key === 'Enter') commit();
          }}
        />
      }
    />
  );
}
