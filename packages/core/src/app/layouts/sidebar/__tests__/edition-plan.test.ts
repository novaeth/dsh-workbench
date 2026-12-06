import { describe, expect, it } from 'vitest';
import { planSidebarEdition } from '../edition-plan';

describe('左栏该怎么落：只看用户选的，和官方现在在不在场', () => {
  it('★ 选了自定义、官方已让位：注册我们自己的', () => {
    expect(planSidebarEdition({ preferred: 'custom', officialPresent: false })).toBe('register-own');
  });

  it('★ 选了自定义、官方还在场：等它让位，不硬抢座位', () => {
    expect(planSidebarEdition({ preferred: 'custom', officialPresent: true })).toBe('wait-custom');
  });

  it('★ 选了官方、官方在场：保持', () => {
    expect(planSidebarEdition({ preferred: 'official', officialPresent: true })).toBe('keep-official');
  });

  it('★ 选了官方、官方还没回来：等它回来，同样的不许先抢座位', () => {
    expect(planSidebarEdition({ preferred: 'official', officialPresent: false })).toBe('wait-official');
  });
});
