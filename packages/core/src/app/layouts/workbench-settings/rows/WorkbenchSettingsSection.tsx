import { createElement as h, useId } from 'react';
import type { Translate } from '@dsh-workbench/shared';
import { clientSurface } from '@/shared/api/platform/client';
import { ConfigSyncItem } from '../items/ConfigSyncItem';
import { McpOnDemandItem } from '../items/McpOnDemandItem';
import { NewWorkbenchItem } from '../items/NewWorkbenchItem';
import { RecentLimitItem } from '../items/RecentLimitItem';
import { SidebarEditionItem } from '../items/SidebarEditionItem';
import { settingsPickRows } from '../options/settings-picks';
import { UpdatePrereleaseItem } from '../items/UpdatePrereleaseItem';
import { newWorkbenchVisibleOf } from '../options/new-workbench-visibility';
import { WorkbenchSettingsProvider } from '../options/workbench-settings-section';
import styles from './WorkbenchSettingsSection.module.css';

export function WorkbenchSettingsSection({
  t,
  official,
}: {
  readonly t: Translate;
  readonly official: Translate;
}): JSX.Element {
  const showNewWorkbench = newWorkbenchVisibleOf(clientSurface().deployment);
  const pageTitleId = useId();
  const advancedTitleId = useId();
  return (
    <WorkbenchSettingsProvider>
    <section className={styles.page} aria-labelledby={pageTitleId}>
      <header className={styles.head}>
        <h2 id={pageTitleId} className={styles.title}>{t('workbenchSettings.nav')}</h2>
      </header>
      <div className={styles.rows}>
        <SidebarEditionItem t={t} />
        <RecentLimitItem t={t} />
        {settingsPickRows(t, official)}
        <McpOnDemandItem t={t} />
        <UpdatePrereleaseItem t={t} />
      </div>
      <section className={styles.advanced} aria-labelledby={advancedTitleId}>
        <h3 id={advancedTitleId} className={styles.advancedTitle}>{t('workbenchSettings.advanced')}</h3>
        <ConfigSyncItem t={t} />
        {showNewWorkbench ? <NewWorkbenchItem t={t} /> : null}
      </section>
    </section>
    </WorkbenchSettingsProvider>
  );
}
