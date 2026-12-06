import { test, expect } from '../fixtures/index.js';
import { readCatalog } from '../lib/scenes.js';
import { SCENE_EXPECTATIONS } from '../expectations/scenes.js';

const scenes = readCatalog();

test('每个可测场景都有独立验收', () => {
  const missing = scenes
    .filter((scene) => scene.id !== 'real' && SCENE_EXPECTATIONS[scene.id]?.run === undefined)
    .map((scene) => scene.id);
  expect(missing, '这些场景缺 verify.run').toEqual([]);
});

test('每个验收只对应存在的场景', () => {
  const ids = new Set(scenes.map((scene) => scene.id));
  const extra = Object.keys(SCENE_EXPECTATIONS).filter((id) => !ids.has(id));
  expect(extra, '这些验收没有对应场景').toEqual([]);
});
