import { describe, expect, it, vi } from 'vitest';
import type { DshHostContext } from '@dsh-workbench/shared/host-internal/dsh';
import { LOG_PREFIX, hostLogOf, logLineOf, warn } from '../host/host-log';

describe('host-log', () => {
  it('logLineOf 加上统一前缀', () => {
    expect(LOG_PREFIX).toBe('[dsh-workbench]');
    expect(logLineOf('启动完成')).toBe('[dsh-workbench] 启动完成');
  });

  it('hostLogOf 从 logger 字段或裸 sink 取三档日志，并保留 this', () => {
    const lines: string[] = [];
    const sink = {
      tag: 'sink',
      info(this: { tag: string }, message: string) {
        lines.push(`${this.tag}:${message}`);
      },
      warn(this: { tag: string }, message: string) {
        lines.push(`${this.tag}:${message}`);
      },
      error(this: { tag: string }, message: string) {
        lines.push(`${this.tag}:${message}`);
      },
    };
    const fromLogger = hostLogOf({ logger: sink });
    fromLogger.info('一');
    fromLogger.warn('二');
    fromLogger.error('三');
    expect(lines).toEqual(['sink:[dsh-workbench] 一', 'sink:[dsh-workbench] 二', 'sink:[dsh-workbench] 三']);
    lines.length = 0;
    const bareSink = { tag: 'bare', warn: sink.warn };
    const bare = hostLogOf(bareSink);
    bare.warn('四');
    bare.info('不记');
    expect(lines).toEqual(['bare:[dsh-workbench] 四']);
  });

  it('hostLogOf 没有 sink 或没有对应档位时静默', () => {
    expect(() => {
      hostLogOf(undefined).info('无');
      hostLogOf(undefined).warn('无');
      hostLogOf({ logger: undefined }).error('无');
      hostLogOf({ logger: {} }).warn('无');
      hostLogOf({ info: undefined }).info('无');
    }).not.toThrow();
  });

  it('warn(ctx, message) 发给上下文的 logger 并带前缀', () => {
    const logger = { warn: vi.fn() };
    const ctx = { logger } as unknown as DshHostContext;
    warn(ctx, '来自 host 的提示');
    expect(logger.warn).toHaveBeenCalledWith('[dsh-workbench] 来自 host 的提示');
  });
});
