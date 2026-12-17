import type { DshClientContext } from '@dsh-workbench/shared';
import { setLongTaskDetailOpener } from '@/shared/hooks/long-task-detail';
import { setLongTaskWorkspaceOpener } from './sidebar/long-task-workspace';
import { setRuntimeTextResolver } from '@/shared/hooks/locale-text';
import { setWriteSessionSource } from '@/shared/hooks/write-session';
import { setRuntimeSidebarEdition } from './sidebar/edition';
import type { RightbarStore } from './rightbar/store';

export function mountClientTeardown(ctx: DshClientContext, store: RightbarStore): void {
  ctx.effect(() => () => {
    try {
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
