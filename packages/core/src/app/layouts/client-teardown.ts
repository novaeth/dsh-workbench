import type { DshClientContext } from '@dsh-workbench/shared';
import { setRuntimeTextResolver } from '@/shared/hooks/runtime/locale-text';
import { disposeClientRuntime } from './client-runtime';
import { setWriteSessionSource } from '@/shared/hooks/runtime/write-session';
import { setRuntimeSidebarEdition } from './sidebar/edition';

export interface ClientRuntimeTeardown {
  dispose(): void;
}

export function mountClientTeardown(ctx: DshClientContext, runtime: ClientRuntimeTeardown): void {
  ctx.effect(() => () => runtime.dispose(), 'dsh-workbench: 卸载时收起工作台自己开着的右栏');
  ctx.effect(() => () => {
    disposeClientRuntime();
    setRuntimeTextResolver();
    setWriteSessionSource(() => undefined);
    setRuntimeSidebarEdition('official');
  }, 'dsh-workbench: 卸载时把模块级入口复位');
}
