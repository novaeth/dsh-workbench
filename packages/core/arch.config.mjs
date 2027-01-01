import { unitRules } from './arch/rules/units.mjs';
import { kernelRules } from './arch/rules/kernel.mjs';
import { singleSourceRules } from './arch/rules/single-source.mjs';
import { stackDeps } from '../../scripts/arch/stack.mjs';
import { testsLiveInFolders } from '../../scripts/arch/rules/tests-in-folders.mjs';
import {
  callSites,
  cssModulesKit,
  designSystem,
  hygiene,
  i18n,
  library,
  metrics,
  noneI18nKit,
  noneKit,
  styles,
  uiKit,
} from '@arch-guard/core/presets';

export default {

  sourceForm: 'react',
  presets: [
    library({
      src: 'src',
      entry: ['app/host.ts', 'app/client.tsx'],

      modules: {
        'kernel/host': 2,
        'kernel/client': 2,
        'kernel/contract': 2,

        'shared/styles': 0,
        'shared/api': 4,

        'shared/hooks': 4,
        'shared/components': 4,
        'modules/sessions': 5,
        'modules/panels': 5,

        'app/layouts': 6,

        'app/units': 7,
        'app/host': 7,

      },
    }),

    designSystem({
      styleDir: 'src/shared/styles',
      tokenDir: 'src/shared/styles/tokens',
      paletteFile: 'src/shared/styles/tokens/palette.css',
      staticPrefix: '--wb-static-',
      vendorDir: '',
      themeFile: '',

      externalTokens: [
        { prefix: '--dsw-', provider: '@deepseek-ai/dsh-client-ui-theme' },
        { prefix: '--ds-', provider: '@deepseek-ai/dsh-client-ui-theme' },
        { prefix: '--dsh-', provider: '@deepseek-ai/dsh-client-ui-theme' },
      ],
      externalConsumers: ['../shared/src/**'],

      valueWhitelists: [
        { rule: 'D12', allow: ['0'] },
        { rule: 'D13', allow: ['0'] },
        { rule: 'D14', allow: ['0'] },
      ],
    }),

    stackDeps(),

    callSites([

      {
        name: '事实读路径（apiGet）',
        apis: ['apiGet'],
        in: [
          'src/shared/hooks/data/fact-transports.ts',
          'src/shared/hooks/data/use-api-resource.ts',
          'src/shared/hooks/data/api-resource-runtime.ts',
          'src/shared/api/workspace-snapshot.ts',

          'src/shared/hooks/runtime/use-capabilities.ts',

          'src/shared/hooks/runtime/sidebar-edition.ts',
          'src/shared/hooks/runtime/recent-seats.ts',
          'src/app/layouts/market/shared/use-panels.ts',

          'src/app/units/manifests.ts',

          'src/shared/hooks/data/bundle-queries.ts',
          'src/shared/hooks/data/config-sync-queries.ts',
          'src/shared/hooks/data/market-queries.ts',
          'src/shared/hooks/data/runtime-queries.ts',
        ],
      },

      {
        name: '写通道（apiPost）',
        apis: ['apiPost'],
        in: ['src/shared/hooks/runtime/use-host-write.ts', 'src/shared/hooks/runtime/panel-state-report.ts'],
      },

      {
        name: '变更流（EventSource）',
        apis: ['EventSource'],
        in: ['src/shared/hooks/data/fact-transports.ts'],
      },
    ]),

    hygiene(),

    metrics({
      tests: {
        requireTestsFor: [

          'src/kernel/**',
          'src/shared/api/host/**',
          'src/modules/*/model/**',
        ],
        testGlobs: ['src/**/*.test.ts', 'src/**/*.test.tsx', 'src/**/__tests__/**'],

        checkChain: { script: 'check', require: [] },
      },
      coverage: {
        report: 'coverage/coverage-summary.json',

        mustCover: [
          'src/kernel/**',
          'src/shared/api/**',
          'src/modules/*/model/**',
        ],

        ratchet: true,
        baselineFile: 'arch.coverage.json',

        zeroAllow: [],
      },
    }),


    i18n(noneI18nKit()),
    uiKit(noneKit()),

    styles(cssModulesKit()),
  ],
  overrides: {

    include: ['src/**', 'vitest.setup.ts'],

    disable: ['H14'],

    addRoles: [{ id: 'core:test-setup', pattern: 'vitest.setup.ts', layer: 99, exclusive: true }],

    customRules: [...unitRules, ...kernelRules, ...singleSourceRules, testsLiveInFolders],

    structure: {
      runtimes: [
        { name: 'host', entries: ['src/app/host.ts'] },
        { name: 'client', entries: ['src/app/client.tsx'] },
      ],
      faces: [
        { pattern: 'src/modules/panels/index.ts', runtime: 'host', value: '*Host' },
      ],
    },
    ignore: [

      'dist/**',
      'node_modules/**',
      '.verify/**',
      'scripts/**',
      'bin/**',
      'arch.config.mjs',
    ],
    exceptions: [
      {
        rule: 'S27',
        glob: 'src/shared/hooks/data/**',
        reason:
          '共享数据读取层是一组按角色平铺的小模块（事实通道、读取守卫、重试排程、资源 store、查询口与配套 hook）；' +
          '它们共用同一份 ResourceState / FactBackedStore 契约，拆子目录会把读、缓存与订阅的同一份 seam 切到两处，等出现独立子域再分。',
      },
      {
        rule: 'D18',
        glob: 'src/app/layouts/rightbar/shell/ModulesPage.module.css',
        reason:
          '拖拽幽灵的阴影就是 tokens/palette.css 里那条 --wb-static-shadow-ghost 的**唯一**用途 ——' +
          '那份 palette 当初就是为了这个值（以及 darwin 标题栏叠加、mask 端点）才存在的：' +
          'dsh 没有对应令牌，所以它不是"绕过语义令牌"，而是这个值本来就不语义。' +
          '组件样式搬进 .module.css 后（ADR-0029 的 S4）这条豁免跟着搬一次。',
      },
      {
        rule: 'D18',
        glob: 'src/app/layouts/sidebar/session/SessionList.module.css',
        reason:
          '上下文列表两端的淡出 mask 要的是不透明端点（alpha 恒为 1 的黑色），它不随主题变色；' +
          '这条在原全局表 sidebar-app.css 里用的就是 tokens/palette.css 的 --wb-static-mask-opaque，' +
          '随样式搬进组件样式模块后按同一条理由保留。',
      },
      {
        rule: 'D05',
        glob: 'src/shared/styles/tokens/scale.css',
        reason:
          '这是本仓的**模块面令牌 API**：module-facing 的 --wb-* 由仓库之外的模块包消费，' +
          '本仓里天然没有引用者（selfcheck 的「跨包令牌账：定义的 --wb-* 都有人用」把这几条列为在册）。' +
          '包内的跨包消费者（packages/shared 的组件样式）已由 designSystem.externalConsumers 计入，' +
          '不再需要按整份文件静音；这条只兜「定义在本仓、消费者在仓外」的公开令牌面。',
      },

      {
        rule: 'S16',
        glob: 'src/shared/api/host/publish/publish-readiness.ts',
        reason:
          '一次发布的就绪事实（清单 / 版本 / 署名 / 缺口 / 市场来源）共用同一份依赖解析与投影；' +
          '拆文件会把同一组事实切碎，这次先把各处重复计算收成一份，等发布流程稳定后再按发布 / 市场 / 门禁拆。',
      },
      {
        rule: 'S27',
        glob: 'src/modules/panels/model/market-transaction/**',
        reason:
          '市场事务是一个 module：安装 / 更新 / 移除 / 校验共用一套事务契约与类型，' +
          '文件按角色平铺（types、entry、needs、verify、reconcile…）正是它收掉 install/update 互引后的形状；' +
          '再按子目录切开就会把刚收拢的 seam 又拆回去，等事务内部出现独立子域再分。',
      },
      {
        rule: 'S27',
        glob: 'src/app/layouts/market/market-rows/**',
        reason:
          '市场行显示的一整条链（行类型、行装配、按目标归约、进度文案、徽标与过滤）平铺在同一目录，' +
          '文件名就是角色名；按子目录再切会把行、归约与汇总的同一份契约拆到两处，等出现独立子域再分。',
      },
      {
        rule: 'S27',
        glob: 'src/app/layouts/market/**',
        reason:
          '市场界面作为一个 owner module 统一承载：页面壳、行装配、详情、状态机、检查与共用件各自按角色成目录，' +
          '由 rightbar 迁入后一级子项增多，但每个子目录就是一条既有角色链，不再切碎。',
      },
    ],
  },
};
