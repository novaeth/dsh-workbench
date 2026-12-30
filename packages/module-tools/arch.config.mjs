import { coverageMetrics, stackArch } from '../../scripts/arch/stack.mjs';
import { singleSourceRules } from './arch/rules/single-source.mjs';

export default stackArch({
  entry: [],
  extraRules: singleSourceRules,
  presets: [
    coverageMetrics([
      [['src/build.mjs', 'src/build/css-injection.mjs'], '构建 CLI 与 CSS 注入：selfcheck 的子进程会实际构建样本模块。'],
      [
        ['src/checks/*.mjs', 'src/check.mjs', 'src/copy-terms.mjs', 'src/support/write-tool-probe.mjs', 'src/tooltip-length.mjs'],
        '判据族：只在 selfcheck 子进程里端到端跑（vitest 进程内看不到）；按规则族拆出的 runner 已有单测。',
      ],
      [['src/contract/design.mjs', 'src/contract/migrate.mjs'], 'design / migrate CLI 壳：可单测的规则已拆到 design-docs 与 design-sync（都有单测），migrate 由 selfcheck 走。'],
      ['src/init.mjs', '脚手架 CLI：selfcheck 子进程建样本模块时执行。'],
      ['src/market/market-init.mjs', '市场仓库初始化 CLI：selfcheck 子进程里跑。'],
      [['src/release/publish.mjs', 'src/release/release-publish.mjs'], '发布 CLI 与 npm pack / publish 流程（要真实 registry）：单测不跑。'],
    ]),
  ],
  roles: [
    { id: 'lib:index', pattern: 'src/index.mjs', layer: 40, exclusive: true },
    { id: 'lib:registry', pattern: 'src/check.mjs', layer: 30, exclusive: true },
    { id: 'lib:checks', pattern: 'src/checks/*.mjs', layer: 20, exclusive: true },
    { id: 'lib:release', pattern: 'src/release/*.mjs', layer: 10 },
    { id: 'lib:market', pattern: 'src/market/*.mjs', layer: 10 },
    { id: 'lib:contract', pattern: 'src/contract/*.mjs', layer: 10 },
    { id: 'lib:build', pattern: 'src/build/*.mjs', layer: 10 },
    { id: 'lib:support', pattern: 'src/support/*.mjs', layer: 10 },
    { id: 'lib:root', pattern: 'src/*.mjs', layer: 10 },
    { id: 'lib:bin', pattern: 'bin/*.mjs', layer: 50 },
  ],
  exceptions: [
    {
      rule: 'H08',
      glob: 'src/support/client-face.mjs',
      reason: '这条判据的夹具就是一个本地工作台地址，用来验证卡片取数；它不是可发布的默认值。',
    },
    {
      rule: 'S27',
      glob: 'src/checks/*.mjs',
      reason:
        'checks 按一份判据一个文件平铺，runner 与判据命名成对（contracts / style / cards）并排住：' +
        '拆子目录会把判据入口与它按规则族拆出的 runner 分到两处，导入路径也跟着碎；等同类 runner 再多一组再按域分组。',
    },
  ],
  overrides: {
    include: ['src/**', 'bin/**'],
    thresholds: {
      fileLines: 1300,
      viewLines: 1300,
      functionLines: 160,
      exportsPerFile: 60,
      componentsPerFile: 10,
    },
  },
});
