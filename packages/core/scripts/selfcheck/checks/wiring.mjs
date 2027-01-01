import { appHostSource, pkg, read, sourceIndex, walk } from '../lib.mjs';

const HOST_EFFECT_EXCEPTIONS = new Set([
  'installLogDir',
  'installRunLogStore',
  'installToolResultEffects',
  'installedBuildTargets',
  'registerBridgeTool',
  'registerDiyPreset',
  'registerPromptSection',
  'registerPromptText',
  'registeredToolNames',
  'registeredWorkspacePathOf',
]);

const marketPanel = () => read(pkg('src/app/layouts/market/panel.tsx'));
const marketScene = () => read(pkg('src/app/layouts/market/market/market-scene.ts'));
const marketEnterProbeSource = () =>
  `${marketPanel()}\n${read(pkg('src/app/layouts/market/market/use-market-reload.ts'))}`;

function sharedSourceCheck(title, path, label) {
  return {
    title,
    run(_ctx, report) {
      const source = read(pkg(path));
      const state = source.match(/useState\(/g) ?? [];
      const shared = source.includes('useSyncExternalStore(');
      report(
        title,
        state.length === 0 && shared,
        `${label}：useState ${String(state.length)} 处 · useSyncExternalStore ${shared ? '用着' : '没在'}（结论只该有一份，读者只读它）`,
      );
    },
  };
}

export const checks = [
  {
    title: '★ 市场界面只依赖自己：market 不得反向 import rightbar（rightbar 只留 shell 与挂载）',
    run(_ctx, report) {
      const offenders = [];
      for (const file of walk(pkg('src/app/layouts/market'))) {
        if (!/\.(?:ts|tsx)$/.test(file)) continue;
        const source = read(file);
        if (/from\s+['"][^'"]*rightbar\//.test(source)) offenders.push(file.slice(file.indexOf('src/')));
      }
      report(
        '★ 市场界面只依赖自己：market 不得反向 import rightbar（rightbar 只留 shell 与挂载）',
        offenders.length === 0,
        offenders.length === 0 ? 'market 目录无反向依赖 rightbar' : `反向依赖：${offenders.join(' · ')}`,
      );
    },
  },
  {
    title: '★ 宿主 effect 导出器必须在装配根被引用（漏接 = 守卫/注册器静默不生效）',
    run(_ctx, report) {
      const host = appHostSource();
      const names = new Set();
      for (const file of walk(pkg('src/shared/api/host'))) {
        if (!file.endsWith('.ts')) continue;
        const source = read(file);
        for (const match of source.matchAll(/^\s*export\s+(?:async\s+)?(?:function|const|class)\s+((?:register|install)[A-Za-z0-9_]*)/gm)) {
          names.add(match[1]);
        }
      }
      const missing = [...names].filter((name) => !HOST_EFFECT_EXCEPTIONS.has(name) && !host.includes(name)).sort();
      report(
        '★ 宿主 effect 导出器必须在装配根被引用（漏接 = 守卫/注册器静默不生效）',
        missing.length === 0,
        missing.length === 0 ? `${names.size - HOST_EFFECT_EXCEPTIONS.size} 个注册器都在 app/host 装配根被引用` : `未接线：${missing.join(' · ')}`,
      );
    },
  },
  {
    title: '★ 卡片的 ⟳ 都要能转（refreshing → wb-spinning，两个套件同一颗按钮不许长得不一样）',
    provides: ['sources'],
    run(ctx, report) {

      ctx.sources = sourceIndex();
      const cardRefreshSites = [];
      for (const { name, source } of ctx.sources) {
        for (const line of source.split('\n')) {
          if (line.includes('wb-cardRefresh')) cardRefreshSites.push({ file: name, line: line.trim() });
        }
      }
      const silentRefreshes = cardRefreshSites.filter((site) => !site.line.includes('wb-spinning'));
      report(
        '★ 卡片的 ⟳ 都要能转（refreshing → wb-spinning，两个套件同一颗按钮不许长得不一样）',
        cardRefreshSites.length > 0 && silentRefreshes.length === 0,
        silentRefreshes.length === 0
          ? `${cardRefreshSites.length} 处都带 wb-spinning`
          : silentRefreshes.map((site) => `${site.file}: ${site.line}`).join(' · '),
      );
    },
  },
  {
    title: '★ 面板刷新凭据只许 ⟳ 自增（配置变更走事实，不许借它去刷所有卡）',
    run(ctx, report) {

      const rightbarSource = [
        read(pkg('src/app/layouts/rightbar/shell/Rightbar.tsx')),
        read(pkg('src/app/layouts/rightbar/rightbar-controller.ts')),
      ].join('\n');
      const panelTokenBumps = (rightbarSource.match(/setPanelToken\(/g) ?? []).length;
      report(
        '★ 面板刷新凭据只许 ⟳ 自增（配置变更走事实，不许借它去刷所有卡）',
        panelTokenBumps === 1,
        `Rightbar / rightbar-controller 里出现了 ${panelTokenBumps} 处 setPanelToken(（应当只有 ⟳ 那一处）`,
      );
    },
  },
  {
    title: '★ 市场页装完/卸完只重取、不强探（宿主在动作里已经强探过并回写了缓存）',
    run(ctx, report) {

      const marketOnChanged = marketPanel().match(/onChanged:\s*reload\b/g) ?? [];
      report(
        '★ 市场页装完/卸完只重取、不强探（宿主在动作里已经强探过并回写了缓存）',
        marketOnChanged.length === 1,
        `market/panel.tsx 里 onChanged: reload 出现 ${String(marketOnChanged.length)} 处（应当是 1 处）`,
      );
    },
  },
  {
    title: '★ 进市场页不强探（有结论且新鲜就一次都不探；只有"没结论 / 过旧"才后台补一次）',
    run(ctx, report) {

      const source = marketEnterProbeSource();
      const hook = read(pkg('src/app/layouts/market/market-rows/market-freshness.ts'));
      const panelModules = read(pkg('src/app/layouts/rightbar/shell/PanelModules.tsx'));
      const calls = source.match(/\buseProbeOnEnter\(/g) ?? [];
      const guarded =
        /if \(!shouldProbeOnEnter\(\{[\s\S]{0,160}?forceProbe\(\{ silent: true \}\)/.test(hook);
      const ok = calls.length === 1 && guarded && panelModules.includes('useProbeOnEnter(');
      report(
        '★ 进市场页不强探（有结论且新鲜就一次都不探；只有"没结论 / 过旧"才后台补一次）',
        ok,
        ok
          ? '两处进页补探都走 useProbeOnEnter，强探显式带 silent'
          : `进页补探接线变了（调用 ${String(calls.length)} 处 · hook=${String(guarded)} · 面板=${String(panelModules.includes('useProbeOnEnter('))}）`,
      );
    },
  },
  sharedSourceCheck(
    '★ 能力结论只有一份（读者各自 useState 存一份 = 左栏标签与市场页能互相矛盾）',
    'src/shared/hooks/runtime/use-capabilities.ts',
    'use-capabilities.ts',
  ),
  {
    title: '★ 左栏那枚徽标认模块包的新版、也认市场里的异常（入口漏带模块版本 = 模块有新版本时标签永远不亮）',
    run(ctx, report) {

      const source = marketScene();
      const snapshotReads = source.match(/useMarketSnapshot\(/g) ?? [];
      const entryHintReadsBadge = marketPanel().includes('.badge');
      report(
        '★ 左栏那枚徽标认模块包的新版、也认市场里的异常（入口漏带模块版本 = 模块有新版本时标签永远不亮）',
        snapshotReads.length === 1 && entryHintReadsBadge,
        `market-scene.ts：useMarketSnapshot ${String(snapshotReads.length)} 处 · 入口 badge ${entryHintReadsBadge ? '读着' : '没读'}（入口的徽标只该走市场端点那一处判据）`,
      );
    },
  },
  sharedSourceCheck(
    '★ 模块版本结论只有一份（读者各自 useState 存一份 = 左栏标签与市场页能互相矛盾）',
    'src/app/layouts/market/market/use-module-versions.ts',
    'use-module-versions.ts',
  ),
  {
    title: '★ 面板名单只在换工作区时清空（事实推送重读清空 = 整块板的卡都重打平台）',
    run(ctx, report) {

      const panelsSource = read(pkg('src/app/layouts/market/shared/panel-board-store.ts'));
      const panelClears = panelsSource.match(/board = null;/g) ?? [];
      const guardedClear = /if \(workspaceChanged\) \{\s*board = null;/.test(panelsSource);
      const dropCall = /shouldDropPanels\(next\.workspace, knownWorkspace\)/.test(panelsSource);
      report(
        '★ 面板名单只在换工作区时清空（事实推送重读清空 = 整块板的卡都重打平台）',
        dropCall && panelClears.length === 2 && guardedClear,
        !dropCall
          ? 'panel-board-store.ts 里没有按 shouldDropPanels 判断换工作区'
          : `${panelsSource.match(/board = null;/g)?.length ?? 0} 处清空，换工作区那处${guardedClear ? '在判断里' : '不在判断里'}（应当只有换工作区和销毁重启各清一次）`,
      );
    },
  },
  {
    title: '★ 值交接只有 agent 工具能交（路由 / 服务 / hook 里 .hand( = 面板自己的读在续命那份值）',
    needs: ['sources'],
    run(ctx, report) {

      const handSites = [];
      for (const { name, source } of ctx.sources) {
        for (const line of source.split('\n')) {
          if (line.includes('.hand(')) handSites.push({ file: name, line: line.trim() });
        }
      }
      const strayHands = handSites.filter(
        (site) => !/^modules\/[^/]+\/model\/tools/.test(site.file) && !/\.test\.tsx?$/.test(site.file),
      );
      report(
        '★ 值交接只有 agent 工具能交（路由 / 服务 / hook 里 .hand( = 面板自己的读在续命那份值）',
        handSites.length > 0 && strayHands.length === 0,
        strayHands.length > 0
          ? strayHands.map((site) => `${site.file}: ${site.line}`).join(' · ')
          : `${handSites.length} 处 hand 都在工具落点`,
      );
    },
  },
  {
    title: '★ 忙态有下限时长（卡片刷新与添加弹窗的判定态都过 useVisibleBusy 或同一套 holdBusy 下限；取数层不许过 —— 轮询的格子会常亮）',
    needs: ['sources'],
    run(ctx, report) {

      const busySites = [];
      for (const { name, source } of ctx.sources) {
        const usesHook = source.includes('useVisibleBusy(');
        const usesFloor =
          name === 'app/layouts/market/add/add-module-session.ts' &&
          source.includes('holdBusy(') &&
          source.includes('MIN_BUSY_MS') &&
          source.includes('heldWizardPhase(');
        if (usesHook || usesFloor) busySites.push(name);
      }
      const floorSites = [
        'shared/hooks/data/use-visible-busy.ts',
        'shared/hooks/unit/use-unit-board.ts',
        'app/layouts/market/market/section-check.tsx',
        'app/layouts/market/add/add-module-session.ts',
        'app/layouts/rightbar/shell/ModulesPage.tsx',
        'app/layouts/market/market-check/use-market-checks.ts',
        'app/layouts/market/market-sections/use-market-view-state.ts',
        'app/layouts/workbench-settings/items/ConfigSyncItem.tsx',
        'app/layouts/workbench-settings/items/NewWorkbenchItem.tsx',
        'app/layouts/workbench-settings/items/SidebarEditionItem.tsx',
        'app/layouts/workbench-settings/items/UpdatePrereleaseItem.tsx',
        'app/layouts/workbench-settings/items/WorkbenchToggleItem.tsx',
      ];
      const missingBusy = floorSites.filter((file) => !busySites.includes(file));
      const strayBusy = busySites.filter(
        (file) => !floorSites.includes(file) && !file.endsWith('.test.ts'),
      );
      report(
        '★ 忙态有下限时长（卡片刷新与添加弹窗的判定态都过 useVisibleBusy 或同一套 holdBusy 下限；取数层不许过 —— 轮询的格子会常亮）',
        missingBusy.length === 0 && strayBusy.length === 0,
        missingBusy.length > 0
          ? `这几处没下限：${missingBusy.join(' · ')}`
          : strayBusy.length > 0
            ? `这几处不该有：${strayBusy.join(' · ')}`
            : `${busySites.length} 处都在名单里`,
      );
    },
  },
  {
    title: '★ 每个阻断态都把 busy 交给那颗「重试」（漏一处 = 那个套件点了没反应）',
    needs: ['sources'],
    run(ctx, report) {

      const silentRetries = [];
      for (const { name, source } of ctx.sources) {
        if (!name.endsWith('.tsx') || name.endsWith('.test.tsx')) continue;
        let cursor = source.indexOf('<BlockerState');
        while (cursor !== -1) {
          const close = source.indexOf('/>', cursor);
          const element = source.slice(cursor, close === -1 ? undefined : close);
          if (!element.includes('busy=')) {
            silentRetries.push(`${name}:${source.slice(0, cursor).split('\n').length}`);
          }
          cursor = source.indexOf('<BlockerState', cursor + 1);
        }
      }
      report(
        '★ 每个阻断态都把 busy 交给那颗「重试」（漏一处 = 那个套件点了没反应）',
        silentRetries.length === 0,
        silentRetries.length > 0 ? `这几处没接：${silentRetries.join(' · ')}` : '全部接上',
      );
    },
  },
  {
    title: '★ 市场显示只有一个结果端点（页面、行、徽标、详情都从 MarketDisplayState 取，不自己判进行中）',
    run(_ctx, report) {
      const view = read(pkg('src/app/layouts/market/market-sections/use-market-view-state.ts'));
      const sceneView = read(pkg('src/app/layouts/market/market-sections/market-scene-view.tsx'));
      const scene = marketScene();
      const body = read(pkg('src/app/layouts/market/market-detail/market-body.tsx'));
      const panel = marketPanel();
      const hold = read(pkg('src/app/layouts/market/market-state/market-settle-hold.ts'));
      const projection = read(pkg('src/app/layouts/market/market-rows/market-display.ts'));
      const pageReads =
        scene.includes('useMarketDisplay(') &&
        panel.includes('<MarketSceneView') &&
        scene.includes('useMarketReadRequest(display') &&
        !view.includes('marketLandedOf(') &&
        !sceneView.includes('marketLandedOf(');
      const bodyReads =
        body.includes('display.sections') &&
        body.includes('displayState.progress') &&
        body.includes('displayState.terminal') &&
        body.includes('failureForId(display');
      const badgeReads =
        scene.includes('useMarketProjection(') &&
        scene.includes('useMarketSnapshot(') &&
        !panel.includes('marketUpdatesOf(versions.modules)');
      const hostOwnsLanding = !hold.includes('verifyMarketTarget(');
      const projectionOwned = projection.includes('export function deriveMarketDisplay(');
      const ok = pageReads && bodyReads && badgeReads && hostOwnsLanding && projectionOwned;
      report(
        '★ 市场显示只有一个结果端点（页面、行、徽标、详情都从 MarketDisplayState 取，不自己判进行中）',
        ok,
        ok
          ? '页面 · 行 · 徽标 · 落地都在一份 display 上'
          : [
              pageReads ? '' : '市场视图没走 useMarketDisplay / display.failures / readRequest 或还在自己算 landed',
              bodyReads ? '' : 'MarketBody 没从 display 取 sections / progress / terminal',
              badgeReads ? '' : '入口徽标没从快照 facts 建行',
              hostOwnsLanding ? '' : 'market-settle-hold 还在自己确认落地',
              projectionOwned ? '' : 'market-display.ts 不是投影本体',
            ].filter((one) => one !== '').join(' · '),
      );
    },
  },
  {
    title: '★ 每个套件都交"读工具惊动哪些事实"（factsOf；漏了的套件读工具永远不惊动面板）',
    needs: ['boardUnits'],
    run(ctx, report) {

      const factUnits = [...ctx.boardUnits, 'panels'];
      const withoutFacts = factUnits.filter((id) => {
        const source = read(pkg(`src/modules/${id}/index.ts`));
        return !source.includes('factsOf');
      });
      report(
        '★ 每个套件都交"读工具惊动哪些事实"（factsOf；漏了的套件读工具永远不惊动面板）',
        withoutFacts.length === 0,
        withoutFacts.length === 0 ? `${factUnits.join(' · ')} 都交了` : `没交：${withoutFacts.join(' · ')}`,
      );
    },
  },
];
