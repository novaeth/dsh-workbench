import type { DshClientContext } from '@dsh-workbench/shared';
import { LOCALE_NS } from '@dsh-workbench/shared';
import { clientSurface } from '@/shared/api/platform/client';
import { installContextChips } from '@/shared/api/context-chips';
import { attemptEntry } from '@/shared/hooks/runtime/entry-report';
import { LongTaskFooterAction } from '@/app/layouts/sidebar/footer/LongTaskFooterAction';
import { DebugFooterAction } from '@/app/layouts/sidebar/footer/DebugFooterAction';
import {
  DEBUG_FOOTER_ID,
  LONG_TASK_FOOTER_ID,
} from '@/app/layouts/sidebar/footer/footer-actions';
import { WorkbenchSettingsIcon } from '@/app/layouts/workbench-settings/rows/WorkbenchSettingsIcon';
import { WorkbenchSettingsSection } from '@/app/layouts/workbench-settings/rows/WorkbenchSettingsSection';
import { mountSeat, seatOf } from './seat-table';

const AGENT_PRESET_LOCALE_NS = 'settings.agentPreset';

export interface WorkbenchSeatsInput {
  readonly ctx: DshClientContext;
  readonly sessionNow: () => string | undefined;
}

export function assembleWorkbenchSeats(input: WorkbenchSeatsInput): void {
  const { ctx, sessionNow } = input;
  attemptEntry('context-chips', () => installContextChips(ctx, { currentSessionId: sessionNow }));
  attemptEntry('footer-actions', () => {
    const debug = clientSurface().capabilities.debugFooter;
    mountSeat(ctx, seatOf('sidebar.footer.action', { id: LONG_TASK_FOOTER_ID }), {}, LongTaskFooterAction);
    if (debug) mountSeat(ctx, seatOf('sidebar.footer.action', { id: DEBUG_FOOTER_ID }), {}, DebugFooterAction);
  });
  attemptEntry('workbench-settings', () => {
    mountSeat(
      ctx,
      seatOf('settings.section'),
      {
        label: () => ctx.locale.bind(LOCALE_NS)('workbenchSettings.nav'),
        inject: () => ({
          t: ctx.locale.bind(LOCALE_NS),
          official: ctx.locale.bind(AGENT_PRESET_LOCALE_NS),
        }),
      },
      WorkbenchSettingsSection,
    );
    mountSeat(ctx, seatOf('settings.section.icon'), {}, WorkbenchSettingsIcon);
  });
}
