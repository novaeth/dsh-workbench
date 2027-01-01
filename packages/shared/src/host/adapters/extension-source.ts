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
