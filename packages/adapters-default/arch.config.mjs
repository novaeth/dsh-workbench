import { coverageMetrics, stackArch } from '../../scripts/arch/stack.mjs';

export default stackArch({
  entry: ['*.ts'],
  presets: [coverageMetrics()],
  exceptions: [
  ],
});
