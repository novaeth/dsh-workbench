import type { DshClientContext } from '@dsh-workbench/shared';
import { disposeClientRuntime } from './client-runtime';

export interface ClientRuntimeTeardown {
  dispose(): void;
}

export function mountClientTeardown(ctx: DshClientContext, runtime: ClientRuntimeTeardown): void {
  ctx.effect(() => () => runtime.dispose(), 'dsh-workbench: 卸载时收起工作台自己开着的右栏');
  ctx.effect(() => () => {
    disposeClientRuntime();
  }, 'dsh-workbench: 卸载时把模块级入口复位');
}
