import { createElement as h, useSyncExternalStore } from 'react';
import type { SnapshotSelectorHook, Translate } from '@dsh-workbench/shared';
import { IconBrandMark } from '@dsh-workbench/shared';
import { Tip } from '@/shared/components/Tip';
import { Button, IconPanelLeftOutlineRegular } from '@deepseek-ai/dsh-client-ui-primitives';
import { pressedColumns, type RightbarColumn, type RightbarState } from '../shell/store';
import type { DshColumnSource } from '../runtime/dsh-column-source';
import styles from './ColumnSwitch.module.css';

export interface ColumnSwitchProps {
  useRightbar: SnapshotSelectorHook<RightbarState>;
  selectColumn: (column: RightbarColumn) => void;
  dshColumn: DshColumnSource;
  t: Translate;
}

export function ColumnSwitch({ useRightbar, selectColumn, dshColumn, t }: ColumnSwitchProps) {
  const state = useRightbar((snapshot) => snapshot);
  const dshOpen = useSyncExternalStore(dshColumn.subscribe, dshColumn.getSnapshot);
  const pressed = pressedColumns(state, dshOpen);
  const workbenchLabel = pressed.workbench
    ? t('rightbar.column.workbenchCollapse')
    : t('rightbar.column.workbenchExpand');
  const dshLabel = pressed.dsh ? t('rightbar.column.dshCollapse') : t('rightbar.column.dshExpand');
  const dshAria = pressed.dsh ? t('rightbar.column.dshCollapseAria') : t('rightbar.column.dshExpandAria');
  const columns = [
    {
      column: 'workbench' as const,
      label: workbenchLabel,
      aria: workbenchLabel,
      active: pressed.workbench,
      icon: (
        <span className={styles.icon}>
          <IconBrandMark size={15} />
        </span>
      ),
    },
    {
      column: 'dsh' as const,
      label: dshLabel,
      aria: dshAria,
      active: pressed.dsh,
      icon: (
        <span className={`${styles.icon} ${styles.mirror}`}>
          <IconPanelLeftOutlineRegular size={15} />
        </span>
      ),
    },
  ];

  return (
    <span className={styles.group} role="group" aria-label={t('rightbar.column.label')}>
      {columns.map(({ column, label, aria, active, icon }) => (
        <Tip key={column} label={label}>
          <Button
            type="button"
            size="sm"
            variant="ghost"
            className={active ? `${styles.button} ${styles.active}` : styles.button}
            aria-pressed={active}
            aria-label={aria}
            icon={icon}
            onClick={() => selectColumn(column)}
          />
        </Tip>
      ))}
    </span>
  );
}
