export type VersionVerdict = 'satisfied' | 'unsatisfied' | 'malformed';

interface SemverOrder {
  readonly core: readonly [number, number, number];
  readonly pre: readonly string[];
}

const SEMVER_PATTERN =
  /^v?(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-((?:0|[1-9]\d*|\d*[A-Za-z-][0-9A-Za-z-]*)(?:\.(?:0|[1-9]\d*|\d*[A-Za-z-][0-9A-Za-z-]*))*))?(?:\+[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?$/;

const FLOOR_PATTERN = /^>=\s*(.+)$/;

const NUMERIC_IDENTIFIER = /^\d+$/;

function semverOrderOf(text: string): SemverOrder | undefined {
  const match = SEMVER_PATTERN.exec(text.trim());
  if (match === null) return undefined;
  return {
    core: [Number(match[1]), Number(match[2]), Number(match[3])],
    pre: match[4] === undefined ? [] : match[4].split('.'),
  };
}

function precedenceOf(left: SemverOrder, right: SemverOrder): number {
  for (let i = 0; i < 3; i += 1) {
    if (left.core[i] === right.core[i]) continue;
    return left.core[i] > right.core[i] ? 1 : -1;
  }
  if (left.pre.length === 0 && right.pre.length === 0) return 0;
  if (left.pre.length === 0) return 1;
  if (right.pre.length === 0) return -1;
  const length = Math.max(left.pre.length, right.pre.length);
  for (let i = 0; i < length; i += 1) {
    const one = left.pre[i];
    const other = right.pre[i];
    if (one === undefined) return -1;
    if (other === undefined) return 1;
    if (one === other) continue;
    const oneNumeric = NUMERIC_IDENTIFIER.test(one);
    const otherNumeric = NUMERIC_IDENTIFIER.test(other);
    if (oneNumeric && otherNumeric) return Number(one) > Number(other) ? 1 : -1;
    if (oneNumeric !== otherNumeric) return oneNumeric ? -1 : 1;
    return one > other ? 1 : -1;
  }
  return 0;
}

export function versionFloorVerdictOf(
  floorText: string | undefined,
  versionText: string | undefined,
): VersionVerdict {
  const floor = FLOOR_PATTERN.exec((floorText ?? '').trim());
  if (floor === null) return 'malformed';
  const bound = semverOrderOf(floor[1]);
  const version = semverOrderOf(versionText ?? '');
  if (bound === undefined || version === undefined) return 'malformed';
  return precedenceOf(version, bound) >= 0 ? 'satisfied' : 'unsatisfied';
}
