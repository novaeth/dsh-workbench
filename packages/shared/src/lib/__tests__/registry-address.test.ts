import { describe, expect, it } from 'vitest';
import { normalizeRegistry, registryAddressOf, sameRegistry, sameRegistryAddress } from '../registry-address.js';

describe('registryAddressOf', () => {
  it('按 URL 语义归一 host / 端口 / 尾斜杠', () => {
    expect(registryAddressOf('HTTPS://REGISTRY.Example.com:443/team')).toEqual({
      ok: true,
      address: 'https://registry.example.com/team/',
    });
    expect(registryAddressOf('http://registry.example.com:8080')).toEqual({
      ok: true,
      address: 'http://registry.example.com:8080/',
    });
    expect(registryAddressOf('  https://registry.example.com/team/  ')).toEqual({
      ok: true,
      address: 'https://registry.example.com/team/',
    });
  });

  it('非法 URL / 非 http(s) / 带凭据都不放行', () => {
    expect(registryAddressOf('').ok).toBe(false);
    expect(registryAddressOf('registry.example.com').ok).toBe(false);
    expect(registryAddressOf('ftp://registry.example.com/').ok).toBe(false);
    expect(registryAddressOf('https://user:pass@registry.example.com/').ok).toBe(false);
  });
});

describe('normalizeRegistry / sameRegistryAddress', () => {
  it('规范地址等价，非法地址不补齐也不判等', () => {
    expect(normalizeRegistry('https://r.example.com/x')).toBe('https://r.example.com/x/');
    expect(normalizeRegistry('https://R.EXAMPLE.com:443/x')).toBe('https://r.example.com/x/');
    expect(normalizeRegistry('not a url')).toBe('not a url');
    expect(sameRegistryAddress('https://r.example.com/x/', 'HTTPS://R.EXAMPLE.COM/x')).toBe(true);
    expect(sameRegistryAddress('https://a.example.com/', 'https://b.example.com/')).toBe(false);
    expect(sameRegistryAddress('not a url', 'not a url')).toBe(false);
    expect(sameRegistryAddress(null, 'https://b.example.com/')).toBe(false);
    expect(sameRegistry('https://r.example.com/x/', 'https://r.example.com/x')).toBe(true);
  });
});
