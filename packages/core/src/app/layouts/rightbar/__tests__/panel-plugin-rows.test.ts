import { describe, expect, it } from 'vitest';
import { dictionaries } from '@dsh-workbench/shared';
import type { CapabilityMap } from '@/shared/hooks/runtime/use-capabilities';
import { selectPanelRows } from '../board/board-selection';
import type { PanelPluginUnit, PanelUnit } from '../../market/shared/use-panels';

const MODULE: PanelUnit = {
  id: 'issues',
  titleKey: 'issues.mine',
  shown: true,
  source: 'user',
  hasCard: true,
};

const PLUGIN: PanelPluginUnit = {
  id: 'plugin:opencli-plugin-inventory',
  pkg: 'opencli-plugin-inventory',
  title: 'inventory',
  shown: false,
  source: 'default',
};

const BROKEN: CapabilityMap = {
  issues: {
    unit: 'issues',
    status: 'missing',
    needs: [{ id: 'extension:demo', kind: 'extension', name: 'demo', status: 'missing', detail: '' }],
  },
};

describe('面板配置那一屏的行：模块 + 插件行', () => {
  it('★ 模块用不了也照样占一行（usable: false），插件行跟在后面', () => {
    const rows = selectPanelRows([MODULE], [PLUGIN], BROKEN);

    expect(rows.map((row) => [row.id, row.usable])).toEqual([
      [MODULE.id, false],
      [PLUGIN.id, undefined],
    ]);
    expect(rows[1]).toEqual({
      id: PLUGIN.id,
      title: 'inventory',
      plugin: true,
      shown: false,
      source: 'default',
    });
  });

  it('没有能力表（还没探到）时插件行也在', () => {
    const rows = selectPanelRows([MODULE], [PLUGIN], null);

    expect(rows.map((row) => row.id)).toEqual([MODULE.id, PLUGIN.id]);
    expect(rows[0]?.plugin).toBe(false);
    expect(rows[0]?.titleKey).toBe('issues.mine');
  });

  it('★ 两语言文案齐、无内部词（后台模块这一组）', () => {
    const internal = ['外壳', '协议', '声明', '清单', 'apiVersion', 'hasCard'];
    for (const language of ['zh', 'en'] as const) {
      const sentence = dictionaries[language]['panels.groupBackground'] ?? '';
      expect(sentence.length, `${language}:groupBackground`).toBeGreaterThan(0);
      for (const word of internal) expect(sentence, `${language}:${word}`).not.toContain(word);
    }
    expect(dictionaries.zh['panels.groupBackground']).toBe('后台模块');
    expect(dictionaries.en['panels.groupBackground']).toBe('Background modules');
  });
});
