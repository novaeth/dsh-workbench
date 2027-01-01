import { describe, expect, it } from 'vitest';
import { GIT_TIMEOUT_MS } from '@dsh-workbench/shared/host-internal/runtime';
import {
  OPENCLI_CATALOG_ENV,
  OPENCLI_MAX_CONCURRENT,
  OPENCLI_NPM_PACKAGE,
  OPENCLI_PIN,
  OPENCLI_PIN_ENV,
  OPENCLI_REGISTRY_ENV,
  OPENCLI_SUPPORTED_RANGE,
  OPENCLI_TIMEOUT_MS,
} from '../opencli-identity.js';

describe('运行时身份常量', () => {
  it('钉住的版本、支持范围与包名都是非空的', () => {
    expect(OPENCLI_PIN).toBe('2.2.0');
    expect(OPENCLI_SUPPORTED_RANGE).toContain(OPENCLI_PIN);
    expect(OPENCLI_NPM_PACKAGE).toContain('/');
  });

  it('环境变量名互不相同且非空', () => {
    const names = [OPENCLI_PIN_ENV, OPENCLI_CATALOG_ENV, OPENCLI_REGISTRY_ENV];
    expect(names.every((one) => one.trim() !== '')).toBe(true);
    expect(new Set(names).size).toBe(names.length);
  });

  it('默认超时长于本地命令超时，并发上限是正整数', () => {
    expect(OPENCLI_TIMEOUT_MS).toBeGreaterThan(GIT_TIMEOUT_MS);
    expect(Number.isInteger(OPENCLI_MAX_CONCURRENT)).toBe(true);
    expect(OPENCLI_MAX_CONCURRENT).toBeGreaterThan(0);
  });
});
