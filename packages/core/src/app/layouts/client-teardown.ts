import type { DshClientContext } from '@dsh-workbench/shared';
import { setLongTaskDetailOpener } from '@/shared/hooks/data/long-task-detail';
import { setLongTaskWorkspaceOpener } from './sidebar/workspace-state/long-task-workspace';
import { setRuntimeTextResolver } from '@/shared/hooks/runtime/locale-text';
import { setWriteSessionSource } from '@/shared/hooks/runtime/write-session';
import { setRuntimeSidebarEdition } from './sidebar/edition';
import type { RightbarStore } from './rightbar/shell/store';
import type { RightbarTrack } from './rightbar/board/rightbar-track';

export function mountClientTeardown(ctx: DshClientContext, store: RightbarStore, rightbarTrack: RightbarTrack): void {
  ctx.effect(() => () => {
    try {
      rightbarTrack.release();
      if (store.getSnapshot().column === 'workbench') ctx.layout.closeRightbar();
    } catch (error) {
      console.warn('[dsh-workbench] 卸载时收起右栏失败：', error);
    }
  }, 'dsh-workbench: 卸载时收起工作台自己开着的右栏');
  ctx.effect(() => () => {
    setRuntimeTextResolver();
    setLongTaskDetailOpener(null);
    setLongTaskWorkspaceOpener(null);
    setWriteSessionSource(() => undefined);
    setRuntimeSidebarEdition('official');
  }, 'dsh-workbench: 卸载时把模块级入口复位');
}
