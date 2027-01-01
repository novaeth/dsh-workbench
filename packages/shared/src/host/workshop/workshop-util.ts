import { readFileSync } from 'node:fs';
import { outcomeOf, type ValueOutcome } from '../runtime/outcome.js';

export { outcomeOf };
export type { ValueOutcome };

function readJsonOutcomeOf(file: string): ValueOutcome<unknown> {
  const read = outcomeOf(() => readFileSync(file, 'utf8'));
  if (!read.ok) return read;
  return outcomeOf(() => JSON.parse(read.value) as unknown);
}

export function readJson(file: string): unknown {
  const outcome = readJsonOutcomeOf(file);
  return outcome.ok ? outcome.value : undefined;
}
