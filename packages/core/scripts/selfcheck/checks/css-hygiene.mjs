import { existsSync, readdirSync } from 'node:fs';
import { basename, dirname, join, relative, resolve } from 'node:path';
import { memberJsDocOf } from '../public-types.mjs';
import { commentViolationsOf } from '../../../../module-tools/src/support/comments.mjs';
import {
  classNamesIn,
  cssRootOf,
  customPropertiesIn,
  varReferencesIn,
} from '../../../../module-tools/src/build/css-facts.mjs';
import {
  animationNamesOf,
  globalClassNamesOf,
  injectedBracesOf,
  injectedModuleCssOf,
  injectedUndefinedVarsOf,
  moduleClassNamesOf,
  sessionRowPinnedOf,
  shellClassOwnersOf,
  sourcePickerLayoutOf,
  styleSheetCeilingsOf,
  tokenLedgerDeadOf,
  tokenLedgerUnresolvedOf,
} from '../css-hygiene-rules.mjs';
import { cardVocabularyOf, postChannelOwnersOf, seedIsolationOf, wbHooksOf } from '../shell-conventions-rules.mjs';
import {
  handRolledButtonStylesOf,
  handRolledButtonsOf,
  handRolledIconsOf,
  registryCloseTimingOf,
  sharedHandRolledButtonsOf,
  stateDotImportsOf,
} from '../dsh-primitives-rules.mjs';
import {
  allSourceCss,
  appHostSource,
  allowsJsDoc,
  pkg,
  publicSurfaceFiles,
  read,
  REPO,
  SHARED_SRC,
  SRC,
  walk,
  walkCode,
} from '../lib.mjs';

const ZERO_COMMENT_TITLE = '★ 全仓代码零注释（只有公开入口成员的 JSDoc 与指令例外；CSS 一格都不许）';
const SURFACE_TITLE = '★ 注释豁免面就是公开面（shared 三个入口 + kit 的来源文件；内部文件不放行）';

const injectedCss = (injectedStyles) => injectedStyles.map((el) => el.textContent ?? '').join('\n');
const injectedCssOf = (ctx) => injectedCss(ctx.injectedStyles);

const isCodeFile = (name) => /\.(ts|tsx)$/.test(name) && !/\.test\.tsx?$/.test(name);
const cssFilesIn = (dir) => walk(dir, { match: (name) => name.endsWith('.css') });
const shellSheets = () => [...cssFilesIn(pkg('src/shared/styles')), ...cssFilesIn(join(SHARED_SRC, 'components'))];
const sheetsOf = () => shellSheets().map((file) => ({ name: basename(file), text: read(file) }));

const readAllUnder = (dir, pick) => walk(dir, { withTests: true, match: pick });
const codeFilesWithText = () =>
  walk(SRC, { match: isCodeFile }).map((file) => ({ text: read(file), where: relative(SRC, file) }));
const codeSources = () =>
  walk(SRC, { match: isCodeFile }).map((file) => ({ where: relative(SRC, file), text: read(file) }));

const shellOwnerInputOf = () => {
  const roots = [SRC, SHARED_SRC].filter((dir) => existsSync(dir));
  const files = roots.flatMap((dir) => walk(dir, { match: (name) => /\.(tsx|ts)$/.test(name) }));
  const sheets = ['board.css', 'sidebar.css', 'sidebar-app.css']
    .filter((sheet) => existsSync(pkg(`src/shared/styles/${sheet}`)))
    .map((sheet) => ({
      name: sheet,
      text: read(pkg(`src/shared/styles/${sheet}`)),
    }));
  const sources = files.map((file) => ({ name: relative(REPO, file), text: read(file) }));
  return { sheets, sources };
};

const styleSheetTexts = () =>
  Object.fromEntries(
    ['rightbar.css', 'sidebar.css', 'sidebar-app.css'].map((name) => {
      const file = pkg(`src/shared/styles/${name}`);
      return [name, existsSync(file) ? read(file) : undefined];
    }),
  );

const moduleCssInputOf = (ctx) => ({
  injectedCss: injectedCss(ctx.injectedStyles),
  moduleCssCount: walk(SRC, { withTests: true, match: (name) => name.endsWith('.module.css') }).length,
});

const moduleClassNameEntries = () => {
  const entries = [];
  for (const file of walk(SRC, { match: (name) => name.endsWith('.tsx') })) {
    const text = read(file);
    const imported = /import\s+styles\s+from\s+'([^']+\.module\.css)'/.exec(text);
    if (imported === null) continue;
    const cssPath = resolve(dirname(file), imported[1]);
    const defined = existsSync(cssPath) ? classNamesIn(cssRootOf(read(cssPath))) : new Set();
    const used = [...new Set([...text.matchAll(/styles\.([a-zA-Z][a-zA-Z0-9]*)/g)].map((m) => m[1]))];
    entries.push({ file: basename(file), defined, used });
  }
  return entries;
};

const globalClassNameInputOf = (ctx) => ({
  defined: classNamesIn(cssRootOf(injectedCss(ctx.injectedStyles))),
  sources: walk(SRC, { match: (name) => name.endsWith('.tsx') }).map((file) => ({
    name: basename(file),
    text: read(file),
  })),
});

const moduleCssSources = () =>
  walk(SRC, { withTests: true, match: (name) => name.endsWith('.module.css') }).map((file) => ({
    name: basename(file),
    text: read(file),
  }));

const postChannelSource = () => `${appHostSource()}\n${read(pkg('src/shared/api/host/host/post-channels.ts'))}`;

const seedIsolationInput = () => ({
  seed: read(pkg('scripts/seed-profile.sh')),
  patchDocument: read(join(SHARED_SRC, 'host/patch/patch-document.ts')),
  isolationExists: existsSync(pkg('profile/isolation.patch.yml')),
});

const declaredClassesOf = (ctx) => classNamesIn(cssRootOf(injectedCss(ctx.injectedStyles)));
const CTX_INPUTS = new Set([injectedCssOf, moduleCssInputOf, globalClassNameInputOf, declaredClassesOf]);
const sessionSource = () => read(pkg('src/app/layouts/market/add/add-module-session.ts'));

const sharedCodeSources = () => {
  const sharedComponents = join(SHARED_SRC, 'components');
  return walk(sharedComponents, { match: isCodeFile }).map((file) => ({
    where: relative(sharedComponents, file),
    text: read(file),
  }));
};

const sessionRowCss = () => read(join(SRC, 'app/layouts/sidebar/session/SessionRow.module.css'));

const tokenLedger = () => {
  const packagesDir = join(REPO, 'packages');
  const tokenFiles = [
    pkg('src/shared/styles/tokens.css'),
    ...readAllUnder(pkg('src/shared/styles/tokens'), (n) => n.endsWith('.css')),
  ];
  const defined = new Set();
  for (const file of tokenFiles) {
    for (const name of customPropertiesIn(cssRootOf(read(file)))) {
      if (/^--wb-[a-z0-9-]+$/.test(name)) defined.add(name);
    }
  }
  const used = new Set();
  const unresolved = [];
  for (const entry of readdirSync(packagesDir, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue;
    const srcDir = join(packagesDir, entry.name, 'src');
    if (!existsSync(srcDir)) continue;
    for (const file of readAllUnder(srcDir, (n) => /\.(css|ts|tsx)$/.test(n))) {
      const text = read(file);
      const names = file.endsWith('.css')
        ? [...varReferencesIn(cssRootOf(text))].filter((name) => name.startsWith('--wb-'))
        : [...text.matchAll(/var\(\s*(--wb-[a-z0-9-]+)/g)].map((hit) => hit[1]);
      for (const name of names) used.add(name);

      if (tokenFiles.includes(file)) continue;
      for (const name of names) {
        if (!defined.has(name)) unresolved.push(`${relative(REPO, file)}:${name}`);
      }
    }
  }
  return { defined, used, unresolved };
};

const outcomeCheckOf = (title, rule, input, reportName) => ({
  title,
  needs: CTX_INPUTS.has(input) ? ['injectedStyles'] : [],
  run(ctx, report) {
    const outcome = rule(input(ctx));
    report(reportName ?? title, outcome.passed, outcome.detail);
  },
});

const checksOf = (rows) => rows.map(([title, rule, input, reportName]) => outcomeCheckOf(title, rule, input, reportName));

export const checks = [
  ...checksOf([
    ['注入的样式花括号配平（CSS 语法没有别的守卫）', injectedBracesOf, injectedCssOf],
    ['★ 样式里的 --wb-* 变量都用前定义过（用了没定义 = 整条声明失效）', injectedUndefinedVarsOf, injectedCssOf],
    ['★ 外壳全局样式表里每个类都有组件拥有它（新词汇落进组件样式表，§18.44）', shellClassOwnersOf, shellOwnerInputOf],
    [
      '★ 全局样式表只许减不许增（rightbar / sidebar / sidebar-app 的顶层规则块数，ADR-0029）',
      styleSheetCeilingsOf,
      styleSheetTexts,
    ],
    [
      '★ 组件样式（*.module.css）进了注入的那份样式（占位串已替换、哈希类名在）',
      injectedModuleCssOf,
      moduleCssInputOf,
      '★ 组件样式（*.module.css）进了交给 renderer 的那份样式（哈希类名在）',
    ],
    [
      '★ CSS Modules 的类名都对得上（styles.X 在它 import 的 *.module.css 里有定义）',
      moduleClassNamesOf,
      moduleClassNameEntries,
    ],
    [
      '★ 全局类名都对得上（className 里的 wb-* 在那份注入的样式里有定义）',
      globalClassNamesOf,
      globalClassNameInputOf,
    ],
    [
      '★ 组件样式里的动画名都在同一份 .module.css 里定义（借全局 @keyframes = 静默不转）',
      animationNamesOf,
      moduleCssSources,
    ],
  ]),
  {
    title: ZERO_COMMENT_TITLE,
    run(_ctx, report) {
      const bad = [];
      for (const file of walkCode()) {
        const rel = relative(REPO, file).split('\\').join('/');
        for (const line of commentViolationsOf(read(file), {
          css: file.endsWith('.css'),
          allowJsDoc: allowsJsDoc(rel),
          memberJsDoc: memberJsDocOf(rel),
        })) {
          bad.push(`${rel}:${line}`);
        }
      }
      report(
        ZERO_COMMENT_TITLE,
        bad.length === 0,
        bad.length === 0 ? '0 处' : `${bad.length} 处：${bad.slice(0, 5).join('、')}`,
      );
    },
  },
  {
    title: SURFACE_TITLE,
    run(_ctx, report) {
      const allowed = publicSurfaceFiles();
      const mustAllow = [
        'packages/shared/src/contract/unit.ts',
        'packages/shared/src/host/data/data-root.ts',
        'packages/shared/src/testing/declaration.ts',
        'packages/core/src/shared/hooks/data/use-api-resource.ts',
        'packages/core/src/shared/components/Tip.tsx',
        'packages/core/src/shared/hooks/data/resource-view.ts',
        'packages/core/src/shared/api/context-chips.ts',
      ];
      const mustDeny = [
        'packages/shared/src/lib/react.ts',
        'packages/core/src/shared/hooks/runtime/use-capabilities.ts',
        'packages/core/src/shared/components/PanelFoot.tsx',
        'packages/core/src/shared/api/diy.ts',
        'packages/core/src/app/client.tsx',
      ];
      const bad = [
        ...mustAllow.filter((rel) => !allowed.has(rel)).map((rel) => `${rel} 该放行却不在公开面里`),
        ...mustDeny.filter((rel) => allowed.has(rel)).map((rel) => `${rel} 不是公开面却在豁免名单里`),
      ];
      report(
        SURFACE_TITLE,
        bad.length === 0,
        bad.length === 0 ? `${String(allowed.size)} 个公开文件` : bad.join('；'),
      );
    },
  },
  ...checksOf([
    [
      '★ 写完通道的每个前缀只有一个注册处（两个注册处会把后面的 provision 挤掉）',
      postChannelOwnersOf,
      postChannelSource,
    ],
    [
      '★ seed 不再往 profile 追加数据隔离层（会话 / 项目 / 附件跟 web 共用数据根）',
      seedIsolationOf,
      seedIsolationInput,
    ],
    [
      '★ 模块卡片词汇还在（外壳的样式表里：board.css 或组件自己的，别当死规则删）',
      cardVocabularyOf,
      sheetsOf,
    ],
    [
      '★ 模块的意图钩子（data-wb-*）不进外壳样式表（要更宽用契约类 wb-cardBleed；在册的只许减）',
      wbHooksOf,
      sheetsOf,
    ],
    ['★ 令牌账（跨包）：引用的 --wb-* 都有定义', tokenLedgerUnresolvedOf, tokenLedger],
    ['★ 令牌账（跨包）：定义的 --wb-* 都有人用', tokenLedgerDeadOf, tokenLedger],
    ['★ 不再手搓按钮（用 dsh 的 Button；手搓类回来说明又长了一份）', handRolledButtonsOf, codeFilesWithText],
    [
      '★ 不再手搓图标（用 dsh 的 Icon*Regular；只剩 IconBrandMark / IconBrandMarkColor / IconModuleMark / IconModules / IconNpm / IconPanelScreen / IconConversation / IconCommand / IconEnv 是我们的）',
      handRolledIconsOf,
      codeFilesWithText,
    ],
    ['★ 状态点用 dsh 的 StateDot（dsh 的插件页也是这么用的）', stateDotImportsOf, codeSources],
    ['★ 手搓按钮连样式也不留（CSS 里也没有这些类了）', handRolledButtonStylesOf, declaredClassesOf],
    ['★ 选源选项排版照 dsh（常用项横排、自定义项竖排 → 输入框拉满宽）', sourcePickerLayoutOf, allSourceCss],
    ['★ 选源面板的关闭时机照 dsh（选中不关；开始检查才关）', registryCloseTimingOf, sessionSource],
    ['★ shared 的哑组件里也不再有手搓按钮', sharedHandRolledButtonsOf, sharedCodeSources],
    ['★ 会话行不被压缩（滚动 flex 列里的行必须 flex: none）', sessionRowPinnedOf, sessionRowCss],
  ]),
];
