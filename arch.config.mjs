import { deps, library } from '@arch-guard/core/presets';
import { STACK_CAPABILITIES } from './scripts/arch/stack.mjs';

const ROOT_CAPABILITIES = Object.fromEntries(
  Object.entries(STACK_CAPABILITIES).filter(([name]) => name !== 'cli-args'),
);

export default {
  sourceForm: 'typescript',
  presets: [
    library({ src: 'scripts', entry: [], modules: {} }),
    deps({ capabilities: ROOT_CAPABILITIES }),
  ],
  overrides: {
    enable: ['P06', 'P07'],
    include: ['scripts/**', 'packages/*/scripts/**', 'packages/*/bin/**', 'packages/*/arch/**'],
    addRoles: [
      { id: 'tooling:selfcheck', pattern: '**/selfcheck/**', layer: 95 },
      { id: 'tooling:root', pattern: 'scripts/**', layer: 80 },
      { id: 'tooling:pkg-scripts', pattern: 'packages/*/scripts/**', layer: 80 },
      { id: 'tooling:pkg-bin', pattern: 'packages/*/bin/**', layer: 81 },
      { id: 'tooling:arch-rules', pattern: 'packages/*/arch/**', layer: 80 },
    ],
    exceptions: [
      {
        rule: 'P06',
        glob: 'packages/shared/scripts/check-state.mjs',
        reason: '这条正则就是「禁 node:child_process」的判据本体；文件本身没有起进程。',
        expires: '2027-12-31',
      },
      {
        rule: 'P06',
        glob: 'scripts/ci/compat-watch.mjs',
        reason:
          'compat-watch 工作流直接以 node 运行脚本，不安装依赖，不能 import @puppeteer/browsers；' +
          '这里只读 CFT 元数据判断版本变化，不下载浏览器。',
        expires: '2027-12-31',
      },
      {
        rule: 'P06',
        glob: 'scripts/arch/library-decisions.mjs',
        reason: '这份文件是能力账本，候选清单里提到 @puppeteer/browsers，被 puppeteer 指纹误命中；它不驱动浏览器。',
        expires: '2027-12-31',
      },
      {
        rule: 'P06',
        glob: 'scripts/arch/stack.mjs',
        reason: '这份文件是能力表本体，包含 puppeteer 指纹字面量；它不导入也不调用浏览器驱动。',
        expires: '2027-12-31',
      },
      {
        rule: 'P06',
        glob: 'scripts/desktop-smoke/prepare-browser.mjs',
        reason: '这里用 @puppeteer/browsers 下载 Chrome for Testing，是 browser-download 的合法调用；不驱动浏览器。',
        expires: '2027-12-31',
      },
    ],
  },
};
