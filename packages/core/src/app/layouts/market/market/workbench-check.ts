interface CheckState {
  readonly checking: boolean;
  readonly failed: boolean;
  readonly checkedAt: number | null;
}

export function workbenchCheckOf(value: {
  readonly workbenchCheck: CheckState;
  readonly allChecking: boolean;
}): CheckState {
  return {
    ...value.workbenchCheck,
    checking: value.workbenchCheck.checking || value.allChecking,
  };
}
