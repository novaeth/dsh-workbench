import { describe, expect, it } from 'vitest';
import { quoteShellArgFor } from '../../host/platform/ops/shell-text.js';
import { quotedShellWordOf, shellWordOf } from '../shell-word.js';

const QUOTED_WORDS = ['a b', "it's", 'a$b', 'a`b', 'a\\b', 'a\nb', 'a"b'] as const;

describe('shell word owner', () => {
  it('安全字符集内原样，其余按 POSIX 单引号转义', () => {
    expect(shellWordOf('/Users/ksen/.dsh')).toBe('/Users/ksen/.dsh');
    expect(shellWordOf('opencli-workflow@1.2.3')).toBe('opencli-workflow@1.2.3');
    expect(shellWordOf('a b')).toBe("'a b'");
    expect(shellWordOf("it's")).toBe("'it'\\''s'");
    expect(shellWordOf('a$b`c\\d\ne')).toBe("'a$b`c\\d\ne'");
  });

  it('pwsh 用双单引号转义', () => {
    expect(shellWordOf("it's", 'pwsh')).toBe("'it''s'");
    expect(quotedShellWordOf("it's", 'pwsh')).toBe("'it''s'");
  });

  it('宿主入口与 owner 共用安全集与按 shell 种类的转义', () => {
    for (const word of QUOTED_WORDS) {
      expect(shellWordOf(word)).toBe(quotedShellWordOf(word, 'posix'));
      expect(shellWordOf(word)).toBe(quoteShellArgFor(word, 'darwin'));
      expect(quotedShellWordOf(word, 'pwsh')).toBe(quoteShellArgFor(word, 'win32'));
    }
    expect(shellWordOf('safe', 'pwsh')).toBe('safe');
    expect(quotedShellWordOf('safe', 'posix')).toBe("'safe'");
  });
});
