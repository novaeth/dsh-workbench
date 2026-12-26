import { createElement as h } from 'react';
import type { Translate } from '@dsh-workbench/shared';
import { CenteredState, EmptyIllustration } from '@dsh-workbench/shared';

import { Button } from '@deepseek-ai/dsh-client-ui-primitives';

import type { BoardEmptyVariant } from './board-state';
import styles from './BoardEmpty.module.css';

export function BoardEmpty({
  t,
  variant,
  onBuildModule,
  onOpenModules,
  onOpenMarket,
}: {
  t: Translate;
  variant: BoardEmptyVariant;
  onBuildModule: () => void;
  onOpenModules: () => void;
  onOpenMarket: () => void;
}) {
  const none = variant === 'none-installed';
  const noProject = variant === 'no-project';
  const titleKey =
    noProject
      ? 'rightbar.noProject'
      : variant === 'none-installed'
      ? 'panels.empty'
      : variant === 'background-only'
        ? 'panels.emptyBackground'
        : 'panels.emptyOnBoard';
  const hintKey =
    noProject
      ? 'rightbar.noProjectHint'
      : variant === 'none-installed'
      ? 'panels.emptyHint'
      : variant === 'background-only'
        ? 'panels.emptyBackgroundHint'
        : 'panels.emptyOnBoardHint';
  const actions = noProject
    ? []
    : [
        { key: 'build', label: t('panels.buildModule'), primary: none, onClick: onBuildModule },
        { key: 'choose', label: t('panels.choose'), primary: !none, onClick: onOpenModules },
        { key: 'market', label: t('panels.browseMarket'), primary: false, onClick: onOpenMarket },
      ];

  return (
    <CenteredState
      icon={<EmptyIllustration />}
      title={t(titleKey)}
      hint={t(hintKey)}
      action={
        actions.length === 0 ? undefined : (
          <div className={styles.actions}>
            {actions.map((item) => (
              <Button
                key={item.key}
                type="button"
                size="sm"
                variant={item.primary ? 'primary' : 'toolbar'}
                className={styles.action}
                onClick={item.onClick}
              >
                {item.label}
              </Button>
            ))}
          </div>
        )
      }
    />
  );
}
