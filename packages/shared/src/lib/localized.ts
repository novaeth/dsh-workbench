export interface LocalizedText {
  readonly zh?: string;
  readonly en?: string;
}

export interface LocalizedPair {
  readonly zh: string;
  readonly en: string;
}

export interface LocalizedOptions {
  readonly allowString?: boolean;
}

function trimmedOf(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

export function localizedOf(value: unknown, options: LocalizedOptions = {}): LocalizedText | undefined {
  if (typeof value === 'string') {
    if (options.allowString !== true) return undefined;
    const zh = value.trim();
    return zh === '' ? undefined : { zh };
  }
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return undefined;
  const record = value as Readonly<Record<string, unknown>>;
  const zh = trimmedOf(record['zh']);
  const en = trimmedOf(record['en']);
  if (zh === '' && en === '') return undefined;
  return { ...(zh === '' ? {} : { zh }), ...(en === '' ? {} : { en }) };
}

export function localizedStrictOf(value: unknown): LocalizedPair | undefined {
  const text = localizedOf(value);
  if (text === undefined || text.zh === undefined || text.en === undefined) return undefined;
  return { zh: text.zh, en: text.en };
}
