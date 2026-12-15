import { describe, expect, it } from 'vitest';
import { missingDeclarations, SIDEBAR_OWNED_SLOTS } from '../contract-guard.js';

describe('声明面自检', () => {
  it('全在就什么都不报', () => {
    expect(missingDeclarations(() => ({}))).toEqual([]);
  });

  it('缺哪个报哪个', () => {
    const probe = (key: string) => (key === 'sidebar.session.action' ? undefined : {});
    expect(missingDeclarations(probe)).toEqual(['sidebar.session.action']);
  });

  it('拿不到探针就不假装通过（返回空，由调用方决定）', () => {
    expect(missingDeclarations(undefined, SIDEBAR_OWNED_SLOTS)).toEqual([]);
  });
});
