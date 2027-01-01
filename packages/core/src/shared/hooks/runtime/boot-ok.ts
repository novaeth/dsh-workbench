import { apiPost } from '@dsh-workbench/shared';
import { BOOT_OK_ROUTE } from '@dsh-workbench/shared/contract/protocol/boot-ok';
import { createRuntimeSlot } from '@/kernel/client/runtime-slot';

export interface BootOkRuntime {
  report(post: (route: string, body: Record<string, unknown>) => Promise<unknown>): void;
  dispose(): void;
}

export function createBootOkRuntime(): BootOkRuntime {
  let reported = false;
  return {
    report: (post) => {
      if (reported) return;
      reported = true;
      void post(BOOT_OK_ROUTE, {}).catch(() => undefined);
    },
    dispose: () => {
      reported = false;
    },
  };
}

const slot = createRuntimeSlot(createBootOkRuntime());

export function installBootOkRuntime(runtime: BootOkRuntime): void {
  slot.install(runtime);
}

export function reportBootOk(
  post: (route: string, body: Record<string, unknown>) => Promise<unknown> = apiPost,
): void {
  slot.current().report(post);
}
