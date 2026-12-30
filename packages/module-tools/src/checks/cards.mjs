import { scopedModulePackages } from '../support/scope.mjs';
import {
  SNAPSHOTS,
  cardModuleOf,
  dictionariesOf,
  schemaProbeOf,
  shellNotesOf,
} from './cards-runners.mjs';

export const title = '卡片渲染';

function resultOf({ modulePackages, perModule, shell, schema, shellNotes }) {
  const problems = [];
  const rows = [];
  const footnotes = [];
  let degraded = 0;
  if (shell.footnote !== null) footnotes.push(shell.footnote);
  for (const one of perModule) {
    problems.push(...one.problems);
    rows.push(...one.rows);
    footnotes.push(...one.footnotes);
    degraded += one.degraded;
  }
  problems.push(...schema.problems);
  rows.push(...schema.rows);
  footnotes.push(...schema.footnotes);

  if (problems.length > 0) {
    return { status: 'fail', notes: shellNotes, problems };
  }
  if (modulePackages.length === 0) {
    return {
      status: 'skip',
      notes: ['没有模块包（没有声明 dsh.workbench 的包）—— 没有卡片可渲染'],
      problems: [],
    };
  }
  return {
    status: 'pass',
    notes: [
      `${modulePackages.length} 个模块${schema.ran ? ' + 1 条 schema 探针' : ''}通过卡片判据：` +
        (degraded === 0
          ? `${SNAPSHOTS.length} 态 × zh/en 各渲染一遍`
          : `逐态部分本次有 ${degraded} 个模块跳过（未安装工作台或无法读取工作台，见下），其余 ${SNAPSHOTS.length} 态 × zh/en 各渲染一遍`) +
        ' —— 不抛、非空白、文字里没有 ' +
        'undefined / NaN / [object Object] / null、没有裸键名、套用了工作台的卡片外框；名字来自清单顶层的 title（协议判据负责检查中英都有）。' +
        `（断言的是"${SNAPSHOTS.length} 种工作台侧输入下均能正常降级"，而非"渲染的是哪个状态、哪个界面" —— 界面对错归模块自己的 ` +
        'card-states.test.ts 与 design.json 状态矩阵）',
      ...shellNotes,
      ...rows,
      ...footnotes,
    ],
    problems: [],
  };
}

export async function run(options = {}) {
  const modulePackages = scopedModulePackages(options);
  const shell = await dictionariesOf();
  const perModule = modulePackages.map((pkg) => cardModuleOf(pkg, { shellDictionaries: shell.dictionaries }));
  const schema = schemaProbeOf(modulePackages, shell.dictionaries);
  const shellNotes = shellNotesOf(modulePackages, shell.dictionaries);
  return resultOf({ modulePackages, perModule, shell, schema, shellNotes });
}
