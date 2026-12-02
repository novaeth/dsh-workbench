import { createElement as h } from 'react';
import type { HostSurface, Translate } from '@dsh-workbench/shared';
import styles from './PlatformSandboxNote.module.css';

export function platformSandboxNoticeOf(host: HostSurface | undefined): boolean {
  return host !== undefined && !host.capabilities.moduleCommandSandbox;
}

export function PlatformSandboxNote({
  t,
  host,
}: {
  readonly t: Translate;
  readonly host: HostSurface | undefined;
}) {
  if (!platformSandboxNoticeOf(host)) return null;
  return <p className={styles.note}>{t('panels.moduleSandboxNote')}</p>;
}
