import { coverageMetrics, stackArch } from '../../scripts/arch/stack.mjs';

export default stackArch({
  entry: ['*.ts'],
  modules: { foundation: 1, browser: 2, cli: 2, data: 2, git: 2, libs: 2, command: 2 },
  presets: [coverageMetrics([['src/data/legacy-upgrade.ts', '旧版用户目录迁移：barrel 导出让它被加载，但迁移路径没有单测；只在新版本首次启动的旧布局上走。']])],
  exceptions: [
    { rule: 'S11', glob: 'src/**/index.ts', reason: '子模块的公开面同样是 barrel：模块之间只从各自的 index 对外，不是随手加的转发层。' },
  ],
});
