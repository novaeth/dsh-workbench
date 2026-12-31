import { describe, expect, it } from 'vitest';
import { domainOfUrl, hostOfUrl } from '../site-host.js';

describe('site-host：站点比较键只住一处', () => {
  it('★ domainOfUrl：小写、去 www、不带端口；空串或解析失败回空串', () => {
    expect(domainOfUrl('https://www.Inventory.example.com/a/b')).toBe('inventory.example.com');
    expect(domainOfUrl('https://www.example.com:8080/x')).toBe('example.com');
    expect(domainOfUrl('  https://Example.COM/  ')).toBe('example.com');
    expect(domainOfUrl('不是 url')).toBe('');
    expect(domainOfUrl('')).toBe('');
  });

  it('★★ hostOfUrl：带端口的 host、保留 www；空串或解析失败回空串', () => {
    expect(hostOfUrl('https://www.example.com:8080/x')).toBe('www.example.com:8080');
    expect(hostOfUrl('https://www.example.com/x')).toBe('www.example.com');
    expect(hostOfUrl('  https://Example.COM/  ')).toBe('example.com');
    expect(hostOfUrl('不是 url')).toBe('');
    expect(hostOfUrl('')).toBe('');
  });

  it('★★ 同一主机的 www 与不带 www 在 domainOfUrl 眼里同站，在 hostOfUrl 眼里不同站', () => {
    expect(domainOfUrl('https://www.foo.com/a')).toBe(domainOfUrl('https://foo.com/b'));
    expect(hostOfUrl('https://www.foo.com/a')).not.toBe(hostOfUrl('https://foo.com/b'));
  });
});
