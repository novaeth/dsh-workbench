import { fail, finding, pass } from './rules/common.mjs';
import { chainTargetPolicy, defaultCheckHasTarget, docGates } from './rules/doc-checks.mjs';
import { ruleIdGates } from './rules/rule-ids.mjs';
import { workbenchGraphGates } from './rules/workbench-graph.mjs';
import { moduleGates } from './rules/module-gates.mjs';
import { adapterKnowledgeGates } from './rules/adapter-knowledge.mjs';
import { coverageGates } from './rules/coverage.mjs';

const pickGate = (gates, id) => gates[id];

const gate = (id, title, body, tags) => ({
  id,
  title,
  run: body.run,
  selfTest: body.selfTest,
  ...(tags === undefined ? {} : { tags }),
});

const GATES = [
  gate('ARCH-IDs', '自定义规则 ID 跨方言唯一', ruleIdGates['ARCH-IDs']),
  gate('WB-L1', 'workbench 目标层序', workbenchGraphGates['WB-L1']),
  gate('WB-L2', 'kernel host / client 不互引', workbenchGraphGates['WB-L2']),
  gate('WB-L3', 'shell 不 import dev', pickGate(workbenchGraphGates, 'WB-L3')),
  gate('WB-K1', 'kernel 不碰 UI / 适配器', workbenchGraphGates['WB-K1']),
  gate('WB-K2', 'kernel 契约不新增供应商字段', workbenchGraphGates['WB-K2']),
  gate('WB-C1', 'core 只暴露一份 ./contract', { ...workbenchGraphGates['WB-C1'] }),
  gate('WB-A1', 'opencli / adapter 包 / 组合根边界', workbenchGraphGates['WB-A1']),
  gate('WB-R1', '浏览器图里没有宿主传输层', workbenchGraphGates['WB-R1']),
  gate('WB-R2', '宿主图里没有浏览器侧文件', Object.assign({}, workbenchGraphGates['WB-R2'])),
  gate('WB-R3', 'shared 宿主模块不进浏览器图', workbenchGraphGates['WB-R3']),
  gate('WB-R4', 'app/units 两侧不交错', pickGate(workbenchGraphGates, 'WB-R4')),
  gate('SH-L1', 'shared 目标层序', pickGate(workbenchGraphGates, 'SH-L1')),
  gate('SH-R1', 'shared 浏览器入口不含宿主运行值', workbenchGraphGates['SH-R1']),
  gate('SH-A1', 'shared 不依赖、不 import 适配器实现', pickGate(workbenchGraphGates, 'SH-A1')),
  gate('SH-K1', 'contract 不碰 UI / 宿主', { ...workbenchGraphGates['SH-K1'] }),
  gate('MOD-C1', 'core 有 ./contract，模块从它取协议', moduleGates['MOD-C1']),
  gate('MOD-C2', '模块不本地重声明协议', pickGate(moduleGates, 'MOD-C2')),
  gate('MOD-C3', '模块契约 import 必须 type-only', Object.assign({}, moduleGates['MOD-C3'])),
  gate('MOD-M1', '模块 model 有配对测试', moduleGates['MOD-M1']),
  gate('TEST-1', '测试文件住在 __tests__ 目录里并引用父目录源码', { ...moduleGates['TEST-1'] }),
  gate('MOD-L1', '模块 model / messages 不碰宿主与 UI', pickGate(moduleGates, 'MOD-L1')),
  gate('MOD-L2', '模块 components 不碰宿主与 node', moduleGates['MOD-L2']),
  gate('MOD-C4', '模块不依赖外壳源码', { ...moduleGates['MOD-C4'] }),
  gate('MOD-M2', '清单 / 卡片 / 面一致', { ...moduleGates['MOD-M2'] }),
  gate('MOD-L3', '模块面不跨运行时', moduleGates['MOD-L3']),
  gate('SK-2', 'skill 链接存在', { ...docGates['SK-2'] }),
  gate('SK-3', 'SKILL.md 索引覆盖', Object.assign({}, docGates['SK-3'])),
  gate('DOC-1', 'ARCHITECTURE roles 由 config 渲染', docGates['DOC-1'], ['docs']),
  gate('DOC-2', 'CHECKS 元数据 + --list', Object.assign({}, docGates['DOC-2']), ['docs']),
  gate('DOC-3', '第一方文档的链接 / 锚点 / §N 引用', pickGate(docGates, 'DOC-3'), ['docs']),
  gate('CHAIN-1', '目标报告有入口', docGates['CHAIN-1']),
  gate('CHAIN-2', '目标报告与默认 check 的并入时机', {
    run: () => {
      const allGreen = GATES.filter((gate) => gate.id !== 'CHAIN-2').every((gate) => gate.run().status === 'pass');
      const inCheck = defaultCheckHasTarget();
      if (chainTargetPolicy(allGreen, inCheck)) return pass(allGreen ? '全绿，目标报告已并入 check' : '仍有红，目标报告独立于 check');
      return fail([
        finding(
          'package.json',
          1,
          allGreen ? '全绿了但目标报告还没并入 check' : '目标报告已在默认 check 里',
          allGreen ? '把 check:gates:target --fail-on-red 并入 check' : '红全部清掉后再并入',
        ),
      ]);
    },
    selfTest: () => {
      return chainTargetPolicy(false, true) === false && chainTargetPolicy(true, false) === false;
    },
  }),
  gate('WB-A2', '外部读只经 DataReader', adapterKnowledgeGates['WB-A2']),
  gate('WB-A3', 'shared / core 不出现适配器知识', pickGate(adapterKnowledgeGates, 'WB-A3')),
  gate('COV-1', '关键文件覆盖率', coverageGates['COV-1']),
];

function selfTest() {
  const results = [];
  for (const gate of GATES) {
    if (gate.selfTest !== undefined) {
      results.push({ id: gate.id, ok: gate.selfTest(), note: 'synthetic fixture' });
      continue;
    }
    const result = gate.run();
    results.push({
      id: gate.id,
      ok: result.status === 'fail',
      note: result.status === 'fail' ? 'current red fixture' : '缺负例',
    });
  }
  for (const one of results) console.log(`${one.ok ? '✔' : '✖'} ${one.id} ${one.note}`);
  const missing = results.filter((one) => !one.ok);
  console.log(`\n负例覆盖：${results.length - missing.length}/${results.length}${missing.length === 0 ? '' : ` · 缺：${missing.map((one) => one.id).join(' / ')}`}`);
  return missing.length === 0;
}

function main() {
  const args = process.argv.slice(2);
  if (args.includes('--self-test')) {
    process.exit(selfTest() ? 0 : 1);
  }
  const only = args.find((arg) => arg.startsWith('--only='))?.slice('--only='.length);
  const tags = args
    .filter((arg) => arg.startsWith('--tag='))
    .flatMap((arg) => arg.slice('--tag='.length).split(','))
    .map((tag) => tag.trim())
    .filter((tag) => tag !== '');
  const failOnRed = args.includes('--fail-on-red');
  const selected =
    only !== undefined
      ? GATES.filter((gate) => gate.id === only)
      : tags.length > 0
        ? GATES.filter((gate) => (gate.tags ?? []).some((tag) => tags.includes(tag)))
        : GATES;
  if (selected.length === 0) {
    console.error(`不认识的门禁：${only ?? tags.join(',')}`);
    process.exit(2);
  }

  let red = 0;
  let green = 0;
  let skipped = 0;
  for (const gate of selected) {
    const result = gate.run();
    if (result.status === 'fail') {
      red += 1;
      console.log(`✖ ${gate.id} ${gate.title}（${result.findings.length} 条）`);
      for (const one of result.findings.slice(0, 8)) {
        console.log(`  ${one.file}:${one.line} ${one.text}`);
        console.log(`    → ${one.fix}`);
      }
      if (result.findings.length > 8) console.log(`  …还有 ${result.findings.length - 8} 条`);
    } else if (result.status === 'skip') {
      skipped += 1;
      console.log(`○ ${gate.id} ${gate.title}：${result.note}`);
    } else {
      green += 1;
      console.log(`✔ ${gate.id} ${gate.title}${result.note === '' ? '' : `：${result.note}`}`);
    }
  }
  console.log(`\n目标门禁：${green} 绿 · ${red} 红 · ${skipped} 暂缓（红是迁移清单，不是门禁失败）`);
  if (failOnRed && red > 0) process.exit(1);
}

main();

