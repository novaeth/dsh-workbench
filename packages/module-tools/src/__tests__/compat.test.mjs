import { describe, expect, it } from 'vitest';

import { writeToolLegacyNotes } from '../support/compat.mjs';

describe('写工具旧写法', () => {
  it('一律不再通过，并说清运行时还能装、改法是什么', () => {
    const notes = writeToolLegacyNotes('@demo/one', 'demo_write');
    expect(notes.warning).toBeUndefined();
    expect(notes.problem).toContain('demo_write');
    expect(notes.problem).toContain('1.7.0');
    expect(notes.problem).toContain('仍能安装');
    expect(notes.problem).toContain('writeTool({ approval, parse, run })');
  });
});
