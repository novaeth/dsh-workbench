import { existsSync, readFileSync } from 'node:fs';
import { messagesProblemsOf as validateMessages, messageOf } from '@dsh-workbench/shared/host-internal/guards';
import { escapeRegExp } from '@dsh-workbench/shared/host-internal/text';
import { loadRegisteredClientFace } from './client-face.mjs';
import { join } from 'node:path';

const MESSAGE_FILES = ['src/messages.ts', 'src/messages.tsx', 'src/messages.mjs', 'src/messages.js'];

function titleIn(segment, key) {
  const quoted = `['"\`]${escapeRegExp(key)}['"\`]`;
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
    const reason = messageOf(error);
    return [`客户端产物 client.js 无法加载（${reason}）—— 模块文案无法检查`];
  }
  const messages = face?.messages;
  if (messages === undefined) return [];
  return validateMessages(unit, messages).map((problem) => `messages：${problem}`);
}
