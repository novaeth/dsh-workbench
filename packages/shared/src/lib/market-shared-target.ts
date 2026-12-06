const SHARED_KINDS = ['lib', 'extension', 'bin'] as const;

function hasKind(id: string): boolean {
  return SHARED_KINDS.some((kind) => id.startsWith(`${kind}:`));
}

export function sharedTargetOf(id: string): string {
  return `shared:${hasKind(id) ? id : `lib:${id}`}`;
}

export function sharedIdOfTarget(target: string): string | undefined {
  if (!target.startsWith('shared:')) return undefined;
  const id = target.slice('shared:'.length);
  return hasKind(id) ? id : undefined;
}

export function sharedNameOfTarget(target: string): string | undefined {
  const id = sharedIdOfTarget(target);
  if (id === undefined) return undefined;
  const name = id.slice(id.indexOf(':') + 1);
  return name === '' ? undefined : name;
}
