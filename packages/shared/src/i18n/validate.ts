import { asRecord } from '../contract/guards.js';

function dictionaryOf(raw: unknown): Readonly<Record<string, unknown>> {
  const record = asRecord(raw);
  return record ?? {};
}

export function messagesProblemsOf(unit: string, messages: unknown): readonly string[] {
  const record = asRecord(messages);
  const zh = dictionaryOf(record?.['zh']);
  const en = dictionaryOf(record?.['en']);
  const zhKeys = Object.keys(zh).sort();
  const enKeys = Object.keys(en).sort();
  const same = zhKeys.length === enKeys.length && zhKeys.every((key, index) => key === enKeys[index]);
  const problems: string[] = [];
  if (!same) problems.push(`两语言不同构：zh ${zhKeys.length} 键 / en ${enKeys.length} 键`);
  for (const key of [...new Set([...zhKeys, ...enKeys])].sort()) {
    if (!key.startsWith(`${unit}.`)) problems.push(`键必须以 "${unit}." 开头：${key}`);
  }
  for (const [language, dictionary] of [
    ['zh', zh],
    ['en', en],
  ] as const) {
    for (const key of Object.keys(dictionary).sort()) {
      const value = dictionary[key];
      if (typeof value !== 'string') problems.push(`${language}.${key} 不是字符串`);
      else if (value.trim() === '') problems.push(`${language}.${key} 是空的`);
    }
  }
  return problems;
}
