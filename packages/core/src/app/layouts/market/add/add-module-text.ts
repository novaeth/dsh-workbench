import { marketSpecPackage } from '@dsh-workbench/shared';

export interface GuideItem {
  readonly titleKey: string;
  readonly exampleKey: string;
  readonly hintKey: string;
}

export const GUIDE_ITEMS: readonly GuideItem[] = [
  {
    titleKey: 'panels.market.add.guideIdTitle',
    exampleKey: 'panels.market.add.guideIdExample',
    hintKey: 'panels.market.add.guideIdHint',
  },
  {
    titleKey: 'panels.market.add.guideGitTitle',
    exampleKey: 'panels.market.add.guideGitExample',
    hintKey: 'panels.market.add.guideGitHint',
  },
  {
    titleKey: 'panels.market.add.guidePathTitle',
    exampleKey: 'panels.market.add.guidePathExample',
    hintKey: 'panels.market.add.guidePathHint',
  },
];

export function specNameOf(spec: string): string | undefined {
  const inPath = marketSpecPackage(spec);
  if (inPath !== undefined) return inPath;
  const text = spec.trim();
  if (text === '') return undefined;
  if (text.startsWith('/') || text.startsWith('~') || /^[A-Za-z]:[\\/]/u.test(text)) {
    const base = text.split(/[\\/]+/u).filter((part) => part !== '').at(-1);
    return base === undefined || base === '' ? undefined : base;
  }
  if (/^@[^/\s]+\/[^/@\s]+$/u.test(text)) return text;
  if (!text.includes('/') && !text.includes(':')) return text;
  const url = text.replace(/^git\+/u, '').replace(/[?#].*$/u, '');
  const base = url.split('/').filter((part) => part !== '').at(-1);
  if (base === undefined || base === '') return undefined;
  const trimmed = base.replace(/\.(?:tgz|tar\.gz|git)$/u, '');
  return trimmed === '' || trimmed.includes('@') ? undefined : trimmed;
}
