import { readFileSync } from 'node:fs';
import { isCommentLine, ruleOf } from '../../../../scripts/arch/rules/kit.mjs';

const TEST = /\.test\.(?:ts|tsx|mjs)$|__tests__\//;

const sourceOf = (ctx, record) => ctx.sourceOf(record.rel) ?? readFileSync(record.abs, 'utf8');

function scan(ctx, id, keep, hint, visit) {
  const findings = [];
  for (const record of ctx.records) {
    if (!keep(record)) continue;
    const lines = sourceOf(ctx, record).split('\n');
    lines.forEach((line, index) => {
      const text = line.trim();
      if (text === '' || isCommentLine(text)) return;
      const hit = visit(text, record);
      if (hit === undefined) return;
      findings.push({ rule: id, file: record.rel, line: index + 1, text: hit, hint });
    });
  }
  return findings;
}

const homeRootOnlyInShared = ruleOf(
  'structure',
  'L2',
  'S85',
  '工作台家目录只有一处解析',
  '工具链不自己读 home 环境变量或拼 `.dsh`；根目录取 @dsh-workbench/shared/host-internal/data 的 dshHomeOf() / workbenchRootOf()，暂存覆盖只留 release-util 的 DSH_WB_RELEASE_HOME。',
  (ctx) =>
    scan(ctx, 'S85', (record) => !TEST.test(record.rel), '改用 @dsh-workbench/shared/host-internal/data 的 dshHomeOf() / workbenchRootOf()', (text) => {
      if (/\bhomedir\b/.test(text)) return '自己解析系统主目录（homedir）';
      if (/['"`]\.dsh['"`]/.test(text)) return '自己拼 `.dsh` 路径';
      if (/\bprocess\.env\.(?:DSH_WORKBENCH_HOME|DSH_HOME)\b/.test(text) || /['"`](?:DSH_WORKBENCH_HOME|DSH_HOME)['"`]/.test(text)) {
        return '自己读 DSH home 环境变量';
      }
      return undefined;
    }),
);

const dshSurfaceFromShared = ruleOf(
  'structure',
  'L2',
  'S86',
  'dsh 原语包名与版本只有一处',
  '包名取 @dsh-workbench/shared/host-internal/runtime 的 DSH_UI_SPECIFIER，版本取 VERIFIED_DSH；不在工具链代码里写死原语包名或版本号。',
  (ctx) =>
    scan(
      ctx,
      'S86',
      (record) => !TEST.test(record.rel),
      '从 @dsh-workbench/shared/host-internal/runtime 取 DSH_UI_SPECIFIER / VERIFIED_DSH',
      (text) => {
        if (/['"`]@deepseek-ai\/dsh-client-ui-primitives['"`]/.test(text)) return '写死了 dsh 原语包名';
        if (/['"`]\d+\.\d+\.\d+-[a-z]+\.\d+['"`]/.test(text)) return '写死了 dsh 预发布版本号';
        if (/\b(?:FALLBACK_DSH_UI|DSH_UI_VERSION)\s*[:=]\s*['"`]?\d/.test(text)) return '写死了 dsh 回退版本号';
        return undefined;
      },
    ),
);

const unitsServiceFromShared = ruleOf(
  'structure',
  'L2',
  'S87',
  '单元服务名只在契约里出现一次',
  '服务名取 @dsh-workbench/shared/host-internal/base 的 UNITS_SERVICE；工具链源码里不写 `workbenchUnits` 字面量。',
  (ctx) =>
    scan(
      ctx,
      'S87',
      (record) => !TEST.test(record.rel),
      '从 @dsh-workbench/shared/host-internal/base 取 UNITS_SERVICE',
      (text) => (/['"`][^'"`]*workbenchUnits[^'"`]*['"`]/.test(text) ? '写死了 workbenchUnits 字面量' : undefined),
    ),
);

export const singleSourceRules = [homeRootOnlyInShared, dshSurfaceFromShared, unitsServiceFromShared];
