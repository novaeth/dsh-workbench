export function originProblemOf(value: unknown): string | undefined {
  const text = typeof value === 'string' ? value.trim() : '';
  if (text === '') return 'origin 不能为空';
  if (!URL.canParse(text)) return `origin 不是合法 URL：${text}`;
  const url = new URL(text);
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return 'origin 只能是 http / https';
  if (url.username !== '' || url.password !== '') return 'origin 不要带用户名 / 密码';
  if (url.pathname !== '/' || url.search !== '' || url.hash !== '') {
    return 'origin 只能是站点根（不带 path / query / hash）';
  }
  return undefined;
}

export function canonicalOriginOf(value: string): string | undefined {
  const text = typeof value === 'string' ? value.trim() : '';
  if (originProblemOf(text) !== undefined) return undefined;
  return new URL(text).origin;
}

export function originOfUrl(value: string): string | undefined {
  const text = typeof value === 'string' ? value.trim() : '';
  if (!URL.canParse(text)) return undefined;
  const url = new URL(text);
  return url.protocol === 'http:' || url.protocol === 'https:' ? url.origin : undefined;
}
