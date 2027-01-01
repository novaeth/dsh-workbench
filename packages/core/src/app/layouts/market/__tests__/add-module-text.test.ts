import { describe, expect, it } from 'vitest';
import { dictionaries, zh } from '@dsh-workbench/shared';
import { GUIDE_ITEMS, specNameOf } from '../add/add-module-text';

describe('添加模块浮层：引导与规格名字', () => {
  it('★ 引导那三块（包名 / Git / 本地目录）的每个键都在字典里（动态键扫不到，这里钉住）', () => {
    const missing: string[] = [];
    for (const item of GUIDE_ITEMS) {
      for (const key of [item.titleKey, item.exampleKey, item.hintKey]) {
        if (!(key in zh)) missing.push(key);
      }
    }
    expect(missing).toEqual([]);
    expect(GUIDE_ITEMS).toHaveLength(3);
  });


  it('★ 没有包名时按规格推名字；推不出来才叫「未知模块」（中英都有）', () => {
    expect(specNameOf('git+https://github.com/acme/wallet-ui.git#main')).toBe('wallet-ui');
    expect(specNameOf('/Users/me/workbench-module-y')).toBe('workbench-module-y');
    expect(specNameOf('https://r.example/pkg-1.0.0.tgz')).toBe('pkg-1.0.0');
    expect(specNameOf('@scope/name@1.2.3')).toBe('@scope/name');
    for (const language of ['zh', 'en'] as const) {
      expect(dictionaries[language]['panels.market.add.unknownModule'] ?? '').not.toBe('');
    }
  });

});
