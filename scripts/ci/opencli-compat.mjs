function numericOrText(id) {
  return /^\d+$/u.test(id) ? Number(id) : id;
}

export function parseVersion(text) {
  const found = /^(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?(?:\+[0-9A-Za-z.-]+)?$/u.exec(String(text ?? '').trim());
  if (found === null) return undefined;
  return {
    major: Number(found[1]),
    minor: Number(found[2]),
    patch: Number(found[3]),
    prerelease: found[4] === undefined ? [] : found[4].split('.').map(numericOrText),
  };
}

export function coerceRelease(text) {
  const found = /(\d+)(?:\.(\d+))?(?:\.(\d+))?/u.exec(String(text ?? ''));
  if (found === null) return undefined;
  return {
    major: Number(found[1]),
    minor: Number(found[2] ?? 0),
    patch: Number(found[3] ?? 0),
    prerelease: [],
  };
}

function compareParsed(left, right) {
  for (const key of ['major', 'minor', 'patch']) {
    if (left[key] !== right[key]) return left[key] < right[key] ? -1 : 1;
  }
  const leftIds = left.prerelease;
  const rightIds = right.prerelease;
  if (leftIds.length === 0 && rightIds.length === 0) return 0;
  if (leftIds.length === 0) return 1;
  if (rightIds.length === 0) return -1;
  for (let index = 0; index < Math.max(leftIds.length, rightIds.length); index += 1) {
    const leftId = leftIds[index];
    const rightId = rightIds[index];
    if (leftId === undefined) return -1;
    if (rightId === undefined) return 1;
    if (leftId === rightId) continue;
    const leftNumber = typeof leftId === 'number';
    const rightNumber = typeof rightId === 'number';
    if (leftNumber && rightNumber) return leftId < rightId ? -1 : 1;
    if (leftNumber) return -1;
    if (rightNumber) return 1;
    return leftId < rightId ? -1 : 1;
  }
  return 0;
}

export function compareVersions(left, right) {
  const leftParsed = parseVersion(left);
  const rightParsed = parseVersion(right);
  if (leftParsed === undefined || rightParsed === undefined) return undefined;
  return compareParsed(leftParsed, rightParsed);
}

function comparatorSatisfied(comparator, target) {
  if (comparator === null || typeof comparator !== 'object') return false;
  const operator = typeof comparator.operator === 'string' ? comparator.operator : '';
  if (typeof comparator.version !== 'string' || comparator.version === '') return true;
  const bound = parseVersion(comparator.version);
  if (bound === undefined) return false;
  const order = compareParsed(target, bound);
  if (operator === '' || operator === '=') return order === 0;
  if (operator === '>') return order > 0;
  if (operator === '>=') return order >= 0;
  if (operator === '<') return order < 0;
  if (operator === '<=') return order <= 0;
  return false;
}

export function rangeSatisfiedOf(sets, version) {
  if (!Array.isArray(sets)) return undefined;
  const target = coerceRelease(version);
  if (target === undefined) return undefined;
  return sets.some(
    (set) => Array.isArray(set) && set.every((comparator) => comparatorSatisfied(comparator, target)),
  );
}
