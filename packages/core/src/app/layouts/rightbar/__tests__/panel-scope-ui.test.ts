import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { dictionaries } from '@dsh-workbench/shared';

const HERE = new URL('../', import.meta.url);
const read = (name: string): string => readFileSync(new URL(name, HERE), 'utf8');

const PANEL_KEYS = [
  'panels.followAll',
  'panels.followAllConfirmTitle',
  'panels.followAllConfirmDetail',
  'panels.followAllConfirmAck',
  'panels.followAllConfirmYes',
  'panels.followAllConfirmNo',
  'panels.groupBackground',
  'panels.onBoard',
  'panels.offBoard',
  'panels.enabled',
  'panels.disabled',
] as const;

const MARKET_KEYS = [
  'panels.market.defaultHint',
  'panels.market.defaultLabel',
  'panels.market.defaultLocked',
] as const;

const INTERNAL = ['外壳', '协议', '声明', '清单', 'apiVersion'];

describe('面板与市场两屏的样式口径', () => {
  const modulesCss = read('shell/ModulesPage.module.css');
  const marketCss = read('../rightbar/market-rightbar.module.css');

  it('★ 没启用的整条压暗，悬停时恢复原亮度', () => {
    expect(modulesCss).toMatch(/\.rowOff \{\s*opacity: 0\.55;\s*\}/);
    expect(modulesCss).toMatch(/\.rowOff:hover \{\s*opacity: 1;\s*\}/);
    expect(modulesCss).not.toContain('switchFollowing');
  });

  it('★ 后台那一组用同一个标题样式，行上不再挂标签', () => {
    expect(modulesCss).not.toContain('.rowTag');
    expect(modulesCss).toMatch(/\.groupTitle \{[^}]*color: var\(--dsw-alias-label-tertiary\)/);
  });

  it('★ 市场行尾那一列：动作钮与开关间距一样，不画分割线', () => {
    const ruleOf = (name: string): string => new RegExp(`\\.${name}\\s*\\{([^}]*)\\}`).exec(marketCss)?.[1] ?? '';
    const gapOf = (body: string): string => /gap:\s*var\((--wb-len-\d+)\)/.exec(body)?.[1] ?? '';

    expect(gapOf(ruleOf('marketEnd'))).not.toBe('');
    expect(gapOf(ruleOf('marketSwitchSeat'))).toBe(gapOf(ruleOf('marketEnd')));
    expect(marketCss).not.toContain('marketSwitchDivider');
    expect(marketCss).not.toMatch(/\.marketSwitchSeat::before/);
    expect(marketCss).not.toContain('marketDefaultNote');
  });
});

describe('两屏与默认启用的文案', () => {
  it('★ 那两条只服务"勾选框 / 压暗"的文案已经删了（两语言都不许留着）', () => {
    for (const language of ['zh', 'en'] as const) {
      for (const key of ['panels.followGlobal', 'panels.followGlobalHint', 'panels.followGlobalLocked', 'panels.ownValueHint'] as const) {
        expect(dictionaries[language][key as never]).toBeUndefined();
      }
    }
  });

  it('★ 两语言文案齐、无内部词："默认"二字必须在市场那颗开关的文案里', () => {
    for (const language of ['zh', 'en'] as const) {
      for (const key of [...PANEL_KEYS, ...MARKET_KEYS]) {
        const sentence = dictionaries[language][key] ?? '';
        expect(sentence.length, `${language}:${key}`).toBeGreaterThan(0);
        for (const word of INTERNAL) expect(sentence, `${language}:${key}:${word}`).not.toContain(word);
      }
      expect(dictionaries[language]['panels.market.defaultLabel']).toContain(
        language === 'zh' ? '默认' : 'default',
      );
    }
  });

  it('★ "恢复默认"这条旧文案已经删了（它做的是"配成空"，名不副实）', () => {
    for (const language of ['zh', 'en'] as const) {
      expect(dictionaries[language]['panels.reset' as never]).toBeUndefined();
    }
  });
});
