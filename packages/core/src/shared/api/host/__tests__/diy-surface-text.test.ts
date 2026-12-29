import { describe, expect, it } from 'vitest';
import { matchesBucket, namesIn, truncated } from '../diy-recon/diy-surface-text';

describe('diy-surface-text', () => {
  it('namesIn 按逗号与空白切分并去重', () => {
    expect(namesIn('Button, Card，Panel  Button')).toEqual(['Button', 'Card', 'Panel']);
  });

  it('truncated 超出每桶摘要上限才截尾部', () => {
    const names = Array.from({ length: 14 }, (_, at) => `n${String(at)}`);
    expect(truncated(names, false)).toBe(`${names.slice(0, 12).join(', ')} …+2`);
    expect(truncated(names, true)).toBe(names.join(', '));
  });

  it('matchesBucket 匹配整段路径或末段名字', () => {
    expect(matchesBucket('components', 'components')).toBe(true);
    expect(matchesBucket('components/Button', 'button')).toBe(true);
    expect(matchesBucket('components/Button', 'card')).toBe(false);
    expect(matchesBucket('components/Button', '')).toBe(false);
  });
});
