import type { SceneExpectation } from '../lib/types.js';

export const SCENE_EXPECTATIONS: Readonly<Record<string, SceneExpectation>> = {
  'market-read-http': { allowConsole: [/503/u] },
  'panel-card-crash': { allowConsole: [/夹具：这张卡片故意渲染失败/u, /fixture-crash/u] },
};
