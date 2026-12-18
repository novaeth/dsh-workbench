import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import type { UnitManifest } from '@dsh-workbench/shared';
import { installedRows, marketActions } from '../market-rows/market-rows';

const read = (name: string): string => readFileSync(new URL(`../${name}`, import.meta.url), 'utf8');

const unit: UnitManifest = {
  id: 'issues',
  titleKey: 'issues.mine',
  card: { order: 10 },
  tools: [],
  host: { inject: [] },
};

describe('行内只留一颗主按钮', () => {
  it('★ 市场行用 compact；详情仍给全部动作', () => {
    const source = read('market-sections/market-section.tsx');
    expect(source).toContain('const actions = compact ? allActions.slice(0, 1) : allActions;');
    expect(source).toMatch(/onRequest=\{\(action\) => onAct\(action\)\}[\s\S]{0,120}compact/);
  });

  it('★ 主按钮就是动作列表里的第一颗（更新在前，卸载在后）', () => {
    const row = installedRows(
      [{ unit: 'issues', pkg: '@p/issues', installed: '0.1.0', latest: '0.2.0' }],
      [unit],
      new Set(),
    )[0];
    expect(marketActions(row!).slice(0, 1)).toEqual(['update-bundle']);
    expect(marketActions(row!).slice(-1)).toEqual(['remove-bundle']);
  });
});
