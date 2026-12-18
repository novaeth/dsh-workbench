import { Fragment, createElement as h } from 'react';
import type { Translate } from '@dsh-workbench/shared';
import type { PanelStep } from '@dsh-workbench/shared';

import styles from './Breadcrumbs.module.css';

export type StepTitleKeyOf = (kind: string) => string | undefined;

export function stepLabel(step: PanelStep, titleKeyOf: StepTitleKeyOf, t: Translate): string {
  if (step.kind === 'board') return t('board.title');
  const titleKey = titleKeyOf(step.kind);
  return titleKey === undefined ? t('panels.unknownStep') : t(titleKey);
}

export interface BreadcrumbDetail {
  readonly label: string;
  readonly onClose: () => void;
}

export interface BreadcrumbsProps {
  trail: readonly PanelStep[];
  onGoTo: (index: number) => void;
  titleKeyOf: StepTitleKeyOf;
  t: Translate;
  detail?: BreadcrumbDetail | undefined;
}

interface Crumb {
  readonly key: string;
  readonly label: string;
  readonly current: boolean;
  readonly onPress: (() => void) | undefined;
}

export function Breadcrumbs({ trail, onGoTo, titleKeyOf, t, detail }: BreadcrumbsProps) {
  const crumbs: Crumb[] = trail.map((step, index) => {
    const current = detail === undefined && index === trail.length - 1;
    const last = index === trail.length - 1;
    const onPress = current ? undefined : detail !== undefined && last ? detail.onClose : () => onGoTo(index);
    return {
      key: `${step.kind}-${index}`,
      label: stepLabel(step, titleKeyOf, t),
      current,
      onPress,
    };
  });
  if (detail !== undefined) {
    crumbs.push({ key: 'long-task-detail', label: detail.label, current: true, onPress: undefined });
  }
  return (
    <div className={styles.stripTabs} role="presentation">
      {crumbs.map((crumb, index) => (
        <Fragment key={crumb.key}>
          {index > 0 ? (
            <span className={styles.sep} aria-hidden="true">
              ›
            </span>
          ) : null}
          {crumb.current || crumb.onPress === undefined ? (
            <div className={`${styles.tab} ${styles.tabActive}`} aria-current="page">
              <span className={styles.tabTitle}>{crumb.label}</span>
            </div>
          ) : (
            <button type="button" className={`${styles.tab} ${styles.tabQuiet}`} onClick={crumb.onPress}>
              <span className={styles.tabTitle}>{crumb.label}</span>
            </button>
          )}
        </Fragment>
      ))}
    </div>
  );
}
