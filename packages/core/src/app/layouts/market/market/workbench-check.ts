import type { VersionsCheck } from './module-versions-tickets';

export function workbenchCheckOf(value: {
  readonly workbenchCheck: VersionsCheck;
  readonly allChecking: boolean;
}): VersionsCheck {
  return {
    ...value.workbenchCheck,
    checking: value.workbenchCheck.checking || value.allChecking,
  };
}
