import { README_SECTION_KEYS } from '@dsh-workbench/shared/host-internal/plugin';

export type ReadmeSectionKey = (typeof README_SECTION_KEYS)[number];

export const SECTION_LABELS: Readonly<Record<ReadmeSectionKey, string>> = {
  see: '你会看到什么',
  do: '你能做什么',
  agent: 'agent 能做什么',
  data: '数据从哪来',
};

export const HEADLESS_LABELS: Readonly<Record<ReadmeSectionKey, string>> = {
  see: '输出',
  do: '触发',
  agent: '批准',
  data: '数据',
};

export function readmeLabelsOf(destination: string | null): Readonly<Record<ReadmeSectionKey, string>> {
  return destination === 'headless' ? HEADLESS_LABELS : SECTION_LABELS;
}

export type ReadmeSectionParse =
  | { readonly ok: true; readonly items: readonly string[] }
  | { readonly ok: false; readonly kind: 'missing' }
  | { readonly ok: false; readonly kind: 'empty' }
  | { readonly ok: false; readonly kind: 'empty-item'; readonly at: number };

export function readmeSectionOf(value: unknown): ReadmeSectionParse {
  if (!Array.isArray(value)) return { ok: false, kind: 'missing' };
  if (value.length === 0) return { ok: false, kind: 'empty' };
  const items: string[] = [];
  for (const [at, one] of value.entries()) {
    if (typeof one !== 'string' || one.trim() === '') return { ok: false, kind: 'empty-item', at };
    items.push(one.trim());
  }
  return { ok: true, items };
}

function comparableTextOf(value: unknown): string | null {
  if (typeof value === 'string') return value.replace(/\s+/gu, ' ').trim();
  if (typeof value !== 'object' || value === null) return null;
  const text = (value as { text?: unknown }).text;
  return typeof text === 'string' ? text.replace(/\s+/gu, ' ').trim() : null;
}

export function readmeSectionItemsOf(value: unknown): readonly string[] | null {
  if (!Array.isArray(value)) return null;
  const items: string[] = [];
  for (const one of value) {
    const text = comparableTextOf(one);
    if (text === null || text === '') return null;
    items.push(text);
  }
  return items;
}

export function readmeDifferenceOf(expected: readonly string[], actual: readonly string[]): string | null {
  const remaining = actual.map((one) => comparableTextOf(one) ?? '').sort();
  for (const item of expected.map((one) => comparableTextOf(one) ?? '').sort()) {
    const at = remaining.indexOf(item);
    if (at === -1) return `缺少「${item}」`;
    remaining.splice(at, 1);
  }
  return remaining.length === 0 ? null : `多出「${remaining[0] ?? ''}」`;
}
