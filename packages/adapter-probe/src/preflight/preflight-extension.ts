import type { BrowserExtension } from '@dsh-workbench/shared/host-internal/adapters';
import { bundledExtensionVersion } from './preflight-bridge.js';
import { logLineOf } from '@dsh-workbench/shared/host-internal/text';
import { readExtensionOf } from '@dsh-workbench/shared/host-internal/adapters';

export interface ExtensionTarget {
  readonly dir: string;
  readonly version?: string | undefined;
}

export interface ExtensionResolverInput {
  readonly extension?: (() => BrowserExtension | undefined) | undefined;
  readonly extensionDir?: string | undefined;
  readonly log?: ((message: string) => void) | undefined;
}

export function extensionResolverOf(input: ExtensionResolverInput): () => ExtensionTarget | undefined {
  return () => {
    if (input.extension !== undefined) {
      const found = readExtensionOf(input.extension, input.log === undefined ? undefined : (message) => input.log?.(logLineOf(message)));
      return found === undefined ? undefined : { dir: found.dir, version: found.version };
    }
    if (input.extensionDir === undefined) return undefined;
    return { dir: input.extensionDir, version: bundledExtensionVersion(input.extensionDir) };
  };
}
