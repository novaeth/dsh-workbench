import { describe, expect, it } from 'vitest';
import {
  classNamesIn,
  cssRootOf,
  customPropertiesIn,
  hasRuleDeclaration,
  keyframesNamesIn,
  selectorMatchesIn,
  topLevelBlocksIn,
  varReferencesIn,
} from '../css-facts.mjs';

describe('css-facts：CSS 走 postcss 语法树，注释和字面量不算', () => {
  it('类名只在选择器里取', () => {
    const root = cssRootOf('/* .ghost { } */\n.real, .b:hover { content: ".fake"; }');
    expect([...classNamesIn(root)]).toEqual(['real', 'b']);
  });

  it('选择器匹配只回来规则选择器里的命中', () => {
    const root = cssRootOf('.a[data-wb-x] > :not([data-wb-y]) { color: red; } /* [data-wb-z] */');
    expect(selectorMatchesIn(root, /\[data-wb-[a-z0-9-]+\]/g)).toEqual(['[data-wb-x]', '[data-wb-y]']);
  });

  it('自定义属性定义与 var 引用成对（含 fallback、at-rule 参数）', () => {
    const root = cssRootOf(
      ':root { --wb-a: 1px; --other: var(--wb-b, 2px); }\n@media (min-width: var(--wb-c)) {}',
    );
    expect([...customPropertiesIn(root)]).toEqual(['--wb-a', '--other']);
    expect([...varReferencesIn(root)]).toEqual(['--wb-b', '--wb-c']);
  });

  it('keyframes 名与顶层块计数不含注释', () => {
    const root = cssRootOf('/* x */\n@keyframes spin { from { opacity: 0; } }\n.a { animation: spin 1s; }');
    expect([...keyframesNamesIn(root)]).toEqual(['spin']);
    expect(topLevelBlocksIn(root)).toBe(2);
  });

  it('按规则查声明：选择器精确、属性名与值都要对', () => {
    const root = cssRootOf('.row { flex: none; }\n.row:hover { flex: 1; }\nlabel.row { flex: none; }');
    expect(hasRuleDeclaration(root, '.row', 'flex', /^none$/)).toBe(true);
    expect(hasRuleDeclaration(root, '.row', 'flex', /^1$/)).toBe(false);
    expect(hasRuleDeclaration(root, 'label.row', 'flex', /^none$/)).toBe(true);
    expect(hasRuleDeclaration(root, '.missing', 'flex', /^none$/)).toBe(false);
  });
});
