import { structureLineRule } from '../../../../scripts/arch/rules/kit.mjs';

const TEST = /\.test\.(ts|tsx)$|__tests__\//;

const REAL_HOME_OK = new Set([
  'src/shared/api/host/workbench/workbench-seam.ts',
  'src/kernel/host/mount-units.ts',
]);

const HOST_RUNTIME = /^(?:src\/kernel\/host\/|src\/shared\/api\/host\/|src\/app\/host\.ts$)/;

const TOOL_LITERAL = /['"`]workbench_[a-z0-9]+(?:_[a-z0-9]+)+['"`]/;

const PLUGIN_LITERAL = /['"`]@dsh-workbench\/core['"`]/;

const DSH_SPECIFIER_LITERAL = /['"`]@deepseek-ai\/dsh-client-ui-primitives['"`]/;

const SEMVER_LITERAL = /['"`]\d+\.\d+\.\d+(?:-[0-9A-Za-z.]+)?['"`]/;

const isImport = (text) => /^(?:import|export)\b/.test(text) || /\bfrom\s+['"]/.test(text);

const homeRootOnlyInShared = structureLineRule({
  id: 'S75',
  title: '工作台家目录只有一处解析',
  hint: '家目录回退（homedir / `.dsh`）只在 @dsh-workbench/shared 的 data-root；工作台里用 dshHome() 或 workbenchRoot()，不要自己拼路径。',
  skip: (record) => TEST.test(record.rel) || REAL_HOME_OK.has(record.rel),
  hit: (text) => {
    if (/\bhomedir\b/.test(text)) return ['自己解析系统主目录（homedir）', '改用 @dsh-workbench/shared/host-internal/data 的 dshHome() / workbenchRoot()'];
    if (/['"`]\.dsh['"`]/.test(text)) return ['自己拼 `.dsh` 路径', '根目录统一由 shared 的 data-root 解析'];
    return undefined;
  },
});

const dshSurfaceFromShared = structureLineRule({
  id: 'S77',
  title: 'dsh 原语包名与版本只有一处',
  hint: '宿主侧不 import @deepseek-ai/*；非 import 处不写原语包名与版本号字面量；包名取 DSH_UI_SPECIFIER，版本取 VERIFIED_DSH（都在 @dsh-workbench/shared）。',
  skip: (record) => TEST.test(record.rel),
  hit: (text, record) => {
    if (HOST_RUNTIME.test(record.rel) && /\bfrom\s+['"]@deepseek-ai\//.test(text)) {
      return ['宿主侧 import 了 dsh 的包', '宿主半侧不 require dsh：类型走 shared 的别名层，运行值用 shared 导出'];
    }
    if (!isImport(text) && DSH_SPECIFIER_LITERAL.test(text)) {
      return ['把 dsh 原语包名写成了字面量', '用 DSH_UI_SPECIFIER（@dsh-workbench/shared/host-internal/runtime）'];
    }
    if (SEMVER_LITERAL.test(text)) {
      return ['代码里写死了版本号字面量', 'dsh 版本取 VERIFIED_DSH，协议版本取 WORKBENCH_API_VERSION，别留字面量'];
    }
    return undefined;
  },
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
  hint: '包名只由 @dsh-workbench/shared/host-internal/base 的 PLUGIN_ID 提供；别在判断、键名或文案里写 `@dsh-workbench/core` 字面量。',
  skip: (record) => TEST.test(record.rel),
  hit: (text) =>
    PLUGIN_LITERAL.test(text)
      ? ['写死了工作台插件包名字面量', 'import { PLUGIN_ID } from @dsh-workbench/shared/host-internal/base']
      : undefined,
});

export const singleSourceRules = [homeRootOnlyInShared, dshSurfaceFromShared, toolNamesOnlyInManifest, pluginIdFromShared];