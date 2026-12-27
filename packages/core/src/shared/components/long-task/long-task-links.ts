const URL_PATTERN = /^https?:\/\//i;
const EXTERNAL_URL_PATTERN = /^https?:\/\//i;
const HOST_PATTERN = /^https?:\/\/([^/?#]+)/i;

export function longTaskUrlOf(href: string): string | null {
  if (URL_PATTERN.test(href)) return href;
  if (href.startsWith('/') && !href.startsWith('//')) return href;
  return null;
}

export function longTaskHostOf(href: string): string {
  return HOST_PATTERN.exec(href)?.[1] ?? href;
}

export function longTaskExternalUrlOf(href: string): string | null {
  return EXTERNAL_URL_PATTERN.test(href) ? href : null;
}
