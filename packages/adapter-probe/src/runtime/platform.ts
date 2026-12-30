import { hostOsOf, shellKindOf } from '@dsh-workbench/shared/host-internal/platform';
import type { ShellKind } from '@dsh-workbench/shared/host-internal/platform';
import type { HostOs } from '@dsh-workbench/shared/contract/protocol/platform';

export {
  hostOsOf,
  hostSurface,
  profileNameOf,
  shellKindOf,
  type HostSurfaceInput,
} from '@dsh-workbench/shared/host-internal/platform';

export function currentHostOs(): HostOs {
  return hostOsOf();
}

export function currentShellKind(): ShellKind {
  return shellKindOf();
}

export function platformName(): string {
  return currentHostOs();
}
