export type GitFailureKind = 'timeout' | 'sandbox' | 'auth' | 'denied' | 'not-found' | 'missing-head' | 'missing-ref' | 'other';

const RULES: readonly (readonly [GitFailureKind, RegExp])[] = [
  ['sandbox', /operation not permitted|\beperm\b/],
  ['missing-head', /couldn'?t find remote ref\s+["']?head|could not find remote ref\s+["']?head/],
  ['missing-ref', /couldn'?t find remote ref|could not find remote ref|not found in upstream origin/],
  [
    'auth',
    /authentication failed|could not read (username|password)|permission denied|terminal prompts disabled|host key verification failed|repository not found|no such identity/,
  ],
  ['denied', /access denied|unauthorized|forbidden/],
  ['not-found', /does not exist|exists on disk, but not in|\bpath\b.*\bnot in\b|unknown revision/],
];

export function gitFailureKindOf(text: string, timedOut = false): GitFailureKind {
  if (timedOut) return 'timeout';
  const lower = text.toLowerCase();
  for (const [kind, pattern] of RULES) {
    if (pattern.test(lower)) return kind;
  }
  return 'other';
}
