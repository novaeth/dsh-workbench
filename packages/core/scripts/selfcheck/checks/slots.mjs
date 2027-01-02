import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { dshHomeOf, profilesRootOf, workbenchRootOf } from '@dsh-workbench/shared/host-internal/data';
import { check, read, pkg, slotsSource, SRC } from '../lib.mjs';

function childrenCheck(title, test) {
  return check(title, (ctx, report) => report(title, test(ctx.children), ctx.children.join(',')), {
    needs: ['children'],
  });
}

function installedDshBundle(packageName) {
  const roots = [
    join(dirname(dirname(process.execPath)), 'lib', 'node_modules'),
    join(dirname(dirname(process.execPath)), 'node_modules'),
  ];
  for (const base of [profilesRootOf(), workbenchRootOf(), join(dshHomeOf(), 'workbench')]) {
    if (!existsSync(base)) continue;
    for (const entry of readdirSync(base, { withFileTypes: true })) {
      if (entry.isDirectory()) roots.push(join(base, entry.name, 'node_modules'));
    }
  }
  const tails = [
    join('@deepseek-ai', 'dsh', 'node_modules', '@deepseek-ai', packageName, 'lib', 'client.js'),
    join('@deepseek-ai', packageName, 'lib', 'client.js'),
  ];
  for (const root of roots) {
    for (const tail of tails) {
      const candidate = join(root, tail);
      if (existsSync(candidate)) return candidate;
    }
  }
  return undefined;
}

const sources = {
  panelCss: (injectedStyles) => injectedStyles[0]?.textContent ?? '',
  rightbar: () => read(pkg('src/app/layouts/rightbar/shell/Rightbar.tsx')),
  panelModule: () => read(pkg('src/app/layouts/rightbar/shell/Rightbar.module.css')),
};

export const checks = [
  check('★ 发布图里没有夹具（发布入口的可达图里不许出现 dev/ 与夹具模块；夹具只在开发构建里注入）', (ctx, report) => {

      const srcRoot = pathToFileURL(`${SRC}/`);
      const root = fileURLToPath(srcRoot);
      const rel = (url) => fileURLToPath(url).slice(root.length);

      const resolveSpec = (spec, from) => {
        if (spec.startsWith('@/')) return new URL(spec.slice(2), srcRoot);
        if (spec.startsWith('.')) return new URL(spec, from);
        return null;
      };
      const resolve = (spec, from) => {
        const base = resolveSpec(spec, from);
        if (base === null) return null;
        for (const candidate of [
          base,
          new URL(`${base.href}.ts`),
          new URL(`${base.href}.tsx`),
          new URL(`${base.href}/index.ts`),
          new URL(`${base.href}/index.tsx`),
        ]) {
          if (existsSync(candidate)) return candidate;
        }
        return null;
      };

      const files = [];
      const walkSrc = (dir, prefix = '') => {
        for (const entry of readdirSync(dir, { withFileTypes: true })) {
          if (entry.isDirectory()) {
            if (entry.name !== '__tests__') walkSrc(new URL(`${entry.name}/`, dir), `${prefix}${entry.name}/`);
            continue;
          }
          if (/\.(ts|tsx)$/.test(entry.name) && !/\.test\.tsx?$/.test(entry.name)) {
            files.push({ path: `${prefix}${entry.name}`, url: new URL(entry.name, dir) });
          }
        }
      };
      walkSrc(srcRoot);

      const edges = new Map();
      for (const file of files) {
        const text = read(file.url).replace(/import\s+type\s+[^;]+;/g, '');
        const targets = [];
        for (const match of text.matchAll(/(?:from|import)\s+'([^']+)'/g)) {
          const target = resolve(match[1], file.url);
          if (target !== null) targets.push(rel(target));
        }
        edges.set(file.path, targets);
      }

      const fixturePath = (path) =>
        path.startsWith('dev/') ||
        /(?:^|\/)(?:[^/]*-mock|[^/]*fixture[^/]*|kit-preview[^/]*)\.tsx?$/.test(path);

      const seen = new Set(['app/client.tsx']);
      const queue = ['app/client.tsx'];
      const reachable = [];
      while (queue.length > 0) {
        const here = queue.shift();
        for (const next of edges.get(here) ?? []) {
          if (seen.has(next)) continue;
          seen.add(next);
          if (fixturePath(next)) reachable.push(next);
          queue.push(next);
        }
      }
      report(
        '★ 发布图里没有夹具（发布入口的可达图里不许出现 dev/ 与夹具模块；夹具只在开发构建里注入）',
        reachable.length === 0,
        reachable.join('、'),
      );
    }),
  check('★ 审批明细座位注册了（priority < 0：single 座位同秩注册会抛）', async (ctx, report) => {

      const started = Date.now();
      while (
        ctx.registrations.every((entry) => entry.options.name !== 'sidebar') &&
        Date.now() - started < 1600
      ) {
        await new Promise((resolve) => {
          setTimeout(resolve, 50);
        });
      }

      const { registrations } = ctx;
      ctx.sidebar = registrations.find((r) => r.options.name === 'sidebar');
      ctx.rightbar = registrations.find((r) => r.options.name === 'rightbar');
      ctx.corner = registrations.find((r) => r.options.name === 'conversation.session.header.corner');
      ctx.marketEntry = registrations.find(
        (r) => r.options.name === 'sidebar.panellist' && r.options.id === 'workbench-market',
      );
      ctx.marketPage = registrations.find(
        (r) => r.options.name === 'main' && r.options.key === 'workbench-market',
      );
      ctx.heroSeat = registrations.find((r) => r.options.name === 'conversation.hero.workspace');

      const approval = registrations.find((entry) => entry.options.name === 'conversation.approval.detail');
      const rank = approval?.options.priority;
      report(
        '★ 审批明细座位注册了（priority < 0：single 座位同秩注册会抛）',
        typeof rank === 'number' && rank < 0,
        approval === undefined ? '没注册' : `priority=${String(rank)}`,
      );
    }, { needs: ['registrations'], provides: ['sidebar', 'rightbar', 'corner', 'marketEntry', 'marketPage', 'heroSeat'] }),
  check('交出去的那份样式里有 .wb- 前缀 + board 那份 + 面板列（构建把 CSS 打进来了）', (ctx, report) => {
      const { injectedStyles } = ctx;

      report(
        '交出去的那份样式里有 .wb- 前缀 + board 那份 + 面板列（构建把 CSS 打进来了）',
        injectedStyles.length === 1 &&
          typeof injectedStyles[0]?.textContent === 'string' &&
          injectedStyles[0].textContent.includes('.wb-root') &&
          injectedStyles[0].textContent.includes('.wb-iconButton') &&
          /\._[A-Za-z][A-Za-z0-9]*_[a-z0-9]+_\d+\b/.test(injectedStyles[0].textContent) &&
          injectedStyles.some((el) => el.textContent.includes('.wb-rightbar')),
      );
    }, { needs: ['injectedStyles'] }),
  check('注册进 sidebar 槽并拿到组件，locale 命名空间是 workbench', (ctx, report) => {
      const { sidebar } = ctx;

      report(
        '注册进 sidebar 槽并拿到组件，locale 命名空间是 workbench',
        sidebar !== undefined &&
          typeof sidebar?.component === 'function' &&
          sidebar?.options.locale === 'workbench',
      );
    }, { needs: ['sidebar'] }),
  check('★ 自定义左栏的会话「更多」开的是 dsh 的共享上下文菜单（自己开 Menu 就是空菜单）', (_ctx, report) => {
      const clientEntry = read(pkg('src/app/client.tsx'));
      const shell = slotsSource();
      const controller = read(pkg('src/app/layouts/sidebar/sidebar-controller.ts'));
      const sessionRow = read(pkg('src/app/layouts/sidebar/session/SessionRow.tsx'));
      const rides = shell.includes('createSidebarController(ctx, workspaceSnapshots)') &&
        shell.includes('inject: () => ({ sidebar })') &&
        clientEntry.includes("'contextMenus'") &&
        controller.includes("ctx.get('contextMenus')") &&
        controller.includes('useSessionMenuTarget:') &&
        controller.includes('useSessionMenuOpener:');
      const opens = sessionRow.includes("renderFactorySlot('contextMenu.button', {") &&
        sessionRow.includes('target: menuTarget');
      const ownMenu = /<Menu\b/.test(sessionRow);
      const why = ownMenu
        ? '自定义左栏又自己开了 Menu —— 0.2.2 起会话菜单项不在槽里，点开只会是空菜单'
        : !rides
          ? '左栏控制器没接 contextMenus（createSidebarController）'
          : !opens
            ? 'SessionRow 的 ⋯ 没走官方 contextMenu.button 工厂'
            : '⋯ → renderFactorySlot(contextMenu.button, kind: session)';
      report(
        '★ 自定义左栏的会话「更多」开的是 dsh 的共享上下文菜单（自己开 Menu 就是空菜单）',
        rides && opens && !ownMenu,
        why,
      );
    }),
  check('★ 会话行的右键 / Shift+F10 走同一把共享菜单（行上铺 dsh 标准道具 useContextMenu 的 getTriggerProps）', (_ctx, report) => {
      const sessionRow = read(pkg('src/app/layouts/sidebar/session/SessionRow.tsx'));
      const chrome = read(pkg('src/app/layouts/sidebar/session/SessionRowChrome.tsx'));
      const sidebar = read(pkg('src/app/layouts/sidebar/Sidebar.tsx'));
      const bound = sessionRow.includes('menuTrigger.getTriggerProps(') &&
        sessionRow.includes('const menuTrigger = useContextMenu()') &&
        chrome.includes('{...triggerProps}');
      const threaded = sidebar.includes('useContextMenu: DshUseContextMenu');
      const inert = /\bonContextMenu=/.test(sessionRow) || /\bonContextMenu=/.test(chrome);
      const why = [
        inert && '行上自己写了 onContextMenu —— 右键那一条该归 dsh 的手势绑定',
        !threaded && 'SidebarProps 没声明 useContextMenu（标准道具传不下去）',
        !bound && '行没铺 getTriggerProps',
      ].filter(Boolean)[0] ?? '行 → getTriggerProps(kind: session)';
      report(
        '★ 会话行的右键 / Shift+F10 走同一把共享菜单（行上铺 dsh 标准道具 useContextMenu 的 getTriggerProps）',
        bound && threaded && !inert,
        why,
      );
    }),
  check('★ 自定义左栏不碰 dsh 自己声明的 session 菜单槽（0.2.2 起 ui-workspace 的 context menu adapter owns it：既不声明，也不 renderSlot）', sessionMenuItemSlot),
  check('一共就注册这十五个槽名，十六条注册（多一条都要想清楚为什么）', (ctx, report) => {
      const { registrations } = ctx;

      report(
        '一共就注册这十五个槽名，十六条注册（多一条都要想清楚为什么）',
        [...new Set(registrations.map((r) => r.options.name))].sort().join(',') ===
          [
            'conversation.input.dock',
            'conversation.session.header.corner',
            'rightbar',
            'sidebar',
            'sidebar.footer.action',
            'sidebar.panel.icon',
            'sidebar.panellist',
            'sidebar.session.row.hover',
            'sidebar.session.row.leading',
            'main',
            'conversation.approval.detail',
            'settings.section',
            'settings.section.icon',
            'shell.leading',
            'sidebar.panel.trailing',
          ]
            .sort()
            .join(',') &&
          registrations.length === 16,
        registrations
          .map((r) => `${r.options.name}${r.options.id === undefined ? '' : `#${r.options.id}`}`)
          .join('、'),
      );
    }, { needs: ['registrations'] }),
  check('★ 工作台任务入口跟调试那条共用 dsh 的底栏槽位（会话列表档位只切会话，不带走工作台状态行）', (ctx, report) => {
      const { registrations } = ctx;
      const footer = registrations.filter((entry) => entry.options.name === 'sidebar.footer.action');
      report(
        '★ 工作台任务入口跟调试那条共用 dsh 的底栏槽位（会话列表档位只切会话，不带走工作台状态行）',
        footer.some((entry) => entry.options.id === 'workbench-long-task') &&
          footer.some((entry) => entry.options.id === 'workbench-debug'),
        footer.map((entry) => String(entry.options.id)).join('、'),
      );
    }, { needs: ['registrations'] }),
  check('市场注册了左栏入口与主区页面，且 key 同值', (ctx, report) => {
      const { marketEntry, marketPage } = ctx;

      report(
        '市场注册了左栏入口与主区页面，且 key 同值',
        marketEntry !== undefined &&
          marketPage !== undefined &&
          marketPage.options.key === marketEntry.options.id,
        String(marketPage?.options.key),
      );
    }, { needs: ['marketEntry', 'marketPage'] }),
  check('★ 没有注册 conversation.hero.workspace（遮蔽会做出空菜单）', (ctx, report) => {
      const { heroSeat } = ctx;

      report('★ 没有注册 conversation.hero.workspace（遮蔽会做出空菜单）', heroSeat === undefined);
    }, { needs: ['heroSeat'] }),
  check('★ 两条贴 dsh 的样式规则都在：工作区钮只在自定义档藏、官方底栏能换行', (ctx, report) => {
      const text = ctx.injectedStyles[0]?.textContent;
      const rules = ['html:has(.wb-root) button[class$=_workspace]', '[class$=_footerActions]'];
      const missing = typeof text === 'string' ? rules.filter((rule) => !text.includes(rule)) : rules;
      report(
        '★ 两条贴 dsh 的样式规则都在：工作区钮只在自定义档藏、官方底栏能换行',
        missing.length === 0,
        missing.join('、') || '两条都在',
      );
    }, { needs: ['injectedStyles'] }),
  check('★ 我们摸的两个 dsh 类名在已装的 dsh 里都还在（工作区钮 / 底栏；dsh 一改当场红）', (ctx, report) => {
      const probes = [
        ['dsh-client-ui-conversation', '工作区钮', /\.[-A-Za-z0-9_]+_workspace\{/],
        ['dsh-client-ui-sidebar', '底栏', /\.[-A-Za-z0-9_]+_footerActions\{/],
      ];
      const lines = [];
      let ok = true;
      for (const [packageName, label, pattern] of probes) {
        const bundle = installedDshBundle(packageName);
        if (bundle === undefined) {
          lines.push(`${label}：不适用`);
          continue;
        }
        const hit = pattern.test(readFileSync(bundle, 'utf8'));
        if (!hit) ok = false;
        lines.push(`${label} ${hit ? '在' : '不在'}`);
      }
      report('★ 我们摸的两个 dsh 类名在已装的 dsh 里都还在（工作区钮 / 底栏；dsh 一改当场红）', ok, lines.join(' · '));
    }),
  check('重新声明了这十个座位（session.menu.item 归 dsh 的 workspace 声明）', (ctx, report) => {
      const { sidebar } = ctx;
      const children = Object.keys(sidebar?.options.children ?? {});
      ctx.children = children;

      const SEATS = [
        'sidebar.brand.mark',
        'sidebar.brand.name',
        'sidebar.toggle.badge',
        'sidebar.panellist.actions',
        'sidebar.settings',
        'sidebar.footer.action',
        'sidebar.workspaces.session.row.action',
        'sidebar.session.row.leading',
        'sidebar.session.row.trailing',
        'sidebar.session.row.hover',
      ];
      report(
        '重新声明了这十个座位（session.menu.item 归 dsh 的 workspace 声明）',
        SEATS.every((seat) => children.includes(seat)),
        SEATS.filter((seat) => !children.includes(seat)).join('、') || children.join(','),
      );
    }, { needs: ['sidebar'], provides: ['children'] }),
  check('★ 面板图标工厂挂在左栏里并拥有 sidebar.panellist（「更多」菜单靠它取未固定入口的图标）', (ctx, report) => {
      const factory = ctx.registrations.find((r) => r.options.name === 'sidebar.panel.icon');
      const factoryChildren = Object.keys(factory?.options.children ?? {});
      const panelListSource = read(pkg('src/app/layouts/sidebar/panel/PanelNav.tsx'));
      const rendered = panelListSource.includes("renderFactorySlot('sidebar.panel.icon'");
      report(
        '★ 面板图标工厂挂在左栏里并拥有 sidebar.panellist（「更多」菜单靠它取未固定入口的图标）',
        factory !== undefined && factoryChildren.includes('sidebar.panellist') && rendered,
        factory === undefined
          ? '没注册 sidebar.panel.icon'
          : `children=${factoryChildren.join(',')} · 行里渲染=${rendered}`,
      );
    }, { needs: ['registrations'] }),
  childrenCheck('★ 刻意不声明 sidebar.workspaces（自带会话区因此不会挂载）', (children) => !children.includes('sidebar.workspaces')),
  childrenCheck('★ 声明了 sidebar.session.row.hover 就必须真渲染它', (children) =>
    children.includes('sidebar.session.row.hover') &&
    read(pkg('src/app/layouts/sidebar/session/SessionRowChrome.tsx')).includes("renderSlot('sidebar.session.row.hover'"),
  ),
  childrenCheck('★ 声明了 sidebar.session.row.trailing 就必须真渲染它', (children) =>
    children.includes('sidebar.session.row.trailing') &&
    read(pkg('src/app/layouts/sidebar/session/SessionRow.tsx')).includes("renderSlot('sidebar.session.row.trailing'"),
  ),
  childrenCheck('★ 声明了 sidebar.panellist.actions 就必须真渲染它（官方的「更多」菜单靠它）', (children) =>
    !children.includes('sidebar.panellist.actions') ||
    read(pkg('src/app/layouts/sidebar/panel/PanelNav.tsx')).includes("renderSlot('sidebar.panellist.actions'"),
  ),
  check('左栏 inject 交出侧栏控制器（四个源 + 十三个动作）', (ctx, report) => {
      const { sidebar } = ctx;

      ctx.injected =
        typeof sidebar?.options.inject === 'function' ? sidebar.options.inject() : sidebar?.options.inject;
      const controller = ctx.injected?.sidebar;
      const SIDEBAR_CAPS = [
        'useSessionMenuTarget',
        'useSessionMenuOpener',
        'useWorkspaceMenu',
        'useShortcuts',
        'listPanels',
        'hasPanelActions',
        'subscribePanels',
        'openWorkspaceMenu',
        'deleteWorkspace',
        'dismissWorkspaceDelete',
        'createWorkspace',
        'pickDirectory',
        'openSession',
        'startSession',
        'toggleSidebar',
        'selectPanel',
        'searchSessions',
      ];
      report(
        '左栏 inject 交出侧栏控制器（四个源 + 十三个动作）',
        SIDEBAR_CAPS.every((name) => typeof controller?.[name] === 'function'),
        SIDEBAR_CAPS.filter((name) => typeof controller?.[name] !== 'function').join('、') ||
          SIDEBAR_CAPS.join(','),
      );
    }, { needs: ['sidebar'], provides: ['injected'] }),
  check('rightbar 以 priority -1 遮蔽出厂 RightbarRoot、不声明子座位、拿到了组件', (ctx, report) => {
      const { rightbar } = ctx;

      report(
        'rightbar 以 priority -1 遮蔽出厂 RightbarRoot、不声明子座位、拿到了组件',
        rightbar !== undefined &&
          rightbar?.options.priority === -1 &&
          rightbar?.options.children === undefined &&
          typeof rightbar?.component === 'function',
        `priority=${String(rightbar?.options.priority)}`,
      );
    }, { needs: ['rightbar'] }),
  check('rightbar inject 只交 controller，且带齐挂载动作与状态读取', (ctx, report) => {
      const { rightbar } = ctx;
      const controller = rightbar?.options.inject?.()?.rightbar;
      const RIGHTBAR_CAPS = ['applyRightbar', 'releaseRightbar', 'openMarket', 'buildModule', 'dispose'];
      const STORE_CAPS = ['getSnapshot', 'setExpanded', 'toggleExpanded', 'open', 'goTo', 'closeDetail'];
      const missing = [
        ...RIGHTBAR_CAPS.filter((name) => typeof controller?.[name] !== 'function'),
        ...STORE_CAPS.filter((name) => typeof controller?.store?.[name] !== 'function').map((name) => `store.${name}`),
      ];
      report(
        'rightbar inject 只交 controller，且带齐挂载动作与状态读取',
        typeof controller === 'object' &&
          controller !== null &&
          missing.length === 0 &&
          Object.keys(rightbar?.options.inject?.() ?? {}).join(',') === 'rightbar',
        missing.join('、') || Object.keys(rightbar?.options.inject?.() ?? {}).join(','),
      );
    }, { needs: ['rightbar'] }),
  check('rightbar controller 交出 useRightbar 与 usePanelActive 两只 hook（主面板页看板让位）', (ctx, report) => {
      const controller = ctx.rightbar?.options.inject?.()?.rightbar;
      report(
        'rightbar controller 交出 useRightbar 与 usePanelActive 两只 hook（主面板页看板让位）',
        typeof controller?.useRightbar === 'function' && typeof controller?.usePanelActive === 'function',
      );
    }, { needs: ['rightbar'] }),
  check('★ 切列入口注册进对话头部右上角（与出厂 ExpandButton 同座位）', (ctx, report) => {
      const { corner } = ctx;
      report(
        '★ 切列入口注册进对话头部右上角（与出厂 ExpandButton 同座位）',
        corner !== undefined && corner.options.priority === -1,
        String(corner?.options.priority),
      );
    }, { needs: ['corner'] }),
  check('★ 切列入口拿到切列动作、官方那列的开合源，以及与右栏同一份状态', (ctx, report) => {
      const { corner, rightbar } = ctx;
      const cornerFace = corner?.options.inject?.();
      const controller = rightbar?.options.inject?.()?.rightbar;
      report(
        '★ 切列入口拿到切列动作、官方那列的开合源，以及与右栏同一份状态',
        typeof cornerFace?.selectColumn === 'function' &&
          typeof cornerFace?.dshColumn?.getSnapshot === 'function' &&
          typeof cornerFace?.dshColumn?.subscribe === 'function' &&
          typeof cornerFace?.useRightbar === 'function' &&
          cornerFace?.useRightbar === controller?.useRightbar,
      );
    }, { needs: ['corner', 'rightbar'] }),
  check('★ 右栏开合不做动画（帧的列表 + 出厂面板内容层一起关，我们这份连 transition 都不写）', (ctx, report) => {

      const { injectedStyles } = ctx;
      const css = sources.panelCss(injectedStyles);
      const source = sources.rightbar();
      const module = sources.panelModule();
      const zeroSlow = /--ds-transition-duration-slow:\s*0s/.test(css);
      const scoped = css.includes('[data-animating]') && css.includes('[data-sidebar-right-panel]');
      const noOwnMotion = !/transition|translateX|animation/.test(module);
      const staysMounted = !/!shown\)\s*return null/.test(source);
      report(
        '★ 右栏开合不做动画（帧的列表 + 出厂面板内容层一起关，我们这份连 transition 都不写）',
        zeroSlow && scoped && noOwnMotion && staysMounted,
        `置 0=${zeroSlow} · 两个作用域=${scoped} · 面板样式无动效=${noOwnMotion} · 收起不卸载=${staysMounted}`,
      );
    }, { needs: ['injectedStyles'] }),
  check('★ 面板列自己带层号（推开 10 / 全屏 40，照出厂的 dock 层；对话的浮条盖不住它）', (ctx, report) => {

      const source = sources.rightbar();
      const module = sources.panelModule();
      report(
        '★ 面板列自己带层号（推开 10 / 全屏 40，照出厂的 dock 层；对话的浮条盖不住它）',
        /--wb-z-10/.test(module) &&
          /--wb-z-40/.test(module) &&
          /\[data-fullscreen\]/.test(module) &&
          /data-fullscreen/.test(source),
        `10=${/--wb-z-10/.test(module)} · 40=${/--wb-z-40/.test(module)} · 全屏档=${/\[data-fullscreen\]/.test(module)}`,
      );
    }),
  check('★ 中区只注册了市场那一页（对话仍是默认页）', (ctx, report) => {

      const { registrations } = ctx;
      report(
        '★ 中区只注册了市场那一页（对话仍是默认页）',
        registrations.every((r) => r.options.name !== 'main' || r.options.key === 'workbench-market'),
        registrations.filter((r) => r.options.name === 'main').map((r) => String(r.options.key)).join('、'),
      );
    }, { needs: ['registrations'] }),
];

function sessionMenuItemSlot(_ctx, report) {
  const children = read(pkg('../shared/src/lib/sidebar-contract.ts'));
  const sessionList = read(pkg('src/app/layouts/sidebar/session/SessionList.tsx'));
  const declared = children.includes("'sidebar.workspaces.session.menu.item'");
  const rendered = sessionList.includes("renderSlot('sidebar.workspaces.session.menu.item'");
  const why = declared
    ? '自定义左栏又声明了 menu.item —— 声明期就会因 slot 重声明抛错'
    : rendered
      ? '自定义左栏在自己的 Menu 里 renderSlot(menu.item) —— dsh 0.2.2 只许声明它的 entry 渲染，会崩掉整条左栏'
      : '既不声明也不渲染';
  report(
    '★ 自定义左栏不碰 dsh 自己声明的 session 菜单槽（0.2.2 起 ui-workspace 的 context menu adapter owns it：既不声明，也不 renderSlot）',
    children !== '' && !declared && !rendered,
    why,
  );
}
