import { describe, expect, it } from 'vitest';
import {
  API_VERSION,
  CREDENTIAL_HEADERS,
  DEFAULT_MAX_BYTES,
  DEFAULT_TIMEOUT_MS,
  MAX_MAX_BYTES,
  SHARED_ARGS,
} from '../core.js';
import {
  CHANNEL_API_VERSION,
  CHANNEL_ARGV,
  CHANNEL_CREDENTIAL_HEADERS,
  CHANNEL_DEFAULT_MAX_BYTES,
  CHANNEL_DEFAULT_TIMEOUT_MS,
  CHANNEL_MAX_MAX_BYTES,
  CHANNEL_MAX_TIMEOUT_MS,
  CHANNEL_MIN_TIMEOUT_MS,
} from '@dsh-workbench/shared/host-internal/data';

describe('通道协议对表', () => {
  it('API 版本、凭据头与大小边界与 shared 契约逐项一致', () => {
    expect(API_VERSION).toBe(CHANNEL_API_VERSION);
    expect(CREDENTIAL_HEADERS).toEqual(Array.from(CHANNEL_CREDENTIAL_HEADERS));
    expect(DEFAULT_TIMEOUT_MS).toBe(CHANNEL_DEFAULT_TIMEOUT_MS);
    expect(DEFAULT_MAX_BYTES).toBe(CHANNEL_DEFAULT_MAX_BYTES);
    expect(MAX_MAX_BYTES).toBe(CHANNEL_MAX_MAX_BYTES);
    expect(CHANNEL_DEFAULT_TIMEOUT_MS).toBeGreaterThanOrEqual(CHANNEL_MIN_TIMEOUT_MS);
    expect(CHANNEL_DEFAULT_TIMEOUT_MS).toBeLessThanOrEqual(CHANNEL_MAX_TIMEOUT_MS);
  });

  it('插件声明的参数旗标与契约 argv 名一致', () => {
    expect(SHARED_ARGS.map((arg) => `--${arg.name}`).sort()).toEqual(Object.values(CHANNEL_ARGV).sort());
  });

  it('--timeout 的默认值就是 shared 契约的默认超时', () => {
    const timeoutArg = SHARED_ARGS.find((arg) => arg.name === 'timeout');
    expect(timeoutArg?.default).toBe(CHANNEL_DEFAULT_TIMEOUT_MS);
  });
});
