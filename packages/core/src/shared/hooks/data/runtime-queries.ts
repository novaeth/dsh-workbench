import type {
  ApiResponse,
  HostSurface,
  RuntimeCapabilities,
  RuntimeProfile,
  RuntimeStatus,
} from '@dsh-workbench/shared';
import { apiGet, HEALTH_ROUTE } from '@dsh-workbench/shared';

export type RuntimeCapabilitiesPayload = {
  readonly capabilities: RuntimeCapabilities;
  readonly runtimeProfile?: RuntimeProfile | null;
  readonly surface?: HostSurface | null;
  readonly runtimes?: Readonly<Record<string, RuntimeStatus>> | null;
};

export function readRuntimeCapabilities(): Promise<ApiResponse<RuntimeCapabilitiesPayload>> {
  return apiGet<RuntimeCapabilitiesPayload>(HEALTH_ROUTE);
}
