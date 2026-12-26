import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { messagesProblemsOf } from '../messages.mjs';

const roots = [];

function moduleWithMessages(messages) {
  const dir = mkdtempSync(join(tmpdir(), 'wb-module-messages-'));
  roots.push(dir);
  writeFileSync(
    join(dir, 'client.js'),
    `window.__ModuleLoader__.load({ id: '@demo/module-demo', factory: () => ({ apply(ctx) { ctx.get('workbenchUnits').registerUnit({ unit: 'demo', messages: ${JSON.stringify(messages)} }); } }) });`,
  );
  return dir;
}

afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

describe('messagesProblemsOf', () => {
  it('合规的两语言词表没有问题', () => {
    const dir = moduleWithMessages({
      zh: { 'demo.title': '演示', 'demo.empty': '没有条目' },
      en: { 'demo.title': 'Demo', 'demo.empty': 'No entries' },
    });

    expect(messagesProblemsOf(dir, 'demo')).toEqual([]);
  });

  it('两语言不同构、坏前缀、空值都按同一份问题列表报出', () => {
    const dir = moduleWithMessages({
      zh: { 'wrong.key': '错', 'demo.blank': '   ' },
      en: { 'wrong.key': 'Wrong', 'demo.blank': 'x' },
    });

    expect(messagesProblemsOf(dir, 'demo')).toEqual([
      'messages：键必须以 "demo." 开头：wrong.key',
      'messages：zh.demo.blank 是空的',
    ]);
  });

  it('zh 与 en 键数不一样时报不同构', () => {
    const dir = moduleWithMessages({
      zh: { 'demo.a': '甲', 'demo.b': '乙' },
      en: { 'demo.a': 'A' },
    });

    expect(messagesProblemsOf(dir, 'demo')).toEqual(['messages：两语言不同构：zh 2 键 / en 1 键']);
  });
});
