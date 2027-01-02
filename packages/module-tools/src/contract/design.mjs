import { nowIso } from '@dsh-workbench/shared/host-internal/runtime';
import { copyFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { README_SOURCE_FILE } from '@dsh-workbench/shared/host-internal/plugin';
import { DEVELOPING_FILE, STATE_KEYS, skeleton } from './design-docs.mjs';
import { DESIGN_FILE, readDesignRecord } from './design-record.mjs';
import {
  designCheckOf,
  manifestOf,
  readUserSourceRecord,
  syncDesignDocs,
  userSourceOf,
  writeDesign,
  writeUserSource,
} from './design-sync.mjs';

function requireDesign(root) {
  const record = readDesignRecord(root);
  if (!record.ok) {
    console.error(`✖ ${DESIGN_FILE} 不是合法 JSON：${record.problem}`);
    process.exit(1);
  }
  if (record.value === undefined) {
    console.error(`✖ 没有 ${DESIGN_FILE} —— 请先运行 dsh-wb-module design init`);
    process.exit(1);
  }
  return record.value;
}

function requireUserSource(root) {
  const record = readUserSourceRecord(root);
  if (!record.ok) {
    console.error(`✖ ${README_SOURCE_FILE} 不是合法 JSON：${record.problem}`);
    process.exit(1);
  }
  return record.value;
}

function syncOrExit(root) {
  const synced = syncDesignDocs(root);
  if (!synced.ok) {
    console.error(`✖ ${synced.problem}`);
    process.exit(1);
  }
  return synced;
}

function checkAction(root) {
  const report = designCheckOf(root);
  if (report.state === 'bad-design') {
    console.error(`✖ ${DESIGN_FILE} 不是合法 JSON：${report.problem}`);
    process.exit(1);
  }
  if (report.state === 'missing-design') {
    console.error(`✖ 没有 ${DESIGN_FILE} —— 请先运行 dsh-wb-module design init`);
    process.exit(1);
  }
  if (report.state === 'bad-source') {
    console.error(`✖ ${README_SOURCE_FILE} 不是合法 JSON：${report.problem}`);
    process.exit(1);
  }
  const { counts, warnings, cells, developing, fresh, copyProblems, userFresh } = report;
  console.log(
    `design.json：面板 ${counts.panel} 行 · 状态 ${STATE_KEYS.length} 态 · 配置 ${counts.config} 项 · 能力 ${counts.capabilities} 条 · 联动 ${counts.linkage} 行 · 验收 ${counts.accepted}/${counts.acceptance}`,
  );
  for (const one of warnings) console.log(`⚠ ${one}`);
  if (cells.length > 0) {
    console.error(`✖ 还空着 ${cells.length} 格（"空着的格就是尚未确定的事"，不要带着空白继续）：`);
    for (const one of cells) console.error(`  · ${one}`);
  }
  if (developing === '') {
    console.error(`✖ 没有 ${DEVELOPING_FILE} —— 旧模块请先运行 dsh-wb-module design migrate；新模块请运行 design init`);
  } else if (!fresh) {
    console.error(`✖ ${DEVELOPING_FILE} 里那一段落后于 design.json（或缺少标记）—— 请运行 dsh-wb-module design render`);
  }
  if (copyProblems.length > 0) {
    console.error(`✖ ${README_SOURCE_FILE} 尚不能生成终端用户 README：`);
    for (const one of copyProblems) console.error(`  · ${one}`);
  }
  if (!userFresh) {
    console.error(`✖ README.md 落后于 ${README_SOURCE_FILE}（或尚未生成用户说明）—— 请运行 dsh-wb-module design render`);
  }
  if (cells.length === 0 && fresh && copyProblems.length === 0 && userFresh) {
    console.log(
      `✔ 三张表已填写完整，README 与 ${DEVELOPING_FILE} 均为最新${counts.accepted === counts.acceptance ? '，验收也已勾选完成' : `；验收还差 ${counts.acceptance - counts.accepted} 条（请在真实卡片上逐条验证后运行 design accept）`}`,
    );
  }
  process.exit(cells.length === 0 && fresh && copyProblems.length === 0 && userFresh ? 0 : 1);
}

export async function design({ root, args = [] }) {
  const action = args[0] ?? 'check';

  if (action === 'init') {
    if (existsSync(join(root, DESIGN_FILE))) {
      console.error(`✖ ${DESIGN_FILE} 已存在；如需重新生成，请先删除它`);
      process.exit(1);
    }
    const manifest = manifestOf(root);
    const design0 = skeleton(manifest);
    writeDesign(root, design0);
    const source = requireUserSource(root) ?? userSourceOf(root, manifest, design0);
    writeUserSource(root, source);
    const synced = syncOrExit(root);
    const how = synced.developing;
    console.log(`✔ 已写入 ${DESIGN_FILE} 与 ${README_SOURCE_FILE}（工程设计记录 + 用户文案骨架）`);
    console.log(`  ${DEVELOPING_FILE} 的那一段：${how === 'created' ? '新建' : how === 'inserted' ? '插入「需求底稿」一节' : '已更新'}`);
    console.log('  接下来将两边的空白填成"用户可见的内容"，然后运行 dsh-wb-module design check');
    return;
  }

  if (action === 'render') {
    requireDesign(root);
    if (!existsSync(join(root, DEVELOPING_FILE))) {
      console.error(`✖ 没有 ${DEVELOPING_FILE} —— 旧模块请先运行 dsh-wb-module design migrate；新模块请运行 design init`);
      process.exit(1);
    }
    if (requireUserSource(root) === undefined) {
      console.error(`✖ 没有 ${README_SOURCE_FILE} —— 旧模块请先运行 dsh-wb-module design migrate；新模块请运行 design init`);
      process.exit(1);
    }
    const synced = syncOrExit(root);
    const how = synced.developing;
    const user = synced.readme;
    console.log(`✔ ${DEVELOPING_FILE} 的那一段：${how === 'same' ? '已是最新' : how === 'updated' ? '已更新' : how === 'inserted' ? '插入「需求底稿」一节' : '已更新'}`);
    console.log(`  README.md：${user === 'same' ? '已是最新' : user === 'created' ? '新建' : '重新生成'}`);
    return;
  }

  if (action === 'accept') {
    const design0 = requireDesign(root);
    const acceptance = Array.isArray(design0.acceptance) ? design0.acceptance : [];
    if (acceptance.length === 0) {
      console.error('✖ 验收清单为空 —— 请先写清"打开哪 → 看什么 → 点击什么 → 应看到什么"');
      process.exit(1);
    }
    design0.acceptance = acceptance.map((one) => ({ ...one, checked: true }));
    design0.acceptedAt = nowIso();
    writeDesign(root, design0);
    syncOrExit(root);
    console.log(`✔ ${acceptance.length} 条验收已全部勾选（仅在实际于真实卡片上逐条验证后再运行此命令）`);
    return;
  }

  if (action === 'migrate') {
    const design0 = requireDesign(root);
    if (existsSync(join(root, DEVELOPING_FILE))) {
      console.error(`✖ ${DEVELOPING_FILE} 已存在；拆分过的模块无需再运行 migrate`);
      process.exit(1);
    }
    const readmeFile = join(root, 'README.md');
    if (existsSync(readmeFile)) {
      copyFileSync(readmeFile, join(root, DEVELOPING_FILE));
      console.log(`✔ 旧 README 已保存为 ${DEVELOPING_FILE}`);
    }
    const manifest = manifestOf(root);
    const source = requireUserSource(root) ?? userSourceOf(root, manifest, design0);
    writeUserSource(root, source);
    const synced = syncOrExit(root);
    const how = synced.developing;
    const user = synced.readme;
    console.log(`✔ ${DEVELOPING_FILE} 的那一段：${how === 'same' ? '本来就是最新的' : how === 'updated' ? '更新了' : '已更新'}`);
    console.log(`✔ ${README_SOURCE_FILE} 与 README.md 已生成（${user === 'created' ? '新建' : '重新生成'}）`);
    console.log(`  接下来将 ${README_SOURCE_FILE} 中的（待填）按终端用户视角填写完整，再运行 dsh-wb-module design check`);
    return;
  }

  if (action === 'check') {
    checkAction(root);
    return;
  }

  console.error(`无法识别的 design 动作：${action}（可用：init / migrate / check / render / accept）`);
  process.exit(2);
}
