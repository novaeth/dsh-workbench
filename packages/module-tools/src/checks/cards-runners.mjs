import { existsSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { pathToFileURL } from 'node:url';

import { manifestOf } from '../support/discover.mjs';
import { fakeDshPackage, fakeKit, fakeReact, probeClientFace } from '../support/client-face.mjs';
import { shellClientPathOf, shellKitOf, shellSchemaCardOf } from './shell-artifact.mjs';


const LANGUAGES = ['zh', 'en'];

const FORBIDDEN = [
  { token: 'undefined', pattern: /\bundefined\b/ },
  { token: 'NaN', pattern: /\bNaN\b/ },
  { token: '[object Object]', pattern: /\[object Object\]/ },
  { token: 'null', pattern: /\bnull\b/ },
];

const WORKSPACE = { path: '/tmp/repo', workspaceId: 'wb-card-probe' };

const STALE_AT = 1_700_000_000_000;

function containerStub(path, size) {
  const elementAt = (index) => containerStub(`${path}[${index}]`, size);
  const asArray = () => Array.from({ length: size }, (_unused, index) => elementAt(index));
  const scalar = size > 0 ? 1 : 0;
  const methods = {
    map: (fn) => asArray().map(fn),
    filter: (fn) => asArray().filter(fn),
    forEach: (fn) => asArray().forEach(fn),
    find: (fn) => asArray().find(fn),
    findIndex: (fn) => asArray().findIndex(fn),
    some: (fn) => asArray().some(fn),
    every: (fn) => asArray().every(fn),
    reduce: (fn, initial) => asArray().reduce(fn, initial),
    flatMap: (fn) => asArray().flatMap(fn),
    slice: (from, to) => asArray().slice(from, to),
    at: (index) => asArray().at(index),
    indexOf: (value) => asArray().indexOf(value),
    includes: (value) => asArray().includes(value),
    join: (separator) => asArray().join(separator),
    concat: (other) => asArray().concat(other),
    reverse: () => asArray().reverse(),
    sort: () => asArray(),
    keys: () => asArray().keys(),
    values: () => asArray().values(),
    entries: () => asArray().entries(),
    toArray: () => asArray(),
  };
  return new Proxy(function () {}, {
    get(_target, key) {
      if (key === 'ok') return true;
      if (key === Symbol.toPrimitive) return () => scalar;
      if (key === Symbol.iterator) return () => asArray()[Symbol.iterator]();
      if (key === 'then') return undefined;
      if (key === 'length') return size;
      if (key === 'toString' || key === 'valueOf') return () => scalar;
      if (key === 'constructor') return Object;
      if (key in methods) return methods[key];
      if (typeof key === 'symbol') return undefined;
      return containerStub(`${path}.${String(key)}`, size);
    },
    apply() {
      return containerStub(`${path}()`, size);
    },
  });
}

const SNAPSHOTS = [
  { name: 'idle', resource: { phase: 'idle' }, workspace: null },
  { name: 'loading', resource: { phase: 'loading' }, workspace: WORKSPACE },
  { name: 'ready', resource: { phase: 'ready', value: containerStub('api', 2) }, workspace: WORKSPACE },
  {
    name: 'empty（有值但容器空）',
    resource: { phase: 'ready', value: containerStub('api', 0) },
    workspace: WORKSPACE,
  },
  {
    name: 'unreadable',
    resource: { phase: 'error', error: { code: 'network', message: '宿主没有响应' } },
    workspace: WORKSPACE,
  },

  {
    name: 'loading（刷新：保留旧值）',
    resource: { phase: 'loading', value: containerStub('api', 2), at: STALE_AT },
    workspace: WORKSPACE,
  },

  {
    name: 'unreadable（能力闸：缺插件）',
    resource: { phase: 'ready', value: containerStub('api', 2) },
    workspace: WORKSPACE,
    capability: (unit) => ({
      unit,
      status: 'missing',
      needs: [
        {
          id: 'extension:demo-plugin',
          kind: 'extension',
          name: 'demo-plugin',
          status: 'missing',
          detail: '逐态探针：缺 demo-plugin',
        },
      ],
      detail: '逐态探针：缺 demo-plugin',
    }),
  },

  {
    name: 'unreadable（能力闸：缺命令）',
    resource: { phase: 'ready', value: containerStub('api', 2) },
    workspace: WORKSPACE,
    capability: (unit) => ({
      unit,
      status: 'outdated',
      needs: [
        {
          id: 'extension:demo-plugin',
          kind: 'extension',
          name: 'demo-plugin',
          status: 'outdated',
          missing: ['demo.command'],
          detail: '逐态探针：demo-plugin 装在，缺 demo.command',
          command: "'opencli' plugin update 'demo-plugin'",
        },
      ],
      detail: '逐态探针：demo-plugin 装在，缺 demo.command',
    }),
  },
];

function render(node, depth, budget) {
  if (node === null || node === undefined || typeof node === 'boolean') return 0;
  if (typeof node === 'string' || typeof node === 'number') {
    budget.texts.push(String(node));
    return 1;
  }
  if (Array.isArray(node)) {
    let count = 0;
    for (const one of node) count += render(one, depth, budget);
    return count;
  }
  if (typeof node !== 'object') {
    budget.texts.push(String(node));
    return 1;
  }
  if (budget.left <= 0) return 0;
  budget.left -= 1;
  budget.maxDepth = Math.max(budget.maxDepth, depth);
  for (const [key, value] of Object.entries(node.props ?? {})) {
    if (key === 'key' || key === 'ref') continue;
    if (typeof value === 'string') budget.texts.push(value);
    else if (typeof value === 'number' && Number.isNaN(value)) budget.texts.push('NaN');
  }
  const classes = node.props?.className;
  if (typeof classes === 'string') {
    for (const one of classes.split(/\s+/)) if (one !== '') budget.classNames.add(one);
  }
  if (typeof node.type === 'string' && node.type.startsWith('stub:')) {
    budget.stubs.add(node.type.slice('stub:'.length));
  }
  const children = [...(node.children ?? [])];
  if (typeof node.type === 'function') {
    if (depth > 40) throw new Error('组件递归超过 40 层（可能存在自引用）');
    const out = node.type({ ...(node.props ?? {}), children });
    return 1 + render(out, depth + 1, budget);
  }
  let count = 1;
  for (const child of children) count += render(child, depth, budget);
  return count;
}

function renderCountOf(tree, budget, problems, failureOf) {
  try {
    return render(tree, 0, budget);
  } catch (error) {
    const stack = (error.stack ?? '').split('\n').slice(1, 4).join(' | ');
    problems.push(failureOf(error, stack));
    return null;
  }
}

function collectedOf() {
  return {
    counts: new Map(),
    textsBySnapshot: new Map(),
    classNames: new Set(),
    stubs: new Set(),
  };
}

function recordRenderOf(collected, snapshot, count, budget) {
  collected.counts.get(snapshot.name).push(count);
  for (const one of budget.classNames) collected.classNames.add(one);
  for (const one of budget.stubs) collected.stubs.add(one);
  const bucket = collected.textsBySnapshot.get(snapshot.name) ?? [];
  bucket.push(...budget.texts);
  collected.textsBySnapshot.set(snapshot.name, bucket);
}

const PROBE_MESSAGES = {
  zh: {
    'probe.title': '探针',
    'probe.platform': '平台',
    'probe.idle': '先打开一个项目',
  'probe.metric': '指标',
    'probe.row': '一行',
    'probe.chat': '让 agent 看',
  'probe.action': '查看',
    'probe.activity': '动过',
    'probe.open': '打开',
    'probe.retry': '重试',
    'probe.settings': '设置',
    'probe.gear': '设置',
    'probe.cancel': '取消',
    'probe.save': '保存',
    'probe.saving': '保存中',
    'probe.failed': '保存失败',
    'probe.empty': '没有内容',
    'probe.env': '环境',
    'probe.dev': '开发',
  },
  en: {
    'probe.title': 'Probe',
    'probe.platform': 'Platform',
    'probe.idle': '先打开一个项目',
  'probe.metric': 'Metric',
    'probe.row': 'Row',
    'probe.chat': '让 agent 看',
  'probe.action': 'Open',
    'probe.activity': 'Moved',
    'probe.open': 'Open',
    'probe.retry': 'Retry',
    'probe.settings': 'Settings',
    'probe.gear': 'Settings',
    'probe.cancel': 'Cancel',
    'probe.save': 'Save',
    'probe.saving': 'Saving',
    'probe.failed': 'Save failed',
    'probe.empty': 'Nothing yet',
    'probe.env': 'Environment',
    'probe.dev': 'Development',
  },
};

const PROBE_LONG_TASKS = [
  {
    unit: 'probe',
    id: 'run-1',
    workspace: '/tmp/repo',
    target: 'probe-target',
    status: 'needs-login',
    step: '等待登录',
    steps: ['等待登录'],
    loginUrl: 'https://example.test/login',
  },
  {
    unit: 'probe',
    id: 'run-2',
    workspace: '/tmp/repo',
    target: 'probe-done',
    status: 'ok',
    step: '完成',
    steps: [],
  },
  {
    unit: 'probe',
    id: 'run-3',
    workspace: '/tmp/repo',
    target: 'probe-waiting',
    status: 'needs-human',
    step: '等确认',
    steps: ['等确认'],
    intervention: {
      title: '去控制台确认发布',
      hint: '发布会话仍在等待你点击「确认」',
      actions: [
        { kind: 'open-url', url: 'https://example.test/console' },
        { kind: 'copy', text: 'release-session-123' },
      ],
    },
  },
];

const PROBE_VIEW = {
  version: 1,
  titleKey: 'probe.title',
  idleKey: 'probe.idle',
  platform: { href: 'https://example.test', labelKey: 'probe.platform' },
  read: {
    route: 'probe',
    map: (payload) => {
      const size = Number(payload?.length ?? 2);
      return size === 0
        ? { phase: 'empty', hintKey: 'probe.empty' }
        : { phase: 'ready', model: { count: size } };
    },
  },
  sections: {
    metrics: () => [{ labelKey: 'probe.metric', value: '2', tone: 'ok' }],
    rows: () => [
      {
        key: 'row',
        titleKey: 'probe.row',
        meta: 'meta',
        tone: 'warn',
        href: 'https://example.test/row',
        action: { labelKey: 'probe.action', href: 'https://example.test/action' },
      },
    ],
    activity: () => [{ key: 'act', textKey: 'probe.activity', at: 'just now', tone: 'bad' }],
    longTask: () => [
      {
        id: 'run-1',
        headline: '探针长任务',
        links: [{ href: 'https://example.test/run-1', labelKey: 'probe.action' }],
      },
    ],
  },
  settings: {
    gearKey: 'probe.gear',
    titleKey: 'probe.settings',
    fields: [
      {
        kind: 'select',
        key: 'env',
        labelKey: 'probe.env',
        options: [{ value: 'dev', labelKey: 'probe.dev' }],
      },
    ],
    values: () => ({ env: 'dev' }),
    save: { route: 'probe/config', body: (values) => values },
    labels: {
      cancelKey: 'probe.cancel',
      saveKey: 'probe.save',
      savingKey: 'probe.saving',
      failedKey: 'probe.failed',
    },
  },
  actions: [
    { kind: 'open-url', labelKey: 'probe.open', href: 'https://example.test' },
    { kind: 'retry', labelKey: 'probe.retry' },
  ],
  custom: () => fakeReact().createElement('p', null, 'custom'),
};

function schemaProbeShell(modulePackages) {
  const local = join(process.cwd(), 'packages/core/client.js');
  if (existsSync(local)) return local;
  const first = modulePackages[0];
  return first === undefined ? undefined : shellClientPathOf(first.dir);
}

function runSchemaProbe(modulePackages, shellDictionaries, problems, rows, footnotes) {
  if (shellDictionaries === undefined) {
    footnotes.push('schema 卡探针跳过：取不出 @dsh-workbench/shared 的字典');
    return false;
  }
  const shellClient = schemaProbeShell(modulePackages);
  if (shellClient === undefined || !existsSync(shellClient)) {
    footnotes.push('schema 卡探针跳过：找不到工作台 client.js');
    return false;
  }

  let schemaCard;
  let kit;
  try {
    schemaCard = shellSchemaCardOf(shellClient, {
      react: fakeReact(),
      dshPackage: fakeDshPackage(),
    });
    kit = shellKitOf(shellClient, { react: fakeReact(), dshPackage: fakeDshPackage() });
  } catch (error) {
    footnotes.push(`schema 卡探针跳过：取不出工作台（${error instanceof Error ? error.message : String(error)}）`);
    return false;
  }
  if (typeof schemaCard !== 'function') {
    footnotes.push('schema 卡探针跳过：这份工作台尚未导出 schemaCard');
    return false;
  }

  const missing = [];
  const collected = collectedOf();
  const { counts, textsBySnapshot, classNames, stubs } = collected;

  for (const snapshot of SNAPSHOTS) {
    counts.set(snapshot.name, []);
    for (const language of LANGUAGES) {
      const budget = { left: 20000, maxDepth: 0, classNames: new Set(), stubs: new Set(), texts: [] };
      const t = translatorOf(language, PROBE_MESSAGES, shellDictionaries, missing, snapshot.name);
      const capability = snapshot.capability?.('probe') ?? null;
      const blocker =
        capability !== null && typeof kit?.lib?.blockerOfCapability === 'function'
          ? kit.lib.blockerOfCapability(capability, t)
          : snapshot.resource.phase === 'error' && typeof kit?.lib?.blockerOfError === 'function'
            ? kit.lib.blockerOfError(snapshot.resource.error, t)
            : undefined;
      const where = `${snapshot.name}（${language}）`;

      let tree;
      try {
        tree = schemaCard({
          unit: 'probe',
          view: PROBE_VIEW,
          state: snapshot.resource,
          refreshing: snapshot.resource.phase === 'loading',
          ...(blocker === undefined ? {} : { blocker }),
          longTasks: PROBE_LONG_TASKS,
          longTaskStopping: null,
          longTaskStopFailed: null,
          onLongTaskStop: () => {},
          onLongTaskLogin: () => {},
          world: { current: { sessionId: null, workspace: snapshot.workspace } },
          t,
          refreshToken: 0,
          onRefresh: () => {},
          onNavigate: () => {},
          onOpenMarket: () => {},
          onSummary: () => {},
        });
      } catch (error) {
        problems.push(`schema 卡: ${where} 抛出异常 —— ${error.message}`);
        continue;
      }

      const count = renderCountOf(tree, budget, problems, (error, stack) =>
        `schema 卡: ${where} 渲染时抛出异常 —— ${error.message}\n      ${stack}`,
      );
      if (count === null) continue;
      if (count <= 1) {
        problems.push(`schema 卡: ${where} 只渲染出 ${count} 个节点 —— 该状态下卡片主体未渲染`);
        continue;
      }
      recordRenderOf(collected, snapshot, count, budget);
      for (const hit of forbiddenHitsOf(budget.texts)) {
        problems.push(
          `schema 卡: ${where} 界面上出现了 ${hit.token} —— 命中的文本：${hit.text.slice(0, 120)}`,
        );
      }
    }
  }

  if (missing.length > 0) {
    const keys = [...new Set(missing.map((one) => `${one.language}:${one.key}`))];
    problems.push(`schema 卡: 探针文案缺少对应项 —— ${keys.join('、')}`);
  }
  if (!(classNames.has('wb-card') || stubs.has('Card'))) {
    problems.push('schema 卡: 探针没有套用工作台的卡片外框（wb-card / Card）');
    return true;
  }

  const per = SNAPSHOTS.map(
    (snapshot) => `${snapshot.name} ${counts.get(snapshot.name).join('/') || '—'}`,
  ).join(' · ');
  rows.push(`schema 卡: ${SNAPSHOTS.length} 态 × zh/en 均可渲染 —— ${per} 个节点`);

  const shapes = new Set(
    SNAPSHOTS.map((snapshot) => [...new Set(textsBySnapshot.get(snapshot.name) ?? [])].sort().join('\n')),
  );
  if (shapes.size === 1) {
    footnotes.push('schema 卡: 8 个快照渲染出的文本完全一致 —— 仅作线索');
  }
  return true;
}

async function shellDictionariesOf() {
  const require = createRequire(import.meta.url);
  const entry = require.resolve('@dsh-workbench/shared');
  const module = await import(pathToFileURL(join(dirname(entry), 'i18n/index.js')).href);
  return module.dictionaries;
}

function ownOf(dictionaries, language) {
  const one = dictionaries?.[language];
  return typeof one === 'object' && one !== null ? one : {};
}

function translatorOf(language, messages, shellDictionaries, missing, snapshot) {
  const own = ownOf(messages, language);
  const shell = ownOf(shellDictionaries, language);
  return (key, params) => {
    const template = typeof own[key] === 'string' ? own[key] : shell[key];
    if (typeof template !== 'string') {
      missing.push({ language, key, snapshot });
      return `\u0000missing:${key}\u0000`;
    }
    if (params === undefined || params === null) return template;
    return template.replace(/\{(\w+)\}/g, (whole, name) =>
      name in params ? String(params[name]) : whole,
    );
  };
}

function forbiddenHitsOf(texts) {
  const hits = [];
  const seen = new Set();
  for (const text of texts) {
    for (const { token, pattern } of FORBIDDEN) {
      if (!pattern.test(text)) continue;
      const key = `${token}\u0000${text}`;
      if (seen.has(key)) continue;
      seen.add(key);
      hits.push({ token, text });
    }
  }
  return hits;
}

function shellClientsOf(modulePackages) {
  const found = new Set();
  for (const pkg of modulePackages) {
    const client = shellClientPathOf(pkg.dir);
    if (client !== undefined && existsSync(client)) found.add(client);
  }
  return [...found];
}

function versionAt(dir) {
  const manifest = manifestOf(dir);
  if (manifest === undefined || manifest === null || typeof manifest !== 'object') return undefined;
  return typeof manifest.version === 'string' && manifest.version !== '' ? manifest.version : undefined;
}

function dictionaryVersionOf() {
  try {
    const require = createRequire(import.meta.url);
    return versionAt(join(dirname(require.resolve('@dsh-workbench/shared')), '..'));
  } catch {
    return undefined;
  }
}

function moduleCoreVersionOf(pkgDir) {
  try {
    const require = createRequire(join(pkgDir, 'package.json'));
    return versionAt(dirname(require.resolve('@dsh-workbench/core/package.json')));
  } catch {
    return undefined;
  }
}

function shellVersionNotes(shellClients, modulePackages, shellDictionaries) {
  if (shellDictionaries === undefined || shellClients.length === 0) return [];
  const dictionary = dictionaryVersionOf();
  const rows = shellClients.map((one) => ({ path: one, version: versionAt(dirname(one)) }));
  const notes = [
    `逐态使用的真实工作台（client.js）：${rows
      .map((one) => `${one.path}${one.version === undefined ? '' : `（core@${one.version}）`}`)
      .join('、')}`,
    ...(dictionary === undefined ? [] : [`工作台字典：@dsh-workbench/shared@${dictionary}（module-tools 自带）`]),
  ];
  const used = [...new Set(rows.map((one) => one.version).filter((one) => one !== undefined))];
  if (dictionary !== undefined && used.some((one) => one !== dictionary)) {
    notes.push(
      '两边不是同一版 —— 探针用的工作台与字典版本不一致：先升级模块仓（pnpm up @dsh-workbench/core @dsh-workbench/shared）',
    );
  }
  const moduleCores = [
    ...new Set(modulePackages.map((one) => moduleCoreVersionOf(one.dir)).filter((one) => one !== undefined)),
  ];
  if (moduleCores.length > 0 && used.length > 0 && moduleCores.some((one) => !used.includes(one))) {
    notes.push(`模块仓里装的是 core@${moduleCores.join(' / ')} —— 探针按工作台的 core@${used.join(' / ')} 判定`);
  }
  return notes;
}
export async function dictionariesOf() {
  try {
    return { dictionaries: await shellDictionariesOf(), footnote: null };
  } catch (error) {
    return {
      dictionaries: undefined,
      footnote:
        `（取不出 @dsh-workbench/shared 的字典：${error instanceof Error ? error.message : String(error)}）` +
        ' —— 逐态部分跳过（单次全桩渲染仍会运行），因为裸键名判定需要模块与工作台两份字典',
    };
  }
}

export function frameProblemOf(name, classNames, stubs) {
  if (classNames.has('wb-card') || stubs.has('Card')) return null;
  return (
    `${name}: 卡片没有套用工作台的卡片外框 —— 使用 kit.components.Card（推荐），或自行写契约类 wb-card + ` +
    `wb-cardBody；裸内容在面板中不会显示为卡片`
  );
}

export function missingKeysOf(name, missing) {
  const problems = [];
  if (missing.length === 0) return problems;
  const grouped = new Map();
  for (const one of missing) {
    const key = `${one.language}\u0000${one.key}`;
    if (!grouped.has(key)) grouped.set(key, { key: one.key, language: one.language, snapshots: [] });
    const entry = grouped.get(key);
    if (!entry.snapshots.includes(one.snapshot)) entry.snapshots.push(one.snapshot);
  }
  for (const entry of grouped.values()) {
    problems.push(
      `${name}: t('${entry.key}') 在 ${entry.language} 里缺少对应项（读取它的快照：` +
        `${entry.snapshots.join('、')}）—— 界面上会显示原始键名。` +
        '命中判定 = 模块 messages ∪ 工作台 dictionaries',
    );
  }
  return problems;
}

export function renderStatesOf({
  name,
  renderCard,
  props,
  messages,
  shellDictionaries,
  current,
  snapshots = SNAPSHOTS,
  languages = LANGUAGES,
}) {
  const problems = [];
  const missing = [];
  const collected = collectedOf();
  const { counts, textsBySnapshot, classNames, stubs } = collected;
  for (const snapshot of snapshots) {
    current.snapshot = snapshot;
    counts.set(snapshot.name, []);
    for (const language of languages) {
      const budget = { left: 20000, maxDepth: 0, classNames: new Set(), stubs: new Set(), texts: [] };
      const where = `${snapshot.name}（${language}）`;
      props.t = translatorOf(language, messages, shellDictionaries, missing, snapshot.name);
      props.world = { current: { sessionId: null, workspace: snapshot.workspace } };

      let tree;
      try {
        tree = renderCard(props);
      } catch (error) {
        problems.push(`${name}: ${where} 卡片抛出异常 —— ${error.message}`);
        continue;
      }
      if (tree === null || tree === undefined) {
        problems.push(`${name}: ${where} 卡片返回空 —— 该状态下卡片未渲染（界面上显示为空白）`);
        continue;
      }
      const count = renderCountOf(tree, budget, problems, (error, stack) =>
        `${name}: ${where} 卡片体内的组件抛出异常 —— ${error.message}\n      ${stack}`,
      );
      if (count === null) continue;
      if (count <= 1) {
        problems.push(
          `${name}: ${where} 卡片只渲染出 ${count} 个节点 —— 该状态下卡片主体未渲染（或仅剩一层占位结构）`,
        );
        continue;
      }
      recordRenderOf(collected, snapshot, count, budget);
      for (const hit of forbiddenHitsOf(budget.texts)) {
        problems.push(
          `${name}: ${where} 界面上出现了 ${hit.token} —— 该状态下卡片将其显示在文字中。` +
            `命中的文本：${hit.text.slice(0, 120)}`,
        );
      }
    }
  }
  return { problems, missing, counts, textsBySnapshot, classNames, stubs };
}

export function stubRenderOf({ name, renderCard, props, why }) {
  let tree;
  try {
    tree = renderCard(props);
  } catch (error) {
    return { problems: [`${name}: 空数据下卡片抛出异常 —— ${error.message}`], row: null, footnote: null, degraded: 0 };
  }
  if (tree === null || tree === undefined) {
    return {
      problems: [`${name}: 空数据下卡片返回空（界面上显示为空白）`],
      row: null,
      footnote: null,
      degraded: 0,
    };
  }
  const budget = { left: 20000, maxDepth: 0, classNames: new Set(), stubs: new Set(), texts: [] };
  let count;
  try {
    count = render(tree, 0, budget);
  } catch (error) {
    const where = (error.stack ?? '').split('\n').slice(1, 4).join(' | ');
    return {
      problems: [`${name}: 卡片体内的组件抛出异常 —— ${error.message}\n      ${where}`],
      row: null,
      footnote: null,
      degraded: 0,
    };
  }
  if (count <= 1) {
    return {
      problems: [`${name}: 卡片只渲染出一个节点 —— 卡片主体未渲染（或没有绘制任何内容）`],
      row: null,
      footnote: null,
      degraded: 0,
    };
  }
  const frame = frameProblemOf(name, budget.classNames, budget.stubs);
  if (frame !== null) return { problems: [frame], row: null, footnote: null, degraded: 0 };
  return {
    problems: [],
    row: `${name}: 空数据下渲染出 ${count} 个节点（最深 ${budget.maxDepth} 层）`,
    footnote: `${name}: ${why} —— 逐态渲染跳过，仅执行单次全桩渲染`,
    degraded: 1,
  };
}

export function cardModuleOf(pkg, { shellDictionaries } = {}) {
  const name = pkg.manifest.name;
  const clientFile = join(pkg.dir, 'client.js');
  const problems = [];
  const rows = [];
  const footnotes = [];
  let degraded = 0;
  const done = () => ({ problems, rows, footnotes, degraded });

  if (!existsSync(clientFile)) {
    problems.push(`${name}: 没有 client.js —— 请先运行 build`);
    return done();
  }

  const declared = pkg.manifest.dsh?.workbench?.card ?? null;
  const declaresCard = declared !== null && typeof declared === 'object';

  const shellClient = shellClientPathOf(pkg.dir);
  const hasShell = shellClient !== undefined && existsSync(shellClient);
  const current = { snapshot: SNAPSHOTS[0] };
  let realKit;
  let shellProblem;
  if (hasShell && shellDictionaries !== undefined) {
    try {
      realKit = shellKitOf(shellClient, { react: fakeReact(), dshPackage: fakeDshPackage() });
    } catch (error) {
      shellProblem = error instanceof Error ? error.message : String(error);
    }
  }

  const makeKit = () => {
    if (realKit === undefined) return fakeKit();
    const hooks = { ...(realKit.hooks ?? {}) };
    hooks.useApiResource = () => current.snapshot.resource;

    hooks.useCapabilityGate = (unit) => {
      const capability = current.snapshot.capability?.(unit) ?? null;
      return {
        capability,
        gated: capability === null || capability.status === 'ok' || capability.status === 'unchecked',
        forceProbe: () => {},
      };
    };
    return { ...realKit, hooks };
  };

  const probe = probeClientFace(clientFile, { kit: makeKit });
  const loadProblem = probe.problems.find((problem) => problem.kind === 'load');
  if (loadProblem !== undefined) {
    problems.push(`${name}: 产物无法加载 —— ${loadProblem.message}`);
    return done();
  }
  const exportProblem = probe.problems.find((problem) => problem.kind === 'export');
  if (exportProblem !== undefined) {
    problems.push(`${name}: 产物没有导出 apply（工作台无法挂载该模块）`);
    return done();
  }
  const applyProblem = probe.problems.find((problem) => problem.kind === 'apply');
  if (applyProblem !== undefined) {
    problems.push(`${name}: apply 抛出异常 —— ${applyProblem.message}`);
    return done();
  }
  const registered = probe.registered;

  const card = registered?.card;
  const view = registered?.view;
  const hasView = typeof view === 'object' && view !== null;
  const unitId = registered?.unit ?? pkg.manifest.dsh?.workbench?.unit ?? name;
  if (!declaresCard) {
    if (typeof card === 'function' || hasView) {
      problems.push(
        `${name}: 清单写的是 "card": null，产物却登记了一张卡片 / 一条 view —— 两处说法不一致：` +
          '要么把清单补成一张卡（`"card": { "order": … }`），要么把这张卡从产物里去掉',
      );
      return done();
    }
    rows.push(`${name}: 清单写的是 "card": null —— 该模块没有卡片，产物中也未登记（跳过渲染判定）`);
    return done();
  }
  if (typeof card !== 'function' && !hasView) {
    problems.push(`${name}: 清单声明了 card，但 apply 之后没有登记卡片 / view（registerUnit 未取得 card）`);
    return done();
  }

  const props = {
    world: { current: { sessionId: null, workspace: null } },
    t: (key) => key,
    refreshToken: 0,
    onRefresh: () => {},
    onNavigate: () => {},
    onOpenMarket: () => {},
    onSummary: () => {},
  };

  let schemaCard;
  if (hasView && realKit !== undefined && hasShell) {
    try {
      schemaCard = shellSchemaCardOf(shellClient, { react: fakeReact(), dshPackage: fakeDshPackage() });
    } catch (error) {
      shellProblem = error instanceof Error ? error.message : String(error);
    }
  }

  if (hasView && schemaCard === undefined) {
    const why =
      shellProblem !== undefined
        ? `取不出这份工作台的 schema 探针（${shellClient ?? '没有工作台'}）—— ${shellProblem}`
        : '这份工作台还没导出 schemaCard 探针';
    footnotes.push(`${name}: ${why} —— schema 卡逐态渲染跳过`);
    rows.push(`${name}: schema 卡没有探针，单次全桩渲染也跳过`);
    degraded += 1;
    return done();
  }

  const renderCard =
    schemaCard === undefined
      ? card
      : (p) => {
          const snapshot = current.snapshot;
          const capability = snapshot.capability?.(unitId) ?? null;
          const blocker =
            capability !== null
              ? realKit.lib.blockerOfCapability(capability, p.t)
              : snapshot.resource.phase === 'error'
                ? realKit.lib.blockerOfError(snapshot.resource.error, p.t)
                : undefined;
          return schemaCard({
            ...p,
            unit: unitId,
            view,
            state: snapshot.resource,
            refreshing: snapshot.resource.phase === 'loading',
            ...(blocker === undefined ? {} : { blocker }),
          });
        };

  if (realKit === undefined) {
    const why =
      shellProblem !== undefined
        ? `取不出这份工作台的 kit（${shellClient}）—— ${shellProblem}`
        : shellDictionaries === undefined
          ? '取不出 @dsh-workbench/shared 的字典'
          : '未安装工作台（@dsh-workbench/core）';
    const stub = stubRenderOf({ name, renderCard, props, why });
    problems.push(...stub.problems);
    if (stub.row !== null) rows.push(stub.row);
    if (stub.footnote !== null) footnotes.push(stub.footnote);
    degraded += stub.degraded;
    return done();
  }

  const rendered = renderStatesOf({
    name,
    renderCard,
    props,
    messages: registered?.messages,
    shellDictionaries,
    current,
  });
  problems.push(...rendered.problems);
  problems.push(...missingKeysOf(name, rendered.missing));
  const frame = frameProblemOf(name, rendered.classNames, rendered.stubs);
  if (frame !== null) {
    problems.push(frame);
    return done();
  }

  const per = SNAPSHOTS.map(
    (snapshot) => `${snapshot.name} ${rendered.counts.get(snapshot.name).join('/') || '—'}`,
  ).join(' · ');
  rows.push(`${name}: ${SNAPSHOTS.length} 态 × zh/en 均可渲染 —— ${per} 个节点`);

  const shapes = new Set(
    SNAPSHOTS.map((snapshot) => [...new Set(rendered.textsBySnapshot.get(snapshot.name) ?? [])].sort().join('\n')),
  );
  if (shapes.size === 1) {
    footnotes.push(
      `${name}: ${SNAPSHOTS.length} 个快照渲染出的文本完全一致 —— 不判定失败，仅作线索：其数据读取可能未使用 ` +
        'kit.hooks.useApiResource，或这张卡片本身就不随状态变化',
    );
  }
  return done();
}

export function schemaProbeOf(modulePackages, shellDictionaries) {
  const problems = [];
  const rows = [];
  const footnotes = [];
  const ran = runSchemaProbe(modulePackages, shellDictionaries, problems, rows, footnotes);
  return { ran, problems, rows, footnotes };
}

export function shellNotesOf(modulePackages, shellDictionaries) {
  const shellClients = shellDictionaries === undefined ? [] : shellClientsOf(modulePackages);
  return shellVersionNotes(shellClients, modulePackages, shellDictionaries);
}

export { SNAPSHOTS };
