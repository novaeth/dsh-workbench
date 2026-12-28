import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { IconBrandMarkColor, IconNpm } from '@dsh-workbench/shared';
import { IconCordisPluginOutlineRegular, PluginArtworkDefault } from '@deepseek-ai/dsh-client-ui-primitives';
import {
  marketRowKind,
  packageIcon,
  sharedRowKind,
  type PackageKind,
} from '../market-rows/market-row-icon';
import type { MarketRow } from '../market-rows/market-row-types';
import type { SharedRow } from '../market-rows/market-rows';
import { rowOf } from './row-fixture';

const KINDS: readonly PackageKind[] = ['module', 'plugin', 'lib', 'workbench'];

function typeOf(kind: PackageKind): unknown {
  return (packageIcon(kind) as { type?: unknown }).type;
}

function moduleRow(extra: Partial<Parameters<typeof rowOf>[0]> = {}): MarketRow {
  return rowOf({ id: 'x', titleKey: 'x.title', ...extra });
}

function sharedRow(kind: 'extension' | 'lib'): SharedRow {
  return { id: `${kind}:x`, kind, label: 'x', usedByKeys: [], state: 'installed', canUpdate: false };
}

describe('包那一类行的图标', () => {
  it('★ 四种类型各有各的图标（模块 / opencli 插件 / npm 包 / 工作台自己）', () => {
    const types = KINDS.map(typeOf);

    for (const [index, type] of types.entries()) expect(type, KINDS[index]).toBeTruthy();
    expect(new Set(types).size).toBe(KINDS.length);
  });

  it('图标尺寸跟着 48px 图标框走：模块插画 36，其余 28', () => {
    expect((packageIcon('module') as { props?: { size?: number } }).props?.size).toBe(36);
    for (const kind of ['plugin', 'lib', 'workbench'] as const) {
      expect((packageIcon(kind) as { props?: { size?: number } }).props?.size, kind).toBe(28);
    }
  });

  it('模块行：默认是模块；插件行是插件；工作台那一行是工作台自己', () => {
    expect(marketRowKind(moduleRow())).toBe('module');
    expect(marketRowKind(moduleRow({ local: true }))).toBe('module');
    expect(marketRowKind(moduleRow({ kind: 'plugin' }))).toBe('plugin');
    expect(marketRowKind(moduleRow({ kind: 'workbench' }))).toBe('workbench');
  });

  it('共用依赖那些行：插件一份、普通 npm 包另一份', () => {
    expect(sharedRowKind(sharedRow('extension'))).toBe('plugin');
    expect(sharedRowKind(sharedRow('lib'))).toBe('lib');
  });

  it('★ 工作台那一行用的是工作台自己的彩色标（市场里不跟文字色走）', () => {
    expect((packageIcon('workbench') as { type?: unknown }).type).toBe(IconBrandMarkColor);
  });

  it('★ 模块那枚用 dsh 的默认插画（跟发现页卡片同一枚）', () => {
    expect((packageIcon('module') as { type?: unknown }).type).toBe(PluginArtworkDefault);
  });

  it('★ 插件那枚由适配器交的品牌标画：给了 data URL 就是 img，没给就落通用插件标', () => {
    const brand = 'data:image/svg+xml;charset=utf-8,%3Csvg%3E%3C%2Fsvg%3E';
    const el = packageIcon('plugin', brand) as { type?: unknown; props?: { src?: string } };
    expect(el.type).toBe('img');
    expect(el.props?.src).toBe(brand);
    expect((packageIcon('plugin', undefined) as { type?: unknown }).type).toBe(IconCordisPluginOutlineRegular);
  });

  it('★ 适配器没给品牌标时回落到 dsh 的通用插件标', () => {
    expect((packageIcon('plugin') as { type?: unknown }).type).toBe(IconCordisPluginOutlineRegular);
  });

  it('★ npm 包那枚用的是 npm 自己的字标（不是模块的四宫格、也不是插件图）', () => {
    expect((packageIcon('lib') as { type?: unknown }).type).toBe(IconNpm);
  });

  it('★ 那枚字标保留 npm 的品牌红（要改成跟行上一样单色：把 fill 换成 currentColor）', () => {
    const shell = IconNpm({ size: 16 }) as {
      props: { children: { props: { fill?: string } } };
    };

    expect(shell.props.children.props.fill).toBe('#CB3837');
  });

  it('★ 两条行渲染都按类型取图标（哪天又写死一枚，这里就红）', () => {
    expect(readFileSync(new URL('../market-sections/market-section.tsx', import.meta.url), 'utf8')).toContain(
      'packageIcon(marketRowKind(row))',
    );
    expect(readFileSync(new URL('../board/dependency-line.tsx', import.meta.url), 'utf8')).toContain(
      'packageIcon(kind)',
    );
  });
});
