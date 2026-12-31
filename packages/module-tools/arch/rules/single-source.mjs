import { dshSurfaceFromShared, homeRootOnlyInShared } from '../../../../scripts/arch/rules/single-source.mjs';
import { structureLineRule } from '../../../../scripts/arch/rules/kit.mjs';

const TEST = /\.test\.(?:ts|tsx|mjs)$|__tests__\//;

const homeRoot = homeRootOnlyInShared({
  id: 'S85',
  hint: '工具链不自己读 home 环境变量或拼 `.dsh`；根目录取 @dsh-workbench/shared/host-internal/data 的 dshHomeOf() / workbenchRootOf()，暂存覆盖只留 release-util 的 DSH_WB_RELEASE_HOME。',
  skip: (record) => TEST.test(record.rel),
  env: true,
});

const surface = dshSurfaceFromShared({
  id: 'S86',
  hint: '包名取 @dsh-workbench/shared/host-internal/runtime 的 DSH_UI_SPECIFIER，版本取 VERIFIED_DSH；不在工具链代码里写死原语包名或版本号。',
  skip: (record) => TEST.test(record.rel),
  hostImport: false,
  semver: 'prerelease',
  fallback: true,
});

const unitsServiceFromShared = structureLineRule({
  id: 'S87',
  title: '单元服务名只在契约里出现一次',
  hint: '服务名取 @dsh-workbench/shared/host-internal/base 的 UNITS_SERVICE；工具链源码里不写 `workbenchUnits` 字面量。',
  skip: (record) => TEST.test(record.rel),
  hit: (text) =>
    /['"`][^'"`]*workbenchUnits[^'"`]*['"`]/.test(text)
      ? ['写死了 workbenchUnits 字面量', '从 @dsh-workbench/shared/host-internal/base 取 UNITS_SERVICE']
      : undefined,
});

export const singleSourceRules = [homeRoot, surface, unitsServiceFromShared];
