export function resultOf(problems, empty, notes) {
  if (problems.length > 0) return { status: 'fail', notes: [], problems };
  if (empty) return { status: 'skip', notes: [notes.skip], problems: [] };
  return { status: 'pass', notes: [notes.pass], problems: [] };
}
