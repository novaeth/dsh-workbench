import { createElement as h, useEffect, useRef } from 'react';
import { Tip } from '@/shared/components/Tip';
import { cx, type Translate } from '@dsh-workbench/shared';
import { IconModules } from '@/shared/components/IconModules';
import { Button, MenuSurface } from '@deepseek-ai/dsh-client-ui-primitives';
import { markNextProbeSilent } from '@/shared/hooks/runtime/capability-store';
import { useCapabilityMap } from '@/shared/hooks/runtime/use-capability-gate';

import styles from './ModulesPage.module.css';
import stripStyles from './StripButton.module.css';
import { MARKET_STALE_MS, shouldProbeOnEnter } from '../../market/market-rows/market-freshness';
import { ModulesPage } from './ModulesPage';
import type { PanelBoardRead } from '../../market/shared/use-panels';
import { useDismissOnOutsidePointer } from '@deepseek-ai/dsh-client-ui-primitives';
import { dismissPanelByPointer } from './panel-dismiss';

export interface PanelModulesProps {
  readonly t: Translate;
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
  readonly boardRead: PanelBoardRead;
  readonly unitUsable: ReadonlyMap<string, boolean>;
  readonly workspace: string | null;
  readonly refreshToken: number;
  readonly onRetryRead: () => void;
  readonly onOpenMarket: () => void;
}

export function PanelModules({
  t,
  open,
  onOpenChange,
  boardRead,
  unitUsable,
  workspace,
  refreshToken,
  onRetryRead,
  onOpenMarket,
}: PanelModulesProps) {
  const { checkedAt, forceProbe } = useCapabilityMap(refreshToken);
  const decided = useRef(false);
  useEffect(() => {
    if (!open || decided.current) return;
    decided.current = true;
    if (!shouldProbeOnEnter({ checkedAt, now: Date.now(), staleMs: MARKET_STALE_MS })) return;
    markNextProbeSilent();
    forceProbe();
  }, [open, checkedAt, forceProbe]);
  const root = useRef<HTMLDivElement | null>(null);

  useDismissOnOutsidePointer(root, open, (next) =>
    dismissPanelByPointer(next, document, onOpenChange),
  );

  const board = boardRead.board;
  const units = board?.units ?? [];

  return (
    <div className={styles.trigger} ref={root}>
      <Tip label={t('panels.title')}>
      <Button
        type="button"
        size="sm"
        variant="ghost"
        className={cx(stripStyles.button, open && stripStyles.active)}
        aria-label={t('panels.title')}
        aria-expanded={open}
        icon={<IconModules size={16} />}
        onClick={() => onOpenChange(!open)}
      />
      </Tip>

      {open ? (
        <div className={styles.pop}>
          <MenuSurface
            compact
            className={styles.surface}
            role="dialog"
            aria-label={t('panels.title')}
          >
            <header className={styles.head}>
              <span className={styles.title}>{t('panels.title')}</span>
            </header>

            <ModulesPage
              t={t}
              units={units}
              plugins={board?.plugins ?? []}
              usable={unitUsable}
              loading={board === null && !boardRead.failed}
              failed={boardRead.failed}
              detail={boardRead.detail}
              code={boardRead.code}
              onRetry={onRetryRead}
              own={board?.own === true}
              onOpenMarket={onOpenMarket}
              workspace={workspace}
            />
          </MenuSurface>
        </div>
      ) : null}
    </div>
  );
}
