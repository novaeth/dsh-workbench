import type { RuntimeText } from '@dsh-workbench/shared';
import { resolveRuntimeText } from '@dsh-workbench/shared';
import { bindRuntimeSlot, runtimeSlotMethods } from '@/kernel/client/runtime-slot';

export interface LocaleTextRuntime {
  setResolver(next?: (text: RuntimeText) => string): void;
  text(text: RuntimeText): string;
  dispose(): void;
}

export function createLocaleTextRuntime(): LocaleTextRuntime {
  let resolver: ((text: RuntimeText) => string) | undefined;
  return {
    setResolver: (next) => {
      resolver = next;
    },
    text: (text) => resolveRuntimeText(text, resolver),
    dispose: () => {
      resolver = undefined;
    },
  };
}

const slot = bindRuntimeSlot(createLocaleTextRuntime());
const methods = runtimeSlotMethods(slot);

export const installLocaleTextRuntime = (next: LocaleTextRuntime): void => {
  slot.install(next);
};

export const setRuntimeTextResolver = (next?: (text: RuntimeText) => string): void => {
  methods.setResolver(next);
};

export const runtimeText = (text: RuntimeText): string => methods.text(text);
