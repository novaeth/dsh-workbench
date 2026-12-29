import { describe, expect, it } from 'vitest';
import { progressCategoryOf } from '../progress-category';

describe('进度类别', () => {
  it('stage / action 映射只判一份', () => {
    expect(progressCategoryOf({ action: 'install-deps' }, 'prepare')).toBe('install');
    expect(progressCategoryOf({ action: 'sync-deps' }, 'prepare')).toBe('install');
    expect(progressCategoryOf({ action: 'install-plugin' }, 'prepare')).toBe('finish');
    expect(progressCategoryOf({ action: 'remove-plugin' }, 'prepare')).toBe('finish');
    expect(progressCategoryOf({ stage: 'link' }, 'prepare')).toBe('wire');
    expect(progressCategoryOf({ action: 'copy' }, 'prepare')).toBe('wire');
    expect(progressCategoryOf({ stage: 'landing' }, 'prepare')).toBe('finish');
    expect(progressCategoryOf({ stage: 'settle' }, 'prepare')).toBe('finish');
    expect(progressCategoryOf({ stage: 'remove' }, 'prepare')).toBe('finish');
  });

  it('显式 category 优先于 stage / action', () => {
    expect(progressCategoryOf({ category: 'wire', stage: 'execute' }, 'prepare')).toBe('wire');
  });

  it('缺失时的默认值由调用方选：宿主落 prepare，浏览器旧日志保留 undefined', () => {
    expect(progressCategoryOf({ stage: 'execute' }, 'prepare')).toBe('prepare');
    expect(progressCategoryOf({ stage: 'execute' })).toBeUndefined();
  });
});
