import type { Translate, UnreadableModule } from '@dsh-workbench/shared';

export type UnreadableModuleRow = UnreadableModule;

export function unreadableBadgeText(t: Translate, count: number): string {
  return t(count === 1 ? 'market.unreadable.badge.one' : 'market.unreadable.badge.other', { count: String(count) });
}

export function unreadableTitle(t: Translate): string {
  return t('market.unreadable.title');
}

export function unreadableLead(t: Translate): string {
  return t('market.unreadable.lead');
}


