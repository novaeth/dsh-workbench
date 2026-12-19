import { createElement as h } from 'react';
import { readFileSync } from 'node:fs';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { dictionaries, type Translate } from '@dsh-workbench/shared';

import { ModulesPage, type ModulesPageProps } from '../shell/ModulesPage';
import type { PanelUnit } from '../shell/use-panels';

vi.mock('@deepseek-ai/dsh-client-ui-primitives', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@deepseek-ai/dsh-client-ui-primitives')>();
  return { ...actual, RiskConfirmation: () => null };
});

const HERE = new URL('../', import.meta.url);
const read = (name: string): string => readFileSync(new URL(name, HERE), 'utf8');

const t: Translate = (key, params) => {
  const text = (dictionaries.zh as Record<string, string>)[key] ?? key;
  if (params === undefined) return text;
  return Object.keys(params).reduce(
    (out, name) => out.replaceAll(`{${name}}`, String(params[name])),
    text,
  );
};

const UNIT: PanelUnit = { id: 'issues', titleKey: 'issues.mine', shown: true, source: 'default', hasCard: true };

function render(props: Partial<ModulesPageProps>): string {
  return renderToStaticMarkup(
    h(ModulesPage, {
      t,
      units: [],
      plugins: [],
      workspace: '/repo/operate-web',
      usable: null,
      onOpenMarket: () => undefined,
      onRetry: () => undefined,
      ...props,
    }),
  );
}

describe('面板配置浮层 · 读数的中间态', () => {
  it('★ 读失败：出失败卡与重试，不退回「暂无可用模块」', () => {
    const html = render({ failed: true, detail: 'EACCES: /x/panels.json', code: null, loading: false });

    expect(html).toContain('面板配置没读出来');
    expect(html).toContain('重试');
    expect(html).not.toContain('暂无可用模块');
  });

  it('★ 读取中：出骨架，不再是一块空白', () => {
    const html = render({ loading: true, failed: false });

    expect(html.length).toBeGreaterThan(0);
    expect(html).toContain('wb-skeleton');
    expect(html).not.toContain('暂无可用模块');
  });

  it('★ 旧名单还在但最近一次读失败：名单照常，长句不再塞进浮层', () => {
    const html = render({ loading: false, failed: false, units: [UNIT] });

    expect(html).toContain(t('issues.mine'));
    expect(html).not.toContain('可能已过期');
  });

  it('★ 读成功且没有模块：仍是原来的空态，不被加载态/失败态接管', () => {
    const html = render({ loading: false, failed: false });

    expect(html).toContain('暂无可用模块');
    expect(html).not.toContain('wb-skeleton');
    expect(html).not.toContain('面板配置没读出来');
  });

  it('★ 读数从 useEnabledUnitsState 一路接到浮层：Rightbar 传整份读数，PanelModules 把失败/详情/码/旧值/重试都交下去', () => {
    const rightbar = read('shell/Rightbar.tsx');
    const modules = read('shell/PanelModules.tsx');

    expect(rightbar).toContain('boardRead={panelRead}');
    expect(rightbar).toContain('onRetryRead={retryBoardRead}');
    expect(rightbar).toContain('readStale={panelRead.stale || units.manifestReadFailure() !== null}');
    for (const part of [
      'failed={boardRead.failed}',
      'detail={boardRead.detail}',
      'code={boardRead.code}',
      'onRetry={onRetryRead}',
    ]) {
      expect(modules, part).toContain(part);
    }
  });
});
