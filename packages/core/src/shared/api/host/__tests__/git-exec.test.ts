import { describe, expect, it } from 'vitest';
import { withoutAskpassNoise } from '../git/git-exec';

describe('自己发的 git 命令：不许问人', () => {
  it('askpass 那句抱怨不进给人看的细节', () => {
    expect(
      withoutAskpassNoise("error: unable to read askpass response from '/usr/bin/false'\nfatal: could not read Username\n"),
    ).toBe('fatal: could not read Username');
  });
});
