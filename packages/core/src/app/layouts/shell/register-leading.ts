import type { DshClientContext } from '@dsh-workbench/shared';
import { LOCALE_NS } from '@dsh-workbench/shared';
import { selectedProjectId } from '@/app/layouts/project-selection';
import { boundaryOf } from '@/shared/components/EntryBoundary';
import { LeadingControls } from './LeadingControls';

export interface LeadingSeatInput {
  readonly startSession: (workspaceId?: string) => void;
}

export function registerLeadingSeat(ctx: DshClientContext, input: LeadingSeatInput): void {
  const startSession = (): void => {
    const workspaceId = selectedProjectId() ?? ctx.workspaces.list.getSnapshot().items[0]?.workspaceId;
    input.startSession(workspaceId);
  };
  ctx.effect(
    () => ctx.slots.inject('shell.leading', () =>
      ctx.slots.register(
        {
          name: 'shell.leading',
          priority: 1,
          locale: LOCALE_NS,
          inject: () => ({ toggleSidebar: () => ctx.layout.toggleSidebar(), startSession }),
        },
        boundaryOf('shell.leading', LeadingControls),
      ),
    ),
    'dsh-workbench: 窗口左上角的重开与新建',
  );
}
