import type { SceneExpectation } from '../lib/types.js';
import { expectBodyText } from '../lib/verify.js';

export const LONG_TASK_EXPECTATIONS: Readonly<Record<string, SceneExpectation>> = {
  'long-task-ok': { run: (page) => expectBodyText(page, '发布 1.5.7', 10_000) },
};
