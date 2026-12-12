export type MarketReadProblemKind =
  | 'capability'
  | 'manifests-timeout'
  | 'manifests'
  | 'versions'
  | 'plugins';

export interface MarketReadProblem {
  readonly kind: MarketReadProblemKind;
  readonly detail?: string;
}

export interface MarketReadProblems {
  readonly capability?: MarketReadProblem | null | undefined;
  readonly manifests?: MarketReadProblem | null | undefined;
  readonly versions?: MarketReadProblem | null | undefined;
  readonly plugins?: MarketReadProblem | null | undefined;
}

export interface MarketReadState {
  readonly problems?: MarketReadProblems | null | undefined;
  readonly capabilities?: Readonly<Record<string, { readonly status?: string }>> | null | undefined;
}

export interface MarketProblems {
  readonly capability: MarketReadProblem | null;
  readonly list: MarketReadProblem | null;
  readonly plugins: MarketReadProblem | null;
}

export function problemsOf(input: MarketReadProblems | null | undefined): MarketProblems {
  const manifests = input?.manifests ?? null;
  const versions = input?.versions ?? null;
  const list = manifests?.kind === 'manifests-timeout' ? manifests : (versions ?? manifests);
  return {
    capability: input?.capability ?? null,
    list,
    plugins: input?.plugins ?? null,
  };
}

export function depsUnknownOf(
  capabilities: Readonly<Record<string, { readonly status?: string }>> | null | undefined,
  id: string,
): boolean {
  if (capabilities === null || capabilities === undefined) return true;
  return capabilities[id] === undefined || capabilities[id]?.status === 'unchecked';
}
