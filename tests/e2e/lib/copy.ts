import { en } from '../../../packages/shared/dist/i18n/en.js';
import { zh } from '../../../packages/shared/dist/i18n/zh.js';

type Dictionary = Readonly<Record<string, string>>;

const ZH = zh as Dictionary;
const EN = en as Dictionary;

export function copyFirst(key: string): string {
  const value = ZH[key];
  if (typeof value !== 'string' || value.trim() === '') {
    throw new Error(`E2E 文案键不在词典里：${key}`);
  }
  return value;
}

export function copyOf(key: string): readonly string[] {
  const values = [ZH[key], EN[key]].filter((one): one is string => typeof one === 'string' && one.trim() !== '');
  if (values.length === 0) throw new Error(`E2E 文案键不在词典里：${key}`);
  return [...new Set(values)];
}
