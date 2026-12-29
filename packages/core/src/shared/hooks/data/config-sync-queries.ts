import type { ApiResponse } from '@dsh-workbench/shared';
import { apiGet } from '@dsh-workbench/shared';
import {
  CONFIG_SYNC_ROUTE,
  type ConfigSyncSnapshot,
} from '@dsh-workbench/shared/contract/protocol/config-sync';

export function readConfigSync(
  source: string,
  signal: AbortSignal,
): Promise<ApiResponse<ConfigSyncSnapshot>> {
  return apiGet<ConfigSyncSnapshot>(CONFIG_SYNC_ROUTE, source === '' ? {} : { source }, { signal });
}
