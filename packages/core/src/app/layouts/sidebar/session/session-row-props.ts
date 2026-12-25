import type {
  DshContextMenuTarget,
  DshMenuPoint,
  DshUseContextMenu,
  RenderSlot,
  SnapshotSelectorHook,
  Translate,
} from '@dsh-workbench/shared';

export interface SessionRowActionProps {
  readonly openSession: (sessionId: string) => void;
  readonly openSessionMenu: (sessionId: string, displayTitle: string, point: DshMenuPoint, opener?: string) => void;
  readonly useContextMenu: DshUseContextMenu;
  readonly useSessionMenuTarget: SnapshotSelectorHook<DshContextMenuTarget | null>;
  readonly renderSlot: RenderSlot;
  readonly t: Translate;
}
