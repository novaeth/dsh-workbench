import { readFileSync } from 'node:fs';
import { scenesFile } from './runtime.js';
import type { SceneInfo } from './types.js';

export function readCatalog(): SceneInfo[] {
  const parsed = JSON.parse(readFileSync(scenesFile, 'utf8')) as SceneInfo[];
  if (!Array.isArray(parsed)) throw new Error('E2E 场景清单不是数组');
  return parsed.filter((scene) => scene.id !== 'real');
}
