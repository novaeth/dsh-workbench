import { numericTokens } from '@arch-guard/core/packs/core/rules/design-shared';
import { findingOf, importHitsOf, lineHitsOf, ruleOf } from '../../../../scripts/arch/rules/kit.mjs';

const MANIFEST = /^src\/modules\/([^/]+)\/unit\.ts$/;

function suiteIds(records) {
  return new Set(
    records
      .map((record) => MANIFEST.exec(record.rel)?.[1])
      .filter((id) => id !== undefined),
  );
}

function resolveSpec(spec, fromRel) {
  if (spec.startsWith('@/')) return `src/${spec.slice(2)}`;
  if (!spec.startsWith('.')) return null;
  const base = fromRel.split('/').slice(0, -1);
  for (const part of spec.split('/')) {
    if (part === '.' || part === '') continue;
    if (part === '..') base.pop();
    else base.push(part);
  }
  return base.join('/');
}

function suiteTarget(spec, fromRel, ids) {
  const resolved = resolveSpec(spec, fromRel);
  if (resolved === null) return null;
  const match = /^src\/modules\/([^/]+)(\/(.*))?$/.exec(resolved);
  if (match === null) return null;
  const [, id, , rest = ''] = match;
  if (!ids.has(id)) return null;
  const depth = rest.replace(/\.(ts|tsx)$/, '');
  return { id, depth };
}

const isFace = (depth) => depth === '' || depth === 'index' || depth === 'client';
const isShellSource = (rel) =>
  (rel.startsWith('src/app/') || rel.startsWith('src/shared/')) &&
  !/\.test\.(ts|tsx)$/.test(rel) &&
  !rel.includes('__tests__/');

const shellOnlyFaces = ruleOf('structure', 'L2', 'S60', '外壳只许使用套件的公开面', '宿主面用 `@/modules/<id>`，浏览器面用 `@/modules/<id>/client`；到 model/views/hooks/unit 的深路径都不行。', (ctx) => {
  const ids = suiteIds(ctx.records);
  return importHitsOf(ctx, 'S60', (record) => record.rel.startsWith('src/app/'), (record, fact) => {
    const target = suiteTarget(fact.spec, record.rel, ids);
    if (target === null || isFace(target.depth)) return undefined;
    return [`外壳 import 了 ${fact.spec}（套件 ${target.id} 的内部）`, `改用 @/modules/${target.id} 或 @/modules/${target.id}/client`];
  });
});

const suitesAreIsolated = ruleOf('structure', 'L2', 'S62', '套件之间不许互相 import', '套件只许依赖 `shared/**` 与自己；要共用就抬进 shared，要协作就走各自的公开面。', (ctx) => {
  const ids = suiteIds(ctx.records);
  return importHitsOf(ctx, 'S62', () => true, (record, fact) => {
    const owner = /^src\/modules\/([^/]+)\//.exec(record.rel)?.[1];
    if (owner === undefined || !ids.has(owner)) return undefined;
    const target = suiteTarget(fact.spec, record.rel, ids);
    if (target === null || target.id === owner) return undefined;
    return [`${owner} 套件 import 了 ${target.id} 套件（${fact.spec}）`, '两个套件之间不该有直接依赖'];
  });
});

const manifestDepAllowed = (spec) =>
  spec === '@/shared/api/unit' || spec === '@dsh-workbench/shared' || spec.startsWith('@dsh-workbench/shared/contract/');

const manifestIsPure = ruleOf('structure', 'L2', 'S63', '套件清单只依赖纯类型契约', '`unit.ts` 是两端都能读的纯数据，只能 import `@/shared/api/unit` 或 `@dsh-workbench/shared` 及其 `contract/*` 子路径（`/host` / `/host-internal` 会把宿主实现拖进清单）。', (ctx) =>
  importHitsOf(ctx, 'S63', (record) => MANIFEST.exec(record.rel) !== null, (_record, fact) =>
    manifestDepAllowed(fact.spec)
      ? undefined
      : [`清单 import 了 ${fact.spec}`, '清单只许依赖 @/shared/api/unit 与 @dsh-workbench/shared（含 contract/* 纯契约），不许碰 @dsh-workbench/shared/host 或 host-internal —— 那会把宿主实现拖进清单'],
  ),
);

const bothFacesRegistered = ruleOf('structure', 'L2', 'S64', '套件必须在两端都登记', '宿主面在 `app/host.ts` 的套件表里；有卡片的套件还要在浏览器装配里 import 它的 `client` 面。', (ctx) => {
  const appImports = new Set();
  for (const record of ctx.records) {
    if (!record.rel.startsWith('src/app/')) continue;
    for (const fact of ctx.facts.get(record.rel)?.imports ?? []) appImports.add(fact.spec);
  }
  const findings = [];
  for (const record of ctx.records) {
    const id = MANIFEST.exec(record.rel)?.[1];
    if (id === undefined) continue;
    const isBoard = !/\bcard:\s*null\b/.test(ctx.sourceOf(record.rel) ?? '');
    if (!appImports.has(`@/modules/${id}`)) {
      findings.push(findingOf('S64', record.rel, 1, undefined, `没有 src/app/** import @/modules/${id}（宿主面未登记）`, '在 app/host.ts 的套件表里加上它的面'));
    }
    if (isBoard && !appImports.has(`@/modules/${id}/client`)) {
      findings.push(findingOf('S64', record.rel, 1, undefined, `没有 src/app/** import @/modules/${id}/client（浏览器面未登记）`, '在浏览器装配里 import 它的面（卡片与内层界面都从面里拿）'));
    }
  }
  return findings;
});

const PLATFORM_MARKS = [/e\.demo\.net/i, /demo-/i, /(^|[^a-z])demo([^a-z]|$)/i];
const shellHasNoPlatform = ruleOf('structure', 'L2', 'S65', '外壳层不得出现平台知识', '平台名/域名/命令前缀/错误码前缀只许住在 `src/platforms/**` 或 `src/modules/**`；外壳（`app/**` 与 `shared/**`）只传机制。', (ctx) => {
  const findings = [];
  for (const record of ctx.records) {
    if (!isShellSource(record.rel)) continue;
    const facts = ctx.facts.get(record.rel);
    const specifiers = new Set((facts?.imports ?? []).map((fact) => fact.spec));
    for (const fact of facts?.strings ?? []) {
      if (specifiers.has(fact.value) || fact.value.startsWith('workbench_')) continue;
      if (!PLATFORM_MARKS.some((mark) => mark.test(fact.value))) continue;
      findings.push(findingOf('S65', record.rel, fact.line, fact.column, `外壳层出现平台字符串：${JSON.stringify(fact.value).slice(0, 60)}`, '把这条知识搬到 src/platforms/<平台>/**（或套件里），外壳只传机制'));
    }
    for (const fact of facts?.imports ?? []) {
      const toPlatform = fact.spec.startsWith('@/platforms/');
      const toSuite = fact.spec.startsWith('@/modules/');
      if (!toPlatform && !(toSuite && record.rel.startsWith('src/shared/'))) continue;
      findings.push(findingOf('S65', record.rel, fact.line, fact.column, `外壳层 import 了 ${fact.spec}${toPlatform ? '（外壳不该认识平台）' : '（机制不该依赖套件）'}`, '反向依赖：让套件来组合机制与平台，而不是外壳去认识它们'));
    }
  }
  return findings;
});

const SUITE_ID_PATTERN = (id) => new RegExp(`(^|[^a-z0-9])${id}([^a-z0-9]|$)`, 'i');

function boardSuiteIds(ctx) {
  const ids = new Set();
  for (const record of ctx.records) {
    const id = MANIFEST.exec(record.rel)?.[1];
    if (id === undefined) continue;
    if (/\bcard:\s*null\b/.test(ctx.sourceOf(record.rel) ?? '')) continue;
    ids.add(id);
  }
  return ids;
}

const shellHasNoSuiteId = ruleOf('structure', 'L2', 'S66', '外壳层不得出现套件 id', '套件 id 只许住在 `src/modules/**`。外壳要显示套件的什么，就让套件通过面/契约交出来（例如内层界面的 titleKey），外壳只转发。', (ctx) => {
  const findings = [];
  const ids = boardSuiteIds(ctx);
  if (ids.size === 0) return findings;
  for (const record of ctx.records) {
    if (!isShellSource(record.rel)) continue;
    const specifiers = new Set((ctx.facts.get(record.rel)?.imports ?? []).map((fact) => fact.spec));
    for (const fact of ctx.facts.get(record.rel)?.strings ?? []) {
      if (specifiers.has(fact.value)) continue;
      const hit = [...ids].find((id) => SUITE_ID_PATTERN(id).test(fact.value));
      if (hit === undefined) continue;
      findings.push(findingOf('S66', record.rel, fact.line, fact.column, `外壳层出现套件 id ${JSON.stringify(hit)}：${JSON.stringify(fact.value).slice(0, 60)}`, '让套件把要显示的东西从面/契约交出来（例如 `UnitStep.titleKey`），外壳只转发、不写名字'));
    }
  }
  return findings;
});

const suitesOwnTheirFolder = ruleOf('structure', 'L2', 'S67', '套件只能通过外壳给的专属文件夹读写', '用注入的 `UnitMountDeps.store`（`store.for(unitId, workspace)`），别自己 import node:fs —— 见 shared/src/host/runtime/fs/workspace-store.ts。', (ctx) =>
  importHitsOf(ctx, 'S67', (record) => !/\.test\.(ts|tsx)$/.test(record.rel) && !record.rel.includes('__tests__/'), (record, fact) => {
    const owner = /^src\/modules\/([^/]+)\//.exec(record.rel)?.[1];
    if (owner === undefined) return undefined;
    if (fact.spec !== 'node:fs' && fact.spec !== 'fs' && fact.spec !== 'node:fs/promises') return undefined;
    return [`${owner} 套件直接 import 了 ${fact.spec}`, '模块只能写自己的文件夹：用注入的 store，不要自己碰文件系统'];
  }),
);

const RUNTIME_ORCHESTRATION = [/^src\/app\/host\.ts$/, /^src\/kernel\/host\//, /^src\/shared\/api\/host\//];
const RUNTIME_PRODUCT_FILES = [/^src\/shared\/api\/host\/(?:diy|diy-preset|diy-recon)\//, /^src\/shared\/api\/host\/release\/bundle-routes\.ts$/];
const orchestrationOf = (rel) => RUNTIME_ORCHESTRATION.some((pattern) => pattern.test(rel));
const skipsRuntimeScan = (rel) =>
  /\.test\.(ts|tsx)$/.test(rel) || rel.includes('__tests__/') || RUNTIME_PRODUCT_FILES.some((pattern) => pattern.test(rel));

const shellHasNoRuntimeImpl = ruleOf('structure', 'L2', 'S68', '外壳编排面不得出现运行时实现名', '运行时（例如 opencli）是适配器的实现：外壳只认 AdapterSet 的中立形状（commands / runners / health）。名字、路径、安装、注入器留 adapter-* 与 src/modules/**；界面文案与夹具不算编排。', (ctx) =>
  lineHitsOf(ctx, 'S68', (record) => orchestrationOf(record.rel) && !skipsRuntimeScan(record.rel), (text) =>
    /opencli/i.test(text)
      ? [`外壳编排面出现运行时实现名：${text.slice(0, 80)}`, '把名字/路径/安装搬进 adapters-*，外壳从 RuntimePort 拿中立形状；要显示的文案交给 src/modules/**']
      : undefined,
  ),
);

const ADAPTER_PACKAGE = /@dsh-workbench\/(?:adapters-default|adapter-[a-z0-9-]+)/;

const shellNamesNoAdapter = ruleOf('structure', 'L2', 'S69', '外壳不许点名具体适配器包', '默认装哪份集合是部署的事：写在 package.json 的 workbench.adapterSet 里，代码按这个 spec 动态装载。src/** 里出现 @dsh-workbench/adapters-default 或 adapter-* 就是又把实现写回了外壳。', (ctx) =>
  lineHitsOf(ctx, 'S69', (record) => record.rel.startsWith('src/') && !/\.test\.(ts|tsx)$/.test(record.rel) && !record.rel.includes('__tests__/'), (text) =>
    ADAPTER_PACKAGE.test(text)
      ? [`外壳点名了具体适配器包：${text.slice(0, 80)}`, '默认集合走 package.json 的 workbench.adapterSet；代码只认 AdapterSet 协议（测试夹具不算）。']
      : undefined,
  ),
);

const ADAPTER_ID_BRANCH = /adapters?\.id\s*[=!]==?\s*['"`]|['"`](?:opencli|chrome-mcp)['"`]\s*[=!]==?\s*(?:adapters?\.id|runtime)/;

const shellBranchesOnRuntimeId = ruleOf('structure', 'L2', 'S72', '外壳不许按适配器 id 分支', '换不换得动适配器，看的是能力（RuntimeCapabilities），不是 id。编排面里出现 `adapters.id === "…"` 或拿 id 做相等比较，就是又把具体实现写回了选择逻辑。', (ctx) =>
  lineHitsOf(ctx, 'S72', (record) => orchestrationOf(record.rel) && !skipsRuntimeScan(record.rel), (text) =>
    ADAPTER_ID_BRANCH.test(text)
      ? [`外壳按适配器 id 分支：${text.slice(0, 80)}`, '改查 runtime.capabilities(ctx)；id 只许用于日志与 health 展示。']
      : undefined,
  ),
);

const ADAPTER_IMPORT = /from\s+['"]@dsh-workbench\/(?:adapters-default|adapter-[a-z0-9-]+)\b/;

const shellTestsUseFakeSet = ruleOf('structure', 'L2', 'S70', '外壳的测试（含测试基建）也不许 import 适配器包', '外壳只认协议：要适配器行为就用 shared/testing 的 fakeAdapterSet 或就地按端口写 double；适配器内部逻辑的测试归它自己那个包。', (ctx) =>
  lineHitsOf(ctx, 'S70', (record) => /\.test\.(ts|tsx)$/.test(record.rel) || record.rel.includes('__tests__/') || record.rel === 'vitest.setup.ts', (text) =>
    ADAPTER_IMPORT.test(text)
      ? [`测试直接用了真实现：${text.slice(0, 80)}`, '换成 shared/testing 的假适配器集合；这一步做完，协议缺什么会立刻现形。']
      : undefined,
  ),
);

const SIZE_PROPS = /^(min|max)-(width|height)$|^flex-basis$|^inset(-(block|inline))?(-(start|end))?$|^(row|column)-gap$/;
const SIZE_UNITS = ['px', 'rem', 'em'];
const DECLARATION = /([{;])\s*([a-zA-Z-]+)\s*:\s*([^;{}]*)/g;

const sizeFamilyHasNoLiterals = ruleOf('design', 'L2', 'D31', '尺寸族字面量也要走刻度', 'min/max-宽高、flex-basis、inset、row/column-gap 与 D12 认的那批同类：值写成 var(令牌)，先在 tokens/scale.css 里有名字。', (ctx) => {
  const allow = (ctx.config.params?.valueWhitelists ?? []).find((item) => item.rule === 'D12')?.allow ?? [];
  const findings = [];
  for (const record of ctx.records) {
    if (record.kind !== 'css') continue;
    const text = ctx.sourceOf(record.rel);
    if (text === undefined) continue;
    for (const match of text.matchAll(DECLARATION)) {
      const prop = match[2];
      if (!SIZE_PROPS.test(prop)) continue;
      for (const token of numericTokens(match[3], SIZE_UNITS)) {
        if (token === '0' || allow.includes(token)) continue;
        findings.push(findingOf('D31', record.rel, text.slice(0, match.index).split('\n').length, undefined, `${prop}: ${token} 不在尺寸刻度里`, '先写进 src/shared/styles/tokens/scale.css，再 var() 引用；dsh 有对应令牌的用 dsh 的'));
      }
    }
  }
  return findings;
});

const shellNamesNoRuntime = {
  id: 'S74',
  title: '外壳的文案里不点名运行时（话与命令面都跟着适配器走）',
  level: 'L3',
  domain: 'copy',
  severity: 'error',
  run(ctx) {
    const findings = [];
    for (const record of ctx.records) {
      if (record.rel.includes('__tests__/') || /-mock\.tsx?$/.test(record.rel)) continue;
      const source = ctx.sourceOf(record.rel);
      if (source === undefined) continue;
      const lines = source.split('\n');
      for (let index = 0; index < lines.length; index += 1) {
        if (!/['"`][^'"`]*opencli[^'"`]*['"`]/i.test(lines[index])) continue;
        findings.push(findingOf('S74', record.rel, index + 1, undefined, `外壳的文案里点名了运行时：${lines[index].trim().slice(0, 80)}`, '文案走 RuntimeProfile.terms / diagnose / bridge，命令走 runtime.commandSurface；协议字段名另计。'));
      }
    }
    return findings;
  },
};

export const unitRules = [
  shellOnlyFaces,
  suitesAreIsolated,
  manifestIsPure,
  bothFacesRegistered,
  shellHasNoPlatform,
  shellHasNoSuiteId,
  suitesOwnTheirFolder,
  shellHasNoRuntimeImpl,
  shellNamesNoAdapter,
  shellBranchesOnRuntimeId,
  shellTestsUseFakeSet,
  sizeFamilyHasNoLiterals,
  shellNamesNoRuntime,
];
