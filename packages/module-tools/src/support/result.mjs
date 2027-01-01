export function verdictOf({ problems = [], notes = [], skip, payload } = {}) {
  const extra = payload === undefined ? {} : payload;
  if (problems.length > 0) return { status: 'fail', notes, problems, ...extra };
  if (skip !== undefined) {
    return { status: 'skip', notes: Array.isArray(skip) ? skip : [skip], problems: [], ...extra };
  }
  return { status: 'pass', notes, problems: [], ...extra };
}

export function resultOf(problems, empty, notes) {
  if (problems.length > 0) return verdictOf({ problems });
  if (empty) return verdictOf({ skip: notes.skip });
  return verdictOf({ notes: [notes.pass] });
}

export function shortSha(value) {
  return typeof value === 'string' && value.length >= 7 ? value.slice(0, 7) : String(value ?? '');
}
