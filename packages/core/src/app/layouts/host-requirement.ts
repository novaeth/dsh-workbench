import { requirementVersionText, type Deployment } from '@dsh-workbench/shared';
import { clientSurface } from '@/shared/api/platform/client';
import { hostSurfaceValue } from '@/shared/hooks/runtime/use-runtime-capabilities';

export type HostActionKey =
  | 'panels.market.needsHostAction.desktop'
  | 'panels.market.needsHostAction.dsh';

export function deploymentOf(): Deployment {
  return hostSurfaceValue()?.deployment ?? clientSurface().deployment;
}

export function hostLabel(): string {
  return deploymentOf() === 'desktop' ? 'DeepSeek Harness' : 'dsh';
}

export function hostActionKey(): HostActionKey {
  return deploymentOf() === 'desktop' ? 'panels.market.needsHostAction.desktop' : 'panels.market.needsHostAction.dsh';
}

export function hostRequirementParams(
  requirements: Readonly<Record<string, string>> | undefined,
  runtimeVersion: string | undefined,
): Readonly<Record<string, string>> | undefined {
  const version = requirementVersionText(requirements);
  if (version === undefined || runtimeVersion === undefined) return undefined;
  return { host: hostLabel(), version, runtime: runtimeVersion };
}
