export type RegistryAddressResult =
  | { readonly ok: true; readonly address: string }
  | { readonly ok: false; readonly problem: string };

export function registryAddressOf(input: string): RegistryAddressResult {
  const raw = input.trim();
  if (raw === '') return { ok: false, problem: 'registry 地址不能为空' };
  let parsed: URL;
  try {
    parsed = new URL(raw);
  } catch {
    return { ok: false, problem: `${raw} 不是合法 URL` };
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return { ok: false, problem: 'registry 地址需要以 http:// 或 https:// 开头' };
  }
  if (parsed.username !== '' || parsed.password !== '') {
    return { ok: false, problem: 'registry 地址不要带用户名 / 密码' };
  }
  if (!parsed.pathname.endsWith('/')) parsed.pathname += '/';
  return { ok: true, address: parsed.href };
}

export function normalizeRegistry(url: string): string {
  const parsed = registryAddressOf(url);
  return parsed.ok ? parsed.address : url.trim();
}

export function sameRegistryAddress(
  left: string | null | undefined,
  right: string | null | undefined,
): boolean {
  if (left === null || left === undefined || right === null || right === undefined) return false;
  const a = registryAddressOf(left);
  const b = registryAddressOf(right);
  return a.ok && b.ok && a.address === b.address;
}

export function sameRegistry(a: string | null | undefined, b: string | null | undefined): boolean {
  return sameRegistryAddress(a, b);
}
