import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { zh, type Translate } from '@dsh-workbench/shared';
import { AddModulePending } from '../add/AddModuleStages';

const t = ((key: string) => (zh as Record<string, string>)[key] ?? key) as unknown as Translate;

const view = {
  categories: [
    { key: 'prepare', label: '准备环境' },
    { key: 'install', label: '安装依赖' },
    { key: 'wire', label: '关联运行时' },
    { key: 'finish', label: '应用更改' },
  ],
  current: 2,
} as const;

describe('添加模块的安装进度', () => {
  it('★ 四个大类一次画全，完成 / 当前 / 未开始三态分开', () => {
    const html = renderToStaticMarkup(createElement(AddModulePending, { t, kind: 'installing', view }));

    expect(html.match(/data-state="(done|current|pending)"/gu)).toEqual([
      'data-state="done"',
      'data-state="done"',
      'data-state="current"',
      'data-state="pending"',
    ]);
    expect(html).toContain('准备环境');
    expect(html).toContain('安装依赖');
    expect(html).toContain('关联运行时');
    expect(html).toContain('应用更改');
    expect(html.indexOf('准备环境')).toBeLessThan(html.indexOf('安装依赖'));
    expect(html.indexOf('安装依赖')).toBeLessThan(html.indexOf('关联运行时'));
    expect(html.indexOf('关联运行时')).toBeLessThan(html.indexOf('应用更改'));
  });

  it('检查阶段只有标题，不画安装步骤', () => {
    const html = renderToStaticMarkup(createElement(AddModulePending, { t, kind: 'inspecting' }));

    expect(html).toContain(zh['panels.market.add.classifying']);
    expect(html).not.toContain(zh['panels.market.add.installingTitle']);
    expect(html).not.toContain('准备环境');
  });
});
