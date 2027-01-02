import { translateStubOf } from '@dsh-workbench/shared/testing';
import { createElement as h } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { zh } from '@dsh-workbench/shared';

import { PanelEmpty } from '../shell/ModulesPage';

const t = translateStubOf(zh);

describe('面板配置 · 空态', () => {
  it('★ 保留原来的一屏：插图 + 一句状态 + 一句去处 + 去市场', () => {
    const html = renderToStaticMarkup(h(PanelEmpty, { t, onOpenMarket: () => undefined }));

    expect(html).toContain('暂无可用模块。');
    expect(html).toContain('到模块市场安装；安装完成后在这里勾选。');
    expect(html).toContain('<svg');
  });
});
