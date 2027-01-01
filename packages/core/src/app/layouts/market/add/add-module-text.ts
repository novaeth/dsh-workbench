import { installSpecPackageOf } from '@dsh-workbench/shared';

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
  return installSpecPackageOf(spec);
}
