import { dshSurfaceFromShared, homeRootOnlyInShared } from '../../../../scripts/arch/rules/single-source.mjs';
import { structureLineRule } from '../../../../scripts/arch/rules/kit.mjs';

const TEST = /\.test\.(ts|tsx)$|__tests__\//;

const REAL_HOME_OK = new Set([
  'src/shared/api/host/workbench/workbench-seam.ts',
  'src/kernel/host/mount-units.ts',
]);

const TOOL_LITERAL = /['"`]workbench_[a-z0-9]+(?:_[a-z0-9]+)+['"`]/;

const PLUGIN_LITERAL = /['"`]@dsh-workbench\/core['"`]/;

const homeRoot = homeRootOnlyInShared({
  id: 'S75',
  hint: '家目录回退（homedir / `.dsh`）只在 @dsh-workbench/shared 的 data-root；工作台里用 dshHome() 或 workbenchRoot()，不要自己拼路径。',
  skip: (record) => TEST.test(record.rel) || REAL_HOME_OK.has(record.rel),
});

const surface = dshSurfaceFromShared({
  id: 'S77',
  hint: '宿主侧不 import @deepseek-ai/*；非 import 处不写原语包名与版本号字面量；包名取 DSH_UI_SPECIFIER，版本取 VERIFIED_DSH（都在 @dsh-workbench/shared）。',
  skip: (record) => TEST.test(record.rel),
  hostImport: true,
  semver: 'any',
});

const toolNamesOnlyInManifest = structureLineRule({
  id: 'S78',
  title: '工作台工具名只在 unit.ts 清单里',
  hint: '工具名由 src/modules/panels/unit.ts 定义，跨层共用走 @dsh-workbench/shared 的 contract/protocol/tool-names；别处要引用就 import 常量，不写字面量。',
  skip: (record) => record.rel === 'src/modules/panels/unit.ts' || TEST.test(record.rel),
  hit: (text) =>
    TOOL_LITERAL.test(text)
      ? ['写死了工作台工具名字面量', '从 @dsh-workbench/shared 的 contract/protocol/tool-names 取常量']
      : undefined,
});

const pluginIdFromShared = structureLineRule({
  id: 'S79',
  title: '工作台插件包名用 PLUGIN_ID',
  hint: '包名只由 @dsh-workbench/shared/host-internal/plugin 的 PLUGIN_ID 提供；别在判断、键名或文案里写 `@dsh-workbench/core` 字面量。',
  skip: (record) => TEST.test(record.rel),
  hit: (text) =>
    PLUGIN_LITERAL.test(text)
      ? ['写死了工作台插件包名字面量', 'import { PLUGIN_ID } from @dsh-workbench/shared/host-internal/plugin']
      : undefined,
});

export const singleSourceRules = [homeRoot, surface, toolNamesOnlyInManifest, pluginIdFromShared];
