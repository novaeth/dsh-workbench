import { createElement as h } from 'react';
import { IconModules } from '@/shared/components/IconModules';
import {
  IconCordisPluginOutlineRegular,
  IconDownloadOutlineRegular,
  IconLinkOutlineRegular,
} from '@deepseek-ai/dsh-client-ui-primitives';

export type MarketSectionKind = 'in-progress' | 'installed' | 'pending' | 'plugins' | 'shared';

const SIZE = 14;

const SECTION_ICONS = {
  'in-progress': IconDownloadOutlineRegular,
  installed: IconModules,
  pending: IconDownloadOutlineRegular,
  plugins: IconCordisPluginOutlineRegular,
  shared: IconLinkOutlineRegular,
} as const;

export function marketSectionIcon(kind: MarketSectionKind) {
  return h(SECTION_ICONS[kind], { size: SIZE });
}

export type MarketSectionIcon = ReturnType<typeof marketSectionIcon>;
