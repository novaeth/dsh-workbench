import { existsSync, readFileSync } from 'node:fs';
import { loadRegisteredClientFace } from './client-face.mjs';
import { join } from 'node:path';

const MESSAGE_FILES = ['src/messages.ts', 'src/messages.tsx', 'src/messages.mjs', 'src/messages.js'];

function titleIn(segment, key) {
  const quoted = `['"\`]${key.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}['"\`]`;
  const match = new RegExp(`${quoted}\\s*:\\s*['"\`]([^'"\`]*)['"\`]`).exec(segment);
  return match === null ? '' : match[1].trim();
}

export function cardTitleFromMessages(root, unit) {
  if (unit === '') return undefined;
  const key = `${unit}.cardTitle`;
  for (const file of MESSAGE_FILES) {
    let text;
    try {
      text = readFileSync(join(root, file), 'utf8');
    } catch {
      continue;
    }
    const zhAt = text.search(/\bzh\s*:/);
    const enAt = text.search(/\ben\s*:/);
    const zh = zhAt === -1 ? '' : titleIn(text.slice(zhAt, enAt === -1 ? text.length : enAt), key);
    const en = enAt === -1 ? '' : titleIn(text.slice(enAt), key);
    if (zh === '' && en === '') continue;
    return { ...(zh === '' ? {} : { zh }), ...(en === '' ? {} : { en }) };
  }
  return undefined;
}
export function moduleMessagesOf(dir, unit) {
  const at = join(dir, 'client.js');
  if (!existsSync(at) || typeof unit !== 'string' || unit === '') return undefined;
  const face = loadRegisteredClientFace(at);
  return face?.messages;
}

export function messagesProblemsOf(dir, unit) {
  const at = join(dir, 'client.js');
  if (!existsSync(at) || typeof unit !== 'string' || unit === '') return [];
  let face;
  try {
    face = loadRegisteredClientFace(at);
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    return [`客户端产物 client.js 无法加载（${reason}）—— 模块文案无法检查`];
  }
  const messages = face?.messages;
  if (messages === undefined) return [];
  const zh = messages.zh ?? {};
  const en = messages.en ?? {};
  const zhKeys = Object.keys(zh).sort();
  const enKeys = Object.keys(en).sort();
  const same = zhKeys.length === enKeys.length && zhKeys.every((key, index) => key === enKeys[index]);
  if (!same) {
    return [
      `messages 两语言不同构：zh ${zhKeys.length} 键 / en ${enKeys.length} 键 —— ` +
        '运行时这一处不合规会让整份文案被丢掉，界面显示键名而不是文案',
    ];
  }
  const problems = [];
  for (const [language, dictionary] of [
    ['zh', zh],
    ['en', en],
  ]) {
    for (const [key, value] of Object.entries(dictionary)) {
      if (!key.startsWith(`${unit}.`)) {
        problems.push(`messages 的键必须以 "${unit}." 开头：${key}`);
      }
      if (typeof value !== 'string' || value.trim() === '') {
        problems.push(
          `messages 的 ${language}.${key} 是空的 —— 运行时一个空值就会让整份文案被丢掉，界面显示键名`,
        );
      }
    }
  }
  return problems;
}
