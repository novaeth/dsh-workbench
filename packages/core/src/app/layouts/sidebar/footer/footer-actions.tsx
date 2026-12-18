import type { DshClientContext } from '@dsh-workbench/shared';
import { LOCALE_NS } from '@dsh-workbench/shared';
import { DebugFooterAction } from './DebugFooterAction';
import { LongTaskFooterAction } from './LongTaskFooterAction';

export const LONG_TASK_FOOTER_ID = 'workbench-long-task';
export const LONG_TASK_FOOTER_ORDER = 5;
export const DEBUG_FOOTER_ID = 'workbench-debug';
export const DEBUG_FOOTER_ORDER = 10;

export function registerFooterActions(ctx: DshClientContext, debug: boolean): void {
  ctx.slots.inject('sidebar.footer.action', () => {
    const disposers = [
      ctx.slots.register(
        {
          name: 'sidebar.footer.action',
          id: LONG_TASK_FOOTER_ID,
          order: LONG_TASK_FOOTER_ORDER,
          locale: LOCALE_NS,
        },
        LongTaskFooterAction,
      ),
    ];
    if (debug) {
      disposers.push(
        ctx.slots.register(
          {
            name: 'sidebar.footer.action',
            id: DEBUG_FOOTER_ID,
            order: DEBUG_FOOTER_ORDER,
            locale: LOCALE_NS,
          },
          DebugFooterAction,
        ),
      );
    }
    return () => {
      for (const dispose of disposers) dispose();
    };
  });
}
