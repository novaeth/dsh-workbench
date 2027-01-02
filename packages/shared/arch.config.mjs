import { createRule } from '@arch-guard/core';
import { designSystem, i18n, library, noneI18nKit } from '@arch-guard/core/presets';
import { kernelRules } from './arch/rules/kernel.mjs';
import { serviceRules } from './arch/rules/services.mjs';
import { coverageMetrics, stackDeps } from '../../scripts/arch/stack.mjs';
import { testsLiveInFolders } from '../../scripts/arch/rules/tests-in-folders.mjs';

const entryKeepsHostOut = createRule({
  id: 'S70',
  domain: 'structure',
  level: 'L2',
  severity: 'error',
  title: '浏览器入口不许带出宿主侧',
  hint: 'src/index.ts 是浏览器半侧的入口，只能带 browser-safe 的东西；宿主侧走 src/host.ts。',
  run(ctx) {
    const facts = ctx.facts.get('src/index.ts');
    if (facts === undefined) return [];
    return (facts.imports ?? [])
      .filter((fact) => /(^|\/)host(\/|$)/.test(fact.spec))
      .map((fact) => ({
        rule: 'S70',
        file: 'src/index.ts',
        line: fact.line,
        text: `浏览器入口带出了宿主侧：${fact.spec}`,
        hint: '把它挪到 src/host.ts 那一侧（宿主入口）',
      }));
  },
});

export default {
  sourceForm: 'react',
  presets: [
    library({
      src: 'src',
      entry: ['index.ts', 'host.ts', 'host-internal/*.ts', 'testing.ts'],
      modules: {
        client: 2,
        contract: 1,
        lib: 2,
        config: 2,
        i18n: 2,
        api: 4,
        components: 3,
        '__tests__': 99,
        host: 9,
        testing: 99,
      },
    }),
    designSystem({

      styleDir: 'src/components',
      externalTokens: [
        { prefix: '--dsw-', provider: '@deepseek-ai/dsh-client-ui-theme' },
        { prefix: '--ds-', provider: '@deepseek-ai/dsh-client-ui-theme' },
        { prefix: '--wb-', provider: '@dsh-workbench/core' },
      ],
      storageFile: 'src/config/storage.ts',
      tokenDir: '',
      vendorDir: '',
      paletteFile: '',
      themeFile: '',
      valueWhitelists: [
        { rule: 'D12', allow: ['0'] },
        { rule: 'D13', allow: ['0', '10'] },
        { rule: 'D14', allow: ['0'] },
      ],
    }),
    stackDeps(),
    coverageMetrics([
      ['src/components/**', '哑组件的展示层：shared 的单测不渲染这批组件，它们只在 core 的界面里挂载。'],
      ['src/contract/protocol/*.ts', '协议常量与载荷表：只在类型与常量层被两侧引用，shared 没有直接断言它们的单测。'],
      ['src/host/platform/integration/*.ts', '平台集成命令的修正建议：只在宿主平台探测路径里用到，shared 的单测没走。'],
      ['src/host/profile/*.ts', 'profile 读取：在真实宿主 profile 上执行（适配器与 selfcheck 走），shared 没有进程内单测。'],
      ['src/host/runtime/cli/*.ts', 'CLI 宿主桥接：只在子进程里跑，vitest 进程内不计。'],
      [
        ['src/host/supply/install/*.ts', 'src/host/supply/release/*.ts', 'src/host/supply/market/store-mismatch.ts'],
        '供给安装与自更新收纳：在宿主安装、自更新子进程里走，shared 没有进程内单测。',
      ],
      [['src/host/unit/*.ts', 'src/host/unit/tool/host-actions.ts'], 'unit 宿主侧接口：调用方在 core 与适配器侧的测试里覆盖。'],
      [
        [
          'src/api/context-ref.ts',
          'src/client/platform/surface.ts',
          'src/contract/readers/command.ts',
          'src/contract/readme.ts',
          'src/host/data/browser.ts',
          'src/host/runtime/fs/workspace-store.ts',
          'src/host/seam/service.ts',
          'src/i18n/runtime-terms.ts',
          'src/lib/optional.ts',
        ],
        '存量无单测：首轮接入覆盖率门禁时记为允许零覆盖；补上测试后棘轮会把抬高的覆盖锁进基线。',
      ],
    ]),
    i18n(noneI18nKit()),
  ],
  overrides: {
    include: ['src/**'],
    customRules: [entryKeepsHostOut, ...kernelRules, ...serviceRules, testsLiveInFolders],
    exceptions: [
      {
        rule: 'S16',
        glob: 'src/i18n/*.ts',
        reason: '词典是逐条文案的平铺表：拆文件只会让键名与语种漂开，检查的是键集不是文件体积。',
      },
      {
        rule: 'P06',
        glob: 'src/host/runtime/fs/fs-write.ts',
        reason:
          'writeTextFileExclusive 是唯一写入口的“只在不存在时创建”，不是 file-lock 协议；' +
          '宿主租约用它保证每个窗口的租约文件名唯一。',
      },
      {
        rule: 'P06',
        glob: 'src/host/runtime/process-alive.ts',
        reason: '这里只问进程号还在不在（kill(pid, 0)），既不开文件也不持锁。',
      },
      {
        rule: 'P06',
        glob: 'src/host/workshop/workshop-lock.ts',
        reason:
          '这里的锁是 ADR-0184 规定的 target / owner / heartbeat 目录协议，并要识别旧版 { pid, at } 文件锁：' +
          '用 mkdir 原子建目录、按 target 判同代/异代、用心跳判 stale、旧锁按 pid 判持有者；' +
          'proper-lockfile 只有单一 lockfile 与通用重试/stale，无法表达这些语义，也无法兼容旧格式。' +
          'process.kill(pid, 0) 只用于旧锁持有者的存活探测（EPERM 视为仍在），不是自己实现文件锁。',
      },
      {
        rule: 'S27',
        glob: 'src/contract/*.ts',
        reason:
          'contract 顶层按契约域一份平铺：中英双语形状是跨 protocol、unit、宿主审批共用的唯一 owner，硬分子目录会把相邻契约的导入路径拉深。',
      },
      {
        rule: 'S27',
        glob: 'src/contract/protocol/*.ts',
        reason:
          'contract/protocol 是按路由一份的纯协议表，路由与载荷类型一一对应；硬分子目录会把同一套路由导入路径拆散。',
      },
      {
        rule: 'S27',
        glob: 'src/host/data/*.ts',
        reason:
          '数据面按一份能力一个文件：页面探针、配方与结果信封共用同一组 /host 导出，平铺是公开面；' +
          '新增 page-answer 后仍是同一类文件，拆子目录会把导入路径与页内共享规则一并拆散。',
      },
      {
        rule: 'S27',
        glob: 'src/lib/*.ts',
        reason:
          'lib 是外壳与模块共用的纯函数层，按一件事一个文件平铺；' +
          'git-install-spec 与 git-address 同属 git 规格，拆目录会把公开导入路径拆散。',
      },
    ],
  },
};
