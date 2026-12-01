const URL_PATTERN = /^https?:\/\//i;
const HOST_PATTERN = /^https?:\/\/([^/?#]+)/i;

export function longTaskUrlOf(href: string): string | null {
  return URL_PATTERN.test(href) ? href : null;
}

export function longTaskHostOf(href: string): string {
  return HOST_PATTERN.exec(href)?.[1] ?? href;
}
