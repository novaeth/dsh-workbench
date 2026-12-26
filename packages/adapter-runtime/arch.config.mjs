import { stackArch } from '../../scripts/arch/stack.mjs';

export default stackArch({
  entry: ['*.ts'],
  modules: { foundation: 1, browser: 2, cli: 2, data: 2, git: 2, libs: 2, command: 2 },
  exceptions: [
    { rule: 'S11', glob: 'src/**/index.ts', reason: '子模块的公开面同样是 barrel：模块之间只从各自的 index 对外，不是随手加的转发层。' },
  ],
});
