export interface InstallIntent {
  readonly install: () => void;
  readonly rollback: () => void;
  readonly onFailure: (error: unknown) => void;
}

export function installOrFallback(intent: InstallIntent): boolean {
  try {
    intent.install();
    return true;
  } catch (error) {
    try {
      intent.rollback();
    } catch {
      intent.onFailure(error);
      return false;
    }
    intent.onFailure(error);
    return false;
  }
}
