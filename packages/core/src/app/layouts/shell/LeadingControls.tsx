import { createElement as h } from 'react';
import type { ReactNode } from 'react';
import type { DshShortcutEntry, Translate } from '@dsh-workbench/shared';
import { IconNewChatOutlineRegular, IconPanelLeftOutlineRegular } from '@deepseek-ai/dsh-client-ui-primitives';
import { Tip } from '@/shared/components/Tip';
import { usePlatform } from '@/shared/hooks/runtime/use-platform';
import { leadingSeats, type LeadingSeat } from './leading-seats';
import styles from './LeadingControls.module.css';

type ShortcutPicker = (select: (rows: readonly DshShortcutEntry[]) => DshShortcutEntry | undefined) => DshShortcutEntry | undefined;

export interface LeadingControlsProps {
  readonly t: Translate;
  readonly toggleSidebar: () => void;
  readonly startSession: () => void;
  readonly useRemoteAccess?: (action: 'session/create') => boolean;
  readonly useShortcuts?: ShortcutPicker;
}

function SeatButton(input: {
  readonly label: string;
  readonly shortcut: DshShortcutEntry | undefined;
  readonly opener?: boolean;
  readonly onClick: () => void;
  readonly children: ReactNode;
}) {
  return (
    <Tip label={input.label} shortcutKeys={input.shortcut?.keys}>
      <button
        type="button"
        className="wb-iconButton"
        aria-label={input.label}
        aria-keyshortcuts={input.shortcut?.aria}
        data-sidebar-opener={input.opener === true ? '' : undefined}
        onClick={input.onClick}
      >
        {input.children}
      </button>
    </Tip>
  );
}

export function LeadingControls({ t, toggleSidebar, startSession, useRemoteAccess, useShortcuts }: LeadingControlsProps) {
  const canCreateSession = useRemoteAccess ?? (() => true);
  const pickShortcut: ShortcutPicker = useShortcuts ?? (() => undefined);
  const seats = new Set<LeadingSeat>(leadingSeats(usePlatform().client.deployment, canCreateSession('session/create')));
  const toggleShortcut = pickShortcut((rows) => rows.find((row) => row.id === 'sidebar.left.toggle'));
  const newShortcut = pickShortcut((rows) => rows.find((row) => row.id === 'session.new'));
  return (
    <div className={styles.seat}>
      <SeatButton label={t('toggle.open')} shortcut={toggleShortcut} opener onClick={toggleSidebar}>
        <IconPanelLeftOutlineRegular size={16} />
      </SeatButton>
      {seats.has('newSession') ? (
        <SeatButton label={t('session.new.label')} shortcut={newShortcut} onClick={startSession}>
          <IconNewChatOutlineRegular size={16} />
        </SeatButton>
      ) : null}
    </div>
  );
}
