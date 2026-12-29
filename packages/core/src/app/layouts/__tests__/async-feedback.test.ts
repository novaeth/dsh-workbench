import { describe, expect, it } from 'vitest';
import { dictionaries } from '@dsh-workbench/shared';

describe('每一次异步操作都要自己显形（ADR-0039）', () => {
  it('★ 新补的两句反馈文案两语言都在，且不说内部词', () => {
    for (const language of ['zh', 'en'] as const) {
      for (const key of ['project.add.busy', 'project.add.failed'] as const) {
        const sentence = dictionaries[language][key] ?? '';
        expect(sentence.length, `${language}:${key}`).toBeGreaterThan(0);
        for (const word of ['外壳', '协议', '清单', 'apiVersion']) {
          expect(sentence, `${language}:${key}:${word}`).not.toContain(word);
        }
      }
    }
  });
});
