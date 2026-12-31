export const RECORD_KEY = '__dshDiyRecord';
export const RECORD_KEEP_KEY = '__dshDiyRecordKeep';
export const RECORD_OFF_KEY = '__dshDiyRecordOff';
export const RECORD_BAR_KEY = '__dshDiyRecordBar';
export const RECORD_FRESH_KEY = '__dshDiyRecordFresh';
export const CALL_CAP = 50;
export const BODY_MAX = 16384;

export const RECORD_DOM_IDS = {
  bar: '__dsh-record-bar',
  glow: '__dsh-record-glow',
  barStyle: '__dsh-record-bar-style',
} as const;

export const RECORD_WAKE_NAME = '__dshRecordWake';

export type RecordScriptKey = 'KEY' | 'KEEP' | 'OFF' | 'BAR' | 'FRESH';

const KEY_VALUES: Record<RecordScriptKey, string> = {
  KEY: RECORD_KEY,
  KEEP: RECORD_KEEP_KEY,
  OFF: RECORD_OFF_KEY,
  BAR: RECORD_BAR_KEY,
  FRESH: RECORD_FRESH_KEY,
};

export const RECORD_BLANK_FIELDS = {
  phase: "'recording'",
  t0: 'Date.now()',
  t1: 'null',
  href: 'location.href',
  dropped: '0',
  calls: '[]',
  shots: '0',
} as const;

export const RECORD_BLANK_STATE = `{ ${Object.entries(RECORD_BLANK_FIELDS)
  .map(([name, expression]) => `${name}: ${expression}`)
  .join(', ')} }`;

export const RECORD_CLEANUP_KEYS: readonly RecordScriptKey[] = ['KEY', 'OFF', 'BAR', 'FRESH'];

export interface RecordCall {
  readonly key: string;
  readonly method: string;
  readonly url: string;
  readonly body: string;
  readonly status: number;
  readonly ct: string;
  readonly response: string;
  readonly at: number;
  readonly source: 'hook' | 'capture';
}

export interface RecordPageRead {
  readonly ok: boolean;
  readonly code: string;
  readonly phase: string;
  readonly t0: number | null;
  readonly t1: number | null;
  readonly href: string;
  readonly here: string;
  readonly dropped: number;
  readonly hooked: boolean | null;
  readonly unhooked: boolean;
  readonly shots: number;
  readonly calls: readonly RecordCall[];
  readonly snap: RecordSnapRead | null;
}

export interface RecordSnapRead {
  readonly href: string;
  readonly title: string;
  readonly bytes: number;
  readonly truncated: boolean;
  readonly at: number;
  readonly fields: number;
  readonly required: readonly string[];
}

type RawBox = Record<string, unknown>;

const textOf = (value: unknown): string => (typeof value === 'string' ? value : '');
const numberOr = (value: unknown, fallback: number): number => (typeof value === 'number' ? value : fallback);

const recordCallsOf = (value: unknown): RecordCall[] => {
  const calls: RecordCall[] = [];
  const rows = Array.isArray(value) ? value : [];
  for (const one of rows) {
    if (typeof one !== 'object' || one === null) continue;
    const row = one as RawBox;
    calls.push({
      key: '',
      method: textOf(row['method']),
      url: textOf(row['url']),
      body: textOf(row['body']),
      status: numberOr(row['status'], 0),
      ct: textOf(row['ct']),
      response: textOf(row['response']),
      at: numberOr(row['at'], 0),
      source: 'hook',
    });
  }
  return calls;
};

const snapOf = (raw: unknown): RecordSnapRead | null => {
  if (typeof raw !== 'object' || raw === null) return null;
  const box = raw as RawBox;
  const required = Array.isArray(box['required'])
    ? box['required'].filter((one): one is string => typeof one === 'string').slice(0, 20)
    : [];
  return {
    href: textOf(box['href']),
    title: textOf(box['title']),
    bytes: numberOr(box['bytes'], 0),
    truncated: box['truncated'] === true,
    at: numberOr(box['at'], 0),
    fields: numberOr(box['fields'], 0),
    required,
  };
};

const RECORD_PAGE_FIELDS = {
  phase: {
    script: (source: string) => `typeof ${source}.phase === 'string' ? ${source}.phase : 'armed'`,
    parse: (raw: RawBox) => (typeof raw['phase'] === 'string' ? raw['phase'] : 'none'),
  },
  t0: {
    script: (source: string) => `${source}.t0 === undefined ? null : ${source}.t0`,
    parse: (raw: RawBox): number | null => (typeof raw['t0'] === 'number' ? raw['t0'] : null),
  },
  t1: {
    script: (source: string) => `${source}.t1 === undefined ? null : ${source}.t1`,
    parse: (raw: RawBox): number | null => (typeof raw['t1'] === 'number' ? raw['t1'] : null),
  },
  href: {
    script: (source: string) => `typeof ${source}.href === 'string' ? ${source}.href : ''`,
    parse: (raw: RawBox) => textOf(raw['href']),
  },
  here: {
    script: () => 'location.href',
    parse: (raw: RawBox) => textOf(raw['here']),
  },
  dropped: {
    script: (source: string) => `typeof ${source}.dropped === 'number' ? ${source}.dropped : 0`,
    parse: (raw: RawBox) => numberOr(raw['dropped'], 0),
  },
  shots: {
    script: (source: string) => `typeof ${source}.shots === 'number' ? ${source}.shots : 0`,
    parse: (raw: RawBox) => numberOr(raw['shots'], 0),
  },
  calls: {
    script: (source: string) => `Array.isArray(${source}.calls) ? ${source}.calls : []`,
    parse: (raw: RawBox) => recordCallsOf(raw['calls']),
  },
  snap: {
    script: (source: string) =>
      `typeof ${source}.snap !== 'object' || ${source}.snap === null ? null : { href: String(${source}.snap.href === undefined ? '' : ${source}.snap.href), title: String(${source}.snap.title === undefined ? '' : ${source}.snap.title), bytes: typeof ${source}.snap.bytes === 'number' ? ${source}.snap.bytes : 0, truncated: ${source}.snap.truncated === true, at: typeof ${source}.snap.at === 'number' ? ${source}.snap.at : 0, fields: Array.isArray(${source}.snap.fields) ? ${source}.snap.fields.length : 0, required: Array.isArray(${source}.snap.fields) ? ${source}.snap.fields.filter((one) => one !== null && typeof one === 'object' && one.required === true).map((one) => String(one.name === undefined ? '' : one.name)).slice(0, 20) : [] }`,
    parse: (raw: RawBox) => snapOf(raw['snap']),
  },
} as const;

export function recordPageSnippet(indent = '  '): string {
  const fields = Object.entries(RECORD_PAGE_FIELDS).map(
    ([name, field]) => `${indent}  ${name}: ${field.script('state')},`,
  );
  return [
    `${indent}const page = (hooked) => ({`,
    `${indent}  ok: true,`,
    `${indent}  hooked,`,
    ...fields,
    `${indent}});`,
  ].join('\n');
}

export function recordStopReceiptSnippet(indent = '  '): string {
  return [
    `${indent}const read = state !== null && typeof state === 'object' ? state : {};`,
    `${indent}return {`,
    `${indent}  ok: true,`,
    `${indent}  unhooked,`,
    `${indent}  phase: typeof read.phase === 'string' ? read.phase : 'none',`,
    `${indent}  t0: read.t0 === undefined ? null : read.t0,`,
    `${indent}  t1: read.t1 === undefined ? null : read.t1,`,
    `${indent}  calls: Array.isArray(read.calls) ? read.calls : [],`,
    `${indent}  dropped: typeof read.dropped === 'number' ? read.dropped : 0,`,
    `${indent}};`,
  ].join('\n');
}

export function recordPageOf(payload: Record<string, unknown> | undefined): RecordPageRead {
  const raw = payload ?? {};
  return {
    ok: raw['ok'] === true,
    code: textOf(raw['code']),
    phase: RECORD_PAGE_FIELDS.phase.parse(raw),
    t0: RECORD_PAGE_FIELDS.t0.parse(raw),
    t1: RECORD_PAGE_FIELDS.t1.parse(raw),
    href: RECORD_PAGE_FIELDS.href.parse(raw),
    here: RECORD_PAGE_FIELDS.here.parse(raw),
    dropped: RECORD_PAGE_FIELDS.dropped.parse(raw),
    hooked: typeof raw['hooked'] === 'boolean' ? raw['hooked'] : null,
    shots: RECORD_PAGE_FIELDS.shots.parse(raw),
    unhooked: raw['unhooked'] === 1 || raw['unhooked'] === true,
    calls: RECORD_PAGE_FIELDS.calls.parse(raw),
    snap: RECORD_PAGE_FIELDS.snap.parse(raw),
  };
}

export function recordKeyConst(name: RecordScriptKey, indent = '  '): string {
  return `${indent}const ${name} = ${JSON.stringify(KEY_VALUES[name])};`;
}

export function recordKeysConst(names: readonly RecordScriptKey[], indent = '  '): string {
  return names.map((name) => recordKeyConst(name, indent)).join('\n');
}

export function readRecordStateSnippet(indent = '  '): string {
  return [
    `${indent}let state = window[KEY] !== null && typeof window[KEY] === 'object' ? window[KEY] : null;`,
    `${indent}if (state === null) {`,
    `${indent}  try {`,
    `${indent}    const raw = sessionStorage.getItem(KEEP);`,
    `${indent}    state = raw === null ? null : JSON.parse(raw);`,
    `${indent}  } catch (error) {`,
    `${indent}    state = null;`,
    `${indent}  }`,
    `${indent}}`,
  ].join('\n');
}

export function clearWindowKeysSnippet(indent = '  '): string {
  return RECORD_CLEANUP_KEYS.map((name) =>
    [
      `${indent}try {`,
      `${indent}  delete window[${name}];`,
      `${indent}} catch (error) {`,
      `${indent}  window[${name}] = undefined;`,
      `${indent}}`,
    ].join('\n'),
  ).join('\n');
}

export function clearWindowKeysLoopSnippet(indent = '  '): string {
  return [
    `${indent}for (const name of [${RECORD_CLEANUP_KEYS.join(', ')}]) {`,
    `${indent}  try {`,
    `${indent}    delete window[name];`,
    `${indent}  } catch (error) {}`,
    `${indent}  window[name] = undefined;`,
    `${indent}}`,
  ].join('\n');
}

export function removeRecordBarResizeSnippet(indent = '  ', shell = 'shell'): string {
  return [
    `${indent}if (${shell} !== null && typeof ${shell} === 'object' && typeof ${shell}.removeResize === 'function') {`,
    `${indent}  try {`,
    `${indent}    ${shell}.removeResize();`,
    `${indent}  } catch (error) {}`,
    `${indent}}`,
  ].join('\n');
}
