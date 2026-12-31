export function resultOf(problems, empty, notes) {
  if (problems.length > 0) return { status: 'fail', notes: [], problems };
  if (empty) return { status: 'skip', notes: [notes.skip], problems: [] };
  return { status: 'pass', notes: [notes.pass], problems: [] };
}

export function shortSha(value) {
  return typeof value === 'string' && value.length >= 7 ? value.slice(0, 7) : String(value ?? '');
}
