import type { SupplyPort } from '@dsh-workbench/shared/host';
import {
  libInstallCommand,
  libUninstallCommand,
  runtimeLayoutOf,
} from '@dsh-workbench/shared/host';
import { createSupplyPort as sharedSupplyPort } from '@dsh-workbench/adapter-supply';

export const CHROME_MCP_RUNTIME_ID = 'chrome-mcp';

const layout = runtimeLayoutOf(CHROME_MCP_RUNTIME_ID);

export function createSupplyPort(): SupplyPort {
  return sharedSupplyPort({
    isolatedRoot: () => layout.root,
    isolatedHome: () => layout.home,
    libInstallCommand: (options) => libInstallCommand({ ...options, prefix: layout.libsPrefix }),
    libUninstallCommand: (options) => libUninstallCommand({ need: options.need, prefix: layout.libsPrefix }),
    createRegistryNotebook: () => ({ sources: () => [], remember: () => [] }),
  });
}
