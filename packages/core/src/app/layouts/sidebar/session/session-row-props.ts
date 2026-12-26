import type {
  DshContextMenuTarget,
  DshUseContextMenu,
  RenderFactorySlot,
  RenderSlot,
  SnapshotSelectorHook,
  Translate,
} from '@dsh-workbench/shared';

export interface SessionRowActionProps {
  readonly openSession: (sessionId: string) => void;
  readonly useContextMenu: DshUseContextMenu;
  readonly useSessionMenuTarget: SnapshotSelectorHook<DshContextMenuTarget | null>;
  readonly renderSlot: RenderSlot;
  readonly renderFactorySlot: RenderFactorySlot;
  readonly t: Translate;
}
