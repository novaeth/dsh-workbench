import { LONG_TASK_LINK_MAX, type ShellLongTaskRow } from '@dsh-workbench/shared';

const URL_PATTERN = /^https?:\/\//i;

export interface LongTaskViewLink {
  readonly href: string;
  readonly text: string;
}

const HOST_PATTERN = /^https?:\/\/([^/?#]+)/i;

export function longTaskUrlOf(href: string): string | null {
  return URL_PATTERN.test(href) ? href : null;
}

export function longTaskHostOf(href: string): string {
  return HOST_PATTERN.exec(href)?.[1] ?? href;
}

export function longTaskLinksOf(
  row: ShellLongTaskRow,
  extra: readonly LongTaskViewLink[] = [],
): readonly LongTaskViewLink[] | undefined {
  const seen = new Set<string>();
  const links: LongTaskViewLink[] = [];
  for (const link of [...(row.links ?? []), ...extra]) {
    if (longTaskUrlOf(link.href) === null || seen.has(link.href)) continue;
    seen.add(link.href);
    links.push({ href: link.href, text: link.text });
  }
  return links.length === 0 ? undefined : links.slice(0, LONG_TASK_LINK_MAX);
}
