export function domainOfUrl(url: string): string {
  const trimmed = url.trim();
  if (trimmed === '' || !URL.canParse(trimmed)) return '';
  const host = new URL(trimmed).hostname.toLowerCase();
  return host.startsWith('www.') ? host.slice(4) : host;
}

export function hostOfUrl(url: string): string {
  const trimmed = url.trim();
  if (trimmed === '' || !URL.canParse(trimmed)) return '';
  return new URL(trimmed).host;
}
