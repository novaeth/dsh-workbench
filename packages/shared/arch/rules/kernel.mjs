import { findingOf, importHitsOf, lineHitsOf, ruleOf } from '../../../../scripts/arch/rules/kit.mjs';

const KERNEL_FILES = new Set([
  'src/contract/blocker.ts',
  'src/contract/facts.ts',
  'src/contract/unit/unit-board.ts',
  'src/contract/unit/unit-declaration.ts',
  'src/contract/unit.ts',
  'src/contract/workbench-contract.ts',
  'src/host/unit/face/unit-face.ts',
]);

const UI_OR_VENDOR = /^(react(?:\/|$)|react-dom(?:\/|$)|@deepseek-ai\/|node:)/;
const ADAPTER = /^(?:@dsh-workbench\/(?:adapter-|adapters-default)|opencli(?:\/|$)|shell-quote$|shelljs$)/;

const kernelKeepsAdaptersOut = ruleOf('structure', 'L2', 'S71', '内核不依赖 UI 与适配器实现', '内核只放所有模块绕不开的契约：单元形状、事实、审批、卡片槽、安装。' + 'opencli、插件供给、浏览器读、React 组件都放适配器或 shared/host；内核不 import 具体 adapter。', (ctx) =>
  importHitsOf(ctx, 'S71', (record) => KERNEL_FILES.has(record.rel), (_record, fact) =>
    !UI_OR_VENDOR.test(fact.spec) && !ADAPTER.test(fact.spec)
      ? undefined
      : [`内核 import 了 ${fact.spec}`, '把它挪到 packages/adapter-* 或 shared/host 的纯工厂，内核只依赖端口类型'],
  ),
);

const VENDOR_FIELD = /^(opencli|browser|plugin|probe)/i;
const KNOWN_FIELDS = new Set(['probe']);

export function vendorFieldsOf(text) {
  const match = /export interface UnitMountDeps \{([\s\S]*?)\n\}/.exec(text);
  if (match === null) return [];
  const bodyStart = match.index + match[0].indexOf('{') + 1;
  const fields = [];
  for (const field of (match[1] ?? '').matchAll(/^\s*readonly\s+([A-Za-z0-9_]+)/gm)) {
    const name = field[1];
    if (!VENDOR_FIELD.test(name) || KNOWN_FIELDS.has(name)) continue;
    fields.push({ name, line: text.slice(0, bodyStart + field.index).split('\n').length });
  }
  return fields;
}

function vendorFindingsOf(file, text) {
  return vendorFieldsOf(text).map(({ name, line }) =>
    findingOf('S72', file, line, undefined, `UnitMountDeps 新增供应商字段 ${name}`, '把它放进适配器端口（如 DataReader / SupplyProbe），不要放进每个模块都会收到的 deps'),
  );
}

const kernelHasNoVendorFields = ruleOf('structure', 'L2', 'S72', '内核契约不新增供应商字段', 'UnitMountDeps 是宿主交给每个模块的全部依赖；新增一个 opencli / browser / plugin / probe 字段，' + '等于让所有模块都背这个供应商。先证明它所有模块都需要，否则放适配器。', (ctx) => {
  const file = 'src/host/unit/face/unit-face.ts';
  const text = ctx.sourceOf(file);
  return text === undefined ? [] : vendorFindingsOf(file, text);
});

const RUNTIME_IN_TEXT = /['"`][^'"`]*opencli[^'"`]*['"`]/i;
const RUNTIME_WORD = /opencli/i;

const copyNamesNoRuntime = ruleOf('copy', 'L3', 'C75', '默认字典不点名运行时', '文案走 RuntimeProfile 的 terms / diagnose / bridge，字典只放运行时中立的话；点名了就会在换适配器后说错话。', (ctx) =>
  lineHitsOf(ctx, 'C75', (record) => record.rel.startsWith('src/i18n/'), (_text, line) =>
    RUNTIME_IN_TEXT.test(line)
      ? [`字典里点名了运行时：${line.trim().slice(0, 80)}`, '改成运行时中立的话，具体名称由适配器的 profile 提供']
      : undefined,
  ),
);

const hostStaysGeneric = ruleOf('structure', 'L3', 'S76', '宿主与契约里不出现某个运行时的名字', '具体运行时的路径、清单名、命令名都由适配器给；shared 只留算法与端口。', (ctx) =>
  lineHitsOf(ctx, 'S76', (record) => (record.rel.startsWith('src/host/') || record.rel.startsWith('src/contract/')) && !record.rel.includes('__tests__/'), (_text, line) =>
    RUNTIME_WORD.test(line)
      ? [`点名了运行时：${line.trim().slice(0, 80)}`, '把它交给适配器：路径走 RuntimeLayout、清单名走端口、文案走 RuntimeProfile']
      : undefined,
  ),
);

export const kernelRules = [kernelKeepsAdaptersOut, kernelHasNoVendorFields, copyNamesNoRuntime, hostStaysGeneric];
