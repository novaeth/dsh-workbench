import { describe, expect, it } from 'vitest';
import {
  cardVocabularyOf,
  postChannelOwnersOf,
  seedIsolationOf,
  wbHooksIn,
  wbHooksOf,
} from '../selfcheck/shell-conventions-rules.mjs';

describe('postChannelOwnersOf', () => {
  it('四个注册处各一次就通过', () => {
    const source = 'registerPrefs(); registerActions(); registerProvision(); registerPanelState();';
    expect(postChannelOwnersOf(source)).toEqual({
      passed: true,
      detail: 'registerPrefs=1 registerActions=1 registerProvision=1 registerPanelState=1',
    });
  });

  it('重复注册报出计数', () => {
    const source = 'registerPrefs(); registerPrefs(); registerActions(); registerProvision(); registerPanelState();';
    expect(postChannelOwnersOf(source)).toEqual({
      passed: false,
      detail: 'registerPrefs=2 registerActions=1 registerProvision=1 registerPanelState=1',
    });
  });

  it('缺注册处报 0', () => {
    expect(postChannelOwnersOf('registerPrefs();').passed).toBe(false);
    expect(postChannelOwnersOf('registerPrefs();').detail).toBe(
      'registerPrefs=1 registerActions=0 registerProvision=0 registerPanelState=0',
    );
  });
});

describe('seedIsolationOf', () => {
  const good = {
    seed: 'node scripts/share-data-root.mjs\n',
    patchDocument: "const kept = line.trim() !== '[]';\n",
    isolationExists: false,
  };

  it('四要素齐了就通过', () => {
    expect(seedIsolationOf(good)).toEqual({
      passed: true,
      detail: 'seed 走共用数据根 · 隔离补丁已删 · 空数组会让位',
    });
  });

  it('没走共用数据根就失败', () => {
    expect(seedIsolationOf({ ...good, seed: 'echo dirty\n' })).toEqual({
      passed: false,
      detail: 'seed 没走 · 隔离补丁已删 · 空数组会让位',
    });
  });

  it('隔离补丁还在就失败', () => {
    expect(seedIsolationOf({ ...good, isolationExists: true })).toEqual({
      passed: false,
      detail: 'seed 走共用数据根 · 隔离补丁还在 · 空数组会让位',
    });
  });

  it('还追加隔离层就失败', () => {
    expect(seedIsolationOf({ ...good, seed: 'scripts/share-data-root.mjs\nid: session-persistence-jsonl\n' }).passed).toBe(
      false,
    );
  });

  it('空数组不让位就失败', () => {
    expect(seedIsolationOf({ ...good, patchDocument: 'const kept = line.trim() !== "x";\n' })).toEqual({
      passed: false,
      detail: 'seed 走共用数据根 · 隔离补丁已删 · 空数组没让位',
    });
  });
});

describe('cardVocabularyOf', () => {
  const all = '.wb-card, .wb-cardBody, .wb-rows, .wb-row, .wb-rowKey, .wb-panelBody { color: red; }';

  it('代表类都在就通过', () => {
    const sheets = [{ name: 'board.css', text: all }];
    expect(cardVocabularyOf(sheets)).toEqual({
      passed: true,
      detail: '6 个代表类都在（1 份样式表）',
    });
  });

  it('少了一条就报出来', () => {
    const sheets = [{ name: 'board.css', text: '.wb-card, .wb-cardBody, .wb-rows, .wb-row, .wb-panelBody { color: red; }' }];
    expect(cardVocabularyOf(sheets)).toEqual({
      passed: false,
      detail: '少了几条：wb-rowKey',
    });
  });
});

describe('wbHooksIn', () => {
  it('认得出 data-wb-* 钩子', () => {
    expect(wbHooksIn('.wb-cardBody > :not([data-wb-bleed]) { padding-left: var(--wb-len-8); }')).toEqual([
      '[data-wb-bleed]',
    ]);
  });

  it('外壳自己的属性选择器不误报', () => {
    expect(wbHooksIn('.wb-card[data-platform="darwin"] { background: none; }')).toEqual([]);
  });

  it('同一个钩子只记一次', () => {
    expect(wbHooksIn('[data-wb-dot] { color: red; }\n[data-wb-dot] { color: blue; }')).toEqual(['[data-wb-dot]']);
  });
});

describe('wbHooksOf', () => {
  it('只剩在册钩子时通过', () => {
    const sheets = [{ name: 'board.css', text: '[data-wb-dot] { color: red; }' }];
    expect(wbHooksOf(sheets)).toEqual({ passed: true, detail: '在册 1 条：[data-wb-dot]' });
  });

  it('出现新钩子就失败', () => {
    const sheets = [
      { name: 'board.css', text: '[data-wb-dot] { color: red; }\n.wb-cardBody > :not([data-wb-bleed]) { padding: 0; }' },
    ];
    expect(wbHooksOf(sheets)).toEqual({ passed: false, detail: '新钩子：[data-wb-bleed]' });
  });

  it('在册钩子没用了就失败', () => {
    const sheets = [{ name: 'board.css', text: '.wb-card { color: red; }' }];
    expect(wbHooksOf(sheets)).toEqual({
      passed: false,
      detail: '在册却没用了（删掉登记）：[data-wb-dot]',
    });
  });

  it('新钩子和过期登记同时报', () => {
    const sheets = [{ name: 'board.css', text: '[data-wb-bleed] { color: red; }' }];
    expect(wbHooksOf(sheets)).toEqual({
      passed: false,
      detail: '新钩子：[data-wb-bleed] · 在册却没用了（删掉登记）：[data-wb-dot]',
    });
  });
});
