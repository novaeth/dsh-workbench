import { pkg, read, walk } from '../lib.mjs';

const DIY_DESCRIPTOR_FILES = [
  'src/modules/panels/model/diy/diy-tools.ts',
  'src/modules/panels/model/diy/diy-build.ts',
  'src/modules/panels/model/diy/diy-gate.ts',
  'src/modules/panels/model/diy/diy-publish.ts',
  'src/modules/panels/model/diy/diy-surface.ts',
  'src/modules/panels/model/diy/diy-spec.ts',
  'src/modules/panels/model/diy/diy-logs.ts',
  'src/modules/panels/model/diy-browser/diy-browser-tools.ts',
];

const diyToolsSource = () =>
  ['src/modules/panels/model/diy/diy-tools.ts', 'src/modules/panels/model/diy/diy-units.ts']
    .map((rel) => read(pkg(rel)))
    .join('\n');

const sourcesOf = () => ({
  tools: diyToolsSource(),
  index: read(pkg('src/modules/panels/index.ts')),
  wiring: [
    read(pkg('src/modules/panels/index.ts')),
    read(pkg('src/modules/panels/model/diy-wiring.ts')),
    read(pkg('src/modules/panels/model/tools-wiring.ts')),
  ].join('\n'),
  unit: read(pkg('src/modules/panels/unit.ts')),
  toolbox: read(pkg('src/modules/panels/model/tools/toolbox.ts')),
  surface: read(pkg('src/modules/panels/model/tools/tool-surface.ts')),
});

const subpackWired = (toolbox) =>
  ['DIY_FLOW_TOOLS', 'DIY_PROBE_TOOLS', 'DIY_BUILD_TOOLS', 'DIY_PAGE_TOOLS', 'DIY_DEBUG_TOOLS', 'DIY_RECORD_TOOLS'].every(
    (name) => toolbox.includes(name),
  );

const blockOf = (unit, name) => {
  const actual = name === 'DIY_PAGE_TOOLS' ? 'PAGE_TOOLS' : name;
  const from = unit.indexOf(`const ${actual} = [`);
  return from === -1 ? '' : unit.slice(from, unit.indexOf('] as const', from));
};

const namesOf = (block) =>
  new Set([...block.matchAll(/\b([A-Z][A-Z0-9_]*_TOOL)\b/g)].map((one) => one[1]));

export const checks = [
  {
    title: '★ DIY 那一跳不新造安装实现（只走 provision 装 + prefs 打开两条已有写通道）',
    run(_ctx, report) {
      const diyHop = read(pkg('scripts/diy-workshop.mjs'));
      const shellsOut = /child_process|execFileSync|\bspawn\(|pnpm (add|install)/.test(diyHop);
      report(
        '★ DIY 那一跳不新造安装实现（只走 provision 装 + prefs 打开两条已有写通道）',
        diyHop.includes("post('/provision'") && diyHop.includes("post('/prefs/panels'") && !shellsOut,
        shellsOut ? '它自己开始装东西了' : '',
      );
    },
  },
  {
    title: '★ DIY 那一跳是窄门工具：只装本工作区里的模块（不接任意路径），装完顺手在会话的工作区上板',
    run(_ctx, report) {
      const { tools, unit, surface } = sourcesOf();
      const oldWrappers = [
        'registerDiyTools',
        'registerSurfaceTool',
        'registerSpecTool',
        'registerLogTools',
        'registerBuildTool',
        'registerGateTool',
        'registerPublishTool',
        'registerBrowserTools',
        'registerDebugTools',
        'registerRecordTools',
      ];
      const familyFiles = [
        'src/modules/panels/model/tools/tool-surface.ts',
        'src/modules/panels/model/diy/diy-tools.ts',
        'src/modules/panels/model/diy/diy-surface.ts',
        'src/modules/panels/model/diy/diy-spec.ts',
        'src/modules/panels/model/diy/diy-logs.ts',
        'src/modules/panels/model/diy/diy-build.ts',
        'src/modules/panels/model/diy/diy-gate.ts',
        'src/modules/panels/model/diy/diy-publish.ts',
        'src/modules/panels/model/diy-browser/diy-browser-tools.ts',
        'src/modules/panels/model/diy-browser/diy-debug-tools.ts',
        'src/modules/panels/model/diy-record/diy-record-tools.ts',
      ];
      const staleWrappers = oldWrappers.filter((name) =>
        familyFiles.some((rel) => read(pkg(rel)).includes(name)),
      );
      const surfaceKept =
        surface.includes('PANELS_TOOL_SURFACE') &&
        surface.includes('registerPanelsToolSurface(') &&
        staleWrappers.length === 0;
      const doorKept =
        tools.includes('insideRoot(root, found.dir)') &&
        tools.includes('modulesIn(root') &&
        !/args\.(?:path|spec)\b/.test(tools);
      report(
        '★ DIY 那一跳是窄门工具：只装本工作区里的模块（不接任意路径），装完顺手在会话的工作区上板',
        doorKept &&
          tools.includes('market.installBundle(found.dir') &&
          tools.includes('showOrReason(panels, found.unit, root)') &&
          unit.includes('DIY_TOOL') &&
          surface.includes('PANELS_TOOL_SURFACE') &&
          surface.includes('registerPanelsToolSurface(') &&
          staleWrappers.length === 0,
        doorKept
          ? staleWrappers.length === 0
            ? surfaceKept
              ? ''
              : '统一家族 surface 表没接上（工具注册不再由 tool-surface 的单一表驱动）'
            : `旧的家族注册包装还在：${staleWrappers.join('、')}`
          : '它开始接调用方给的路径了 / 窄门守卫或上板那一步没了',
      );
    },
  },
  {
    title: '★ 那一跳是幂等的：装过就不再装（同名重装只会得到"要重启"，而那一支连重载都不做）',
    run(_ctx, report) {
      const tools = diyToolsSource();
      report(
        '★ 那一跳是幂等的：装过就不再装（同名重装只会得到"要重启"，而那一支连重载都不做）',
        tools.includes('if (found.installed)') && tools.includes('alreadyInstalled: true'),
        '少了这一支，agent 每轮都会再装一遍，用户就会看到"要重启"',
      );
    },
  },
  {
    title: '★ DIY 那一族收在六个 DIY 子包里：开包才进上下文，调到时还有一道自己的落点闸',
    run(_ctx, report) {

      const { tools, wiring, toolbox, surface } = sourcesOf();
      const visibility =
        subpackWired(toolbox) &&
        surface.includes("family: 'toolbox'") &&
        surface.includes('descriptors: toolboxToolDescriptors') &&
        wiring.includes('toolbox.deniedTools(') &&
        wiring.includes('registerPanelsToolSurface(');
      const door = tools.includes('workspaceOf(ctx, exec)') && tools.includes('throw new Error');
      report(
        '★ DIY 那一族收在六个 DIY 子包里：开包才进上下文，调到时还有一道自己的落点闸',
        visibility && door,
        !visibility
          ? 'DIY 那些工具没被六个 DIY 子包收着（或收窄没走 toolbox.deniedTools）⇒ 没开包的会话也会看到 DIY 那一族'
          : '执行期那道闸没了：没有落点也照发命令',
      );
    },
  },
  {
    title: '★ 窄门工具的审批与事实都接上了（DIY 整族显式 allow；装的那把仍认领事实）',
    run(_ctx, report) {

      const approvalPolicy = read(pkg('src/modules/panels/model/approval/approval-policy.ts'));
      const descriptor = read(pkg('src/modules/panels/model/tools/tool-descriptor.ts'));
      const buildSource = read(pkg('src/modules/panels/model/diy/diy-build.ts'));
      const sharedAllow = buildSource.includes('export function unitToolOf') && buildSource.includes("kind: 'allow'");
      const diyApprovals = DIY_DESCRIPTOR_FILES.every((rel) => {
        const source = read(pkg(rel));
        if (rel.endsWith('diy-publish.ts')) {
          return source.includes('approval') && source.includes('publishVerdictFor');
        }
        if (source.includes('approval') && source.includes("kind: 'allow'")) return true;
        return sharedAllow && source.includes('unitToolOf<');
      });
      report(
        '★ 窄门工具的审批与事实都接上了（DIY 整族显式 allow；装的那把仍认领事实）',
        approvalPolicy.includes('compilePanelsApprovalPolicy') &&
          descriptor.includes('descriptor.precheck') &&
          descriptor.includes('descriptor.approval') &&
          diyApprovals &&
          read(pkg('src/modules/panels/model/unit/handoff.ts')).includes('DIY_INSTALL_TOOL'),
        'DIY 族没显式 allow（会被外壳按"写工具没认领"当场拒），或装那把不再认领事实了',
      );
    },
  },
  {
    title: '★ DIY 那一族一起被收走（两份清单里逐个列着，收窄时一个都不能漏；六个子包并集完整）',
    run(_ctx, report) {
      const unit = read(pkg('src/modules/panels/unit.ts'));
      const constants = [...unit.matchAll(/export const (DIY_[A-Z_]+)_TOOL = '(workbench_diy_[a-z_]+)'/g)];
      const listed = new Set([...unit.matchAll(/^\s+(DIY_[A-Z_]+)_TOOL,$/gm)].map((one) => one[1]));
      const names = new Set(constants.map((one) => one[2]));
      const missing = constants.filter((one) => !listed.has(one[1]));

      const browserSource = read(pkg('src/modules/panels/model/diy-browser/diy-browser-tools.ts'));
      const namesFrom = browserSource.indexOf('export const BROWSER_TOOL_ROWS');
      const namesTo = browserSource.indexOf('\n};', namesFrom);
      const rows = [...browserSource.slice(namesFrom, namesTo).matchAll(/tool:\s*(DIY_[A-Z_]+_TOOL)\b/g)].map(
        (one) => one[1],
      );
      const family = new Set(
        ['DIY_TOOLS', 'PAGE_TOOLS', 'DIY_FLOW_FAMILY', 'DIY_PROBE_FAMILY', 'DIY_BUILD_FAMILY', 'DIY_LOGS_FAMILY'].flatMap(
          (name) => [...namesOf(blockOf(unit, name))],
        ),
      );
      const browserMissing = rows.filter((one) => !family.has(one));
      const REMOVED = [
        'DIY_LOOK_TOOL',
        'DIY_SELECT_TOOL',
        'DIY_RELOAD_TOOL',
        'DIY_VIEWPORT_TOOL',
        'DIY_NET_WATCH_TOOL',
        'DIY_NET_READ_TOOL',
        'DIY_NET_STOP_TOOL',
      ];
      const stale = REMOVED.filter((one) => unit.includes(one));

      const toolbox = read(pkg('src/modules/panels/model/tools/toolbox.ts'));
      const inPack = subpackWired(toolbox);
      const wrong =
        missing.length > 0
          ? `没进清单的：${missing.map((one) => one[2]).join('、')}`
          : browserMissing.length > 0
            ? `枚举表里有、DIY_TOOLS 里没有：${browserMissing.join('、')}`
            : stale.length > 0
              ? `被删的七把还在：${stale.join('、')}`
              : !inPack
                ? '六个 DIY 子包没接上（或漏了流程 / 数据源 / 建 / 页面 / 调试 / 录制某一族）'
                : '';
      report(
        '★ DIY 那一族一起被收走（两份清单里逐个列着，收窄时一个都不能漏；浏览器那 14 把对着枚举表核）',
        names.size >= 32 &&
          rows.length === 14 &&
          new Set(rows).size === 14 &&
          inPack &&
          missing.length === 0 &&
          browserMissing.length === 0 &&
          stale.length === 0,
        wrong === '' ? `DIY 工具 ${String(names.size)} 把（枚举表 ${String(rows.length)} 把）` : wrong,
      );
    },
  },
  {
    title: '★ 六个 DIY 子包恰好覆盖整族：每把工具只在一个包，借来的按表分配',
    run(_ctx, report) {
      const unit = read(pkg('src/modules/panels/unit.ts'));
      const subpacks = [
        'DIY_FLOW_TOOLS',
        'DIY_PROBE_TOOLS',
        'DIY_BUILD_TOOLS',
        'DIY_PAGE_TOOLS',
        'DIY_DEBUG_TOOLS',
        'DIY_RECORD_TOOLS',
      ];
      const familyOf = {
        DIY_FLOW_TOOLS: 'DIY_FLOW_FAMILY',
        DIY_PROBE_TOOLS: 'DIY_PROBE_FAMILY',
        DIY_BUILD_TOOLS: 'DIY_BUILD_FAMILY',
        DIY_PAGE_TOOLS: 'PAGE_TOOLS',
      };
      const owner = new Map();
      const duplicates = [];
      for (const name of subpacks) {
        const members = namesOf(blockOf(unit, name));
        const family = familyOf[name];
        if (family !== undefined) for (const tool of namesOf(blockOf(unit, family))) members.add(tool);
        for (const tool of members) {
          if (owner.has(tool)) duplicates.push(`${tool} 在 ${owner.get(tool)} 与 ${name}`);
          else owner.set(tool, name);
        }
      }
      const family = new Set(
        [
          'DIY_TOOLS',
          'PAGE_TOOLS',
          'DIY_FLOW_FAMILY',
          'DIY_PROBE_FAMILY',
          'DIY_BUILD_FAMILY',
          'DIY_LOGS_FAMILY',
          'DIY_DEBUG_TOOLS',
          'DIY_RECORD_TOOLS',
          'DIY_BORROWED_TOOLS',
        ].flatMap((name) => [...namesOf(blockOf(unit, name))]),
      );
      const missing = [...family].filter((one) => !owner.has(one));
      const extra = [...owner.keys()].filter((one) => !family.has(one));
      const wrong =
        duplicates.length > 0
          ? duplicates.join('；')
          : missing.length > 0
            ? `没进任何子包：${missing.join('、')}`
            : extra.length > 0
              ? `不在 DIY 整族里：${extra.join('、')}`
              : '';
      report(
        '★ 六个 DIY 子包恰好覆盖整族：每把工具只在一个包，借来的按表分配',
        wrong === '',
        wrong === '' ? `${String(owner.size)} 把，六个包各管一段` : wrong,
      );
    },
  },
  {
    title: '★ 没有调试约定 ⇒ 看 / 动 / 网络 / 日志整族当场拒（拒之前一条命令都不发；别人也不许自己开一条路碰屏）',
    run(_ctx, report) {

      const page = read(pkg('src/modules/panels/model/diy-browser/diy-page.ts'));
      const gateSource = read(pkg('src/modules/panels/model/diy-browser/diy-page-gate.ts'));
      const pre = page.slice(
        page.indexOf('const facts ='),
        page.indexOf('const handshake = await readyPageOf'),
      );
      const gate =
        gateSource.includes('requirePact !== false') &&
        gateSource.includes('held === null') &&
        gateSource.includes('missingPactText') &&
        pre.includes('pageGateOf(facts)') &&
        pre.includes('before.verdict');
      const door = pkg('src/modules/panels/model/diy-browser/diy-debug-tools.ts');
      const bypass = walk(pkg('src/modules/panels/model'))
        .filter((one) => !one.endsWith('.test.ts'))
        .filter((one) => one !== door && read(one).includes('requirePact: false'));

      const familySource = read(pkg('src/modules/panels/model/diy-browser/diy-browser-tools.ts'));
      const readLineGuarded =
        familySource.includes('BROWSER_READ_SESSION') &&
        !familySource.includes("raw['session']") &&
        !familySource.includes('BROWSER_SCREEN_SESSION');

      const index = [
        read(pkg('src/modules/panels/index.ts')),
        read(pkg('src/modules/panels/model/diy-wiring.ts')),
      ].join('\n');
      const cleanupWired =
        index.includes('withObserverCleanup(createDebugStore()') &&
        read(pkg('src/modules/panels/model/diy-browser/diy-observers.ts')).includes('stopLiveCapture') &&
        read(pkg('src/modules/panels/model/diy-browser/diy-observers.ts')).includes('settle');
      const wrong =
        bypass.length > 0
          ? `这些文件自己绕过了那道闸：${bypass.map((one) => one.replace(`${pkg('src/modules/panels/model')}/`, '')).join('、')}`
          : !gate
            ? 'pageAt 里要么没有"无约定即拒"，要么它排在握手之后（没点头就已经碰了屏）'
            : !readLineGuarded
              ? '只读线档要么没认 BROWSER_READ_SESSION、要么收了调用方给的会话名、要么提了屏那条会话 —— 那都是绕开这道闸的路'
              : !cleanupWired
                ? '收工没收观察：`panels/index.ts` 里 provide 的必须是包过 `withObserverCleanup` 的那份 store'
                : '';
      report(
        '★ 没有调试约定 ⇒ 看 / 动 / 网络 / 日志整族当场拒（拒之前一条命令都不发；别人也不许自己开一条路碰屏；收工顺手收观察）',
        gate && bypass.length === 0 && readLineGuarded && cleanupWired,
        wrong,
      );
    },
  },
  {
    title: '★ 录制交接只碰自己那一扇窗，且收工收干净（ADR-0064）',
    run(_ctx, report) {

      const unit = read(pkg('src/modules/panels/unit.ts'));
      const record = read(pkg('src/modules/panels/model/diy-record/diy-record.ts'));
      const recordApproval = [
        read(pkg('src/modules/panels/model/diy-record/diy-record-tools.ts')),
        read(pkg('src/modules/panels/model/diy-record/diy-record-prepare-tool.ts')),
      ].join('\n');
      const index = [
        read(pkg('src/modules/panels/index.ts')),
        read(pkg('src/modules/panels/model/diy-wiring.ts')),
      ].join('\n');
      const surface = read(pkg('src/modules/panels/model/tools/tool-surface.ts'));
      const writes = blockOf(unit, 'WRITE_TOOLS');
      const reads = blockOf(unit, 'READ_TOOLS');
      const wrong = !writes.includes('DIY_RECORD_PREPARE_TOOL')
        ? 'prepare 不在写侧（那就没有审批那一拍，开窗不用点头）'
        : !reads.includes('DIY_RECORD_READ_TOOL') || !reads.includes('DIY_RECORD_STOP_TOOL')
          ? 'read / stop 不在读侧（读一次也要点头了）'
          : !recordApproval.includes('approval: recordPrepareApproval')
            ? '录制工具的 descriptor 里没有 prepare 的问句（写工具没认领 = 当场 deny，这把工具等于没有）'
            : /BROWSER_SCREEN_SESSION|BROWSER_READ_SESSION/.test(record)
              ? '录制那一族碰了别的会话名（它只能碰 workbench-rec）'
              : !record.includes('stopLiveCapture') || !record.includes('releaseRecord')
                ? '收工没收干净：停捕获与收标签都要走 releaseRecord'
                : !index.includes('DIY_RECORD_SERVICE') ||
                    !index.includes('diyRecordRoutes(record)') ||
                    !surface.includes("family: 'record'") ||
                    !surface.includes('descriptors: recordToolDescriptors')
                  ? '这一族没在宿主接线里接上（服务 / 路由 / 工具三处）'
                  : '';
      report(
        '★ 录制交接只碰自己那一扇窗，且收工收干净（ADR-0064）',
        wrong === '',
        wrong === '' ? 'prepare 在写侧 · read/stop 在读侧 · 只碰 workbench-rec · 收工停捕获 + 收标签 · 三处接线都在' : wrong,
      );
    },
  },
  {
    title: '★ 工具链版本下限只有一处：文案跟着 RELEASE_CONTRACT 走，不另写字面版本',
    run(_ctx, report) {
      const files = walk(pkg('src')).filter((file) => /\.(ts|tsx)$/.test(file));
      const offenders = files.filter((file) => {
        const text = read(file);
        if (!text.includes('module-tools')) return false;
        if (/module-tools[^\n`]*\^\d/.test(text)) return true;
        return /module-tools@>=?\d/.test(text) && !text.includes('RELEASE_CONTRACT');
      });
      report(
        '★ 工具链版本下限只有一处：文案跟着 RELEASE_CONTRACT 走，不另写字面版本',
        offenders.length === 0 && read(pkg('src/shared/api/host/diy-recon/diy-surface.ts')).includes('RELEASE_CONTRACT.minimumToolchain'),
        offenders.length === 0 ? '' : `这些文件自己写了版本：${offenders.map((one) => one.replace(pkg(''), '')).join('、')}`,
      );
    },
  },
];
