import { describe, expect, it } from 'vitest';
import { LOG_PREFIX, hostLogOf, logLineOf } from '../log-line.js';

describe('log-line', () => {
  it('logLineOf 只加一次前缀', () => {
    expect(LOG_PREFIX).toBe('[dsh-workbench]');
    expect(logLineOf('适配器集合没生效')).toBe('[dsh-workbench] 适配器集合没生效');
  });

  it('hostLogOf 接受带 logger 的上下文，并只打一次前缀', () => {
    const lines: string[] = [];
    const ctx = {
      logger: {
        info: (message: string) => lines.push(`info:${message}`),
        warn: (message: string) => lines.push(`warn:${message}`),
        error: (message: string) => lines.push(`error:${message}`),
      },
    };
    const log = hostLogOf(ctx);
    log.info('活着');
    log.warn('注意');
    log.error('坏了');
    expect(lines).toEqual([
      'info:[dsh-workbench] 活着',
      'warn:[dsh-workbench] 注意',
      'error:[dsh-workbench] 坏了',
    ]);
  });

  it('hostLogOf 接受裸 logger，缺 logger 时静默', () => {
    const lines: string[] = [];
    hostLogOf({ warn: (message: string) => lines.push(message) }).warn('只剩一条');
    hostLogOf({ logger: undefined }).warn('没人听');
    hostLogOf(undefined).info('也没人听');
    expect(lines).toEqual(['[dsh-workbench] 只剩一条']);
  });
});
