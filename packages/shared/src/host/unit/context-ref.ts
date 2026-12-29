import { CONTEXT_MARKER_NAME, encodeRef, type ContextRef } from '../../api/context-ref.js';

const MARKER = new RegExp(`@${CONTEXT_MARKER_NAME}:([a-z][a-z0-9-]*:[A-Za-z0-9._~%#/-]+)`, 'g');

const TRAILING_PUNCTUATION = /[.,;:!?]+$/;


export function decodeRef(text: string): ContextRef | undefined {
  const at = text.indexOf(':');
  if (at <= 0 || at === text.length - 1) return undefined;
  const kind = text.slice(0, at);
  if (!/^[a-z][a-z0-9-]*$/.test(kind)) return undefined;
  const parts = text.slice(at + 1).split('/').filter((part) => part !== '');
  if (parts.length === 0) return undefined;
  return { kind, parts };
}


export function parseMarkers(text: string): ContextRef[] {
  const seen = new Set<string>();
  const refs: ContextRef[] = [];
  for (const match of String(text ?? '').matchAll(MARKER)) {
    const raw = match[1].replace(TRAILING_PUNCTUATION, '');
    const ref = decodeRef(raw);
    if (ref === undefined) continue;
    const key = encodeRef(ref);
    if (seen.has(key)) continue;
    seen.add(key);
    refs.push(ref);
  }
  return refs;
}
