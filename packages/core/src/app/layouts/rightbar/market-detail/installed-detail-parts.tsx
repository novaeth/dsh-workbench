import { createElement as h } from 'react';
import type { InstalledPackageInfo } from '@dsh-workbench/shared/contract/protocol/market-index';
import type { DetailTab } from '../../market/detail/detail-tabs';
import styles from '../../market/market-shared.module.css';

export interface InstalledDetailCommonProps {
  readonly tab?: DetailTab | undefined;
  readonly onTab?: ((tab: DetailTab) => void) | undefined;
  readonly info?: InstalledPackageInfo | null | undefined;
  readonly onRecheck: () => void;
  readonly rechecking: boolean;
}

export function installedDescription(info: { readonly description?: string } | null | undefined): JSX.Element | null {
  if (info?.description === undefined || info.description.trim() === '') return null;
  return <p className={styles.discoverDetailText}>{info.description}</p>;
}
