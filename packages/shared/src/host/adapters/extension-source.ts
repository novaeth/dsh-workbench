import { join } from 'node:path';
import { readJsonObject } from '../runtime/fs/read-json.js';
import type { BrowserExtension } from '../../contract/capabilities.js';

export function readExtensionOf(
  read: () => BrowserExtension | undefined,
  log?: ((message: string) => void) | undefined,
): BrowserExtension | undefined {
  try {
    return read();
  } catch (error) {
    log?.(`读取浏览器扩展目录失败：${String(error)}`);
    return undefined;
  }
}

export const EXTENSION_MANIFEST_FILE = 'manifest.json';

export function extensionManifestVersionOf(dir: string | undefined): string | undefined {
  if (dir === undefined) return undefined;
  const version = readJsonObject(join(dir, EXTENSION_MANIFEST_FILE))?.['version'];
  return typeof version === 'string' && version.trim() !== '' ? version.trim() : undefined;
}
