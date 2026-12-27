import {
  RECORD_BAR_KEY,
  RECORD_FRESH_KEY,
  RECORD_KEY,
  RECORD_KEEP_KEY,
  RECORD_OFF_KEY,
} from './diy-record-keys';

export type RecordScriptKey = 'KEY' | 'KEEP' | 'OFF' | 'BAR' | 'FRESH';

const KEY_VALUES: Record<RecordScriptKey, string> = {
  KEY: RECORD_KEY,
  KEEP: RECORD_KEEP_KEY,
  OFF: RECORD_OFF_KEY,
  BAR: RECORD_BAR_KEY,
  FRESH: RECORD_FRESH_KEY,
};

export const RECORD_BLANK_STATE =
  "{ phase: 'recording', t0: Date.now(), t1: null, href: location.href, dropped: 0, calls: [], shots: 0 }";

export const RECORD_CLEANUP_KEYS: readonly RecordScriptKey[] = ['KEY', 'OFF', 'BAR', 'FRESH'];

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
