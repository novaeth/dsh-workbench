import { parseJsonLoose } from './text.js';

export interface LooseJsonOptions {
  readonly fenced?: boolean;
  readonly shape?: 'object' | 'array';
}

function unfencedOf(text: string): string {
  return text.trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '');
}

export function looseJsonOf(text: string, options: LooseJsonOptions = {}): unknown {
  const raw = options.fenced === true ? unfencedOf(text) : text;
  const parsed = parseJsonLoose(raw);
  if (options.shape === 'object') {
    return typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed) ? parsed : undefined;
  }
  if (options.shape === 'array') return Array.isArray(parsed) ? parsed : undefined;
  return parsed;
}
