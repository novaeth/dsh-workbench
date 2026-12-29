export interface ProfileSourceCandidate {
  readonly name: string;
  readonly current?: boolean | undefined;
}

export function preferredProfileSource(candidates: readonly ProfileSourceCandidate[]): string {
  const web = candidates.find((candidate) => candidate.name === 'web');
  if (web !== undefined) return web.name;
  const other = candidates.find((candidate) => candidate.current !== true);
  return other?.name ?? candidates[0]?.name ?? '';
}