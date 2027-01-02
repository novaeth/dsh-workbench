import type { Translate } from '../lib/dsh-client.js';
import { zh } from '../i18n/zh.js';

export interface Deferred<T> {
  readonly promise: Promise<T>;
  resolve(value: T): void;
  reject(reason?: unknown): void;
}

export function deferredOf<T = void>(): Deferred<T> {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((done, fail) => {
    resolve = done;
    reject = fail;
  });
  return { promise, resolve, reject };
}

export function translateStubOf(dict: Readonly<Record<string, unknown>> = zh): Translate {
  return (key, params) => {
    const raw = dict[key];
    let text = typeof raw === 'string' ? raw : key;
    if (params === undefined) return text;
    for (const name of Object.keys(params)) {
      text = text.split(`{${name}}`).join(String(params[name]));
    }
    return text;
  };
}

export async function flushTicks(turns = 12): Promise<void> {
  for (let turn = 0; turn < turns; turn += 1) await Promise.resolve();
}
