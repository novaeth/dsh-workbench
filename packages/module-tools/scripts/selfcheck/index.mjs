import { runSelfcheck } from '../../../../scripts/selfcheck-run.mjs';
import { findToolchain } from './lib.mjs';
import * as golden from './checks/golden.mjs';
import * as scaffold from './checks/scaffold.mjs';
import * as cardsShape from './checks/cards-shape.mjs';
import * as kitUsage from './checks/kit-usage.mjs';
import * as primitivesFace from './checks/primitives-face.mjs';
import * as styleShape from './checks/style-shape.mjs';
import * as declaration from './checks/declaration.mjs';
import * as cardContent from './checks/card-content.mjs';
import * as cardsNegative from './checks/cards-negative.mjs';
import * as publish from './checks/publish.mjs';
import * as release from './checks/release.mjs';
import * as gateFailure from './checks/gate-failure.mjs';
import * as changelog from './checks/changelog.mjs';
import * as negativeProbe from './checks/negative-probe.mjs';
import * as archGate from './checks/arch-gate.mjs';
import * as lintGate from './checks/lint-gate.mjs';
import * as protocol from './checks/protocol.mjs';
import * as combo from './checks/combo.mjs';
import * as discover from './checks/discover.mjs';
import * as packageFilter from './checks/package-filter.mjs';
import * as approval from './checks/approval.mjs';
import * as writeTool from './checks/write-tool.mjs';
import * as runtimeShape from './checks/runtime-shape.mjs';
import * as artifacts from './checks/artifacts.mjs';
import * as meta from './checks/meta.mjs';
import * as commentGate from './checks/comment-gate.mjs';
import * as seamGate from './checks/seam-gate.mjs';
import * as recipes from './checks/recipes.mjs';
import * as sites from './checks/sites.mjs';
import * as docs from './checks/docs.mjs';
import * as migrate from './checks/migrate.mjs';
import * as marketIndex from './checks/market-index.mjs';
import * as tooltipGate from './checks/tooltip-gate.mjs';

const MODULES = [
  golden,
  scaffold,
  cardsShape,
  kitUsage,
  primitivesFace,
  styleShape,
  declaration,
  cardContent,
  cardsNegative,
  publish,
  release,
  gateFailure,
  changelog,
  negativeProbe,
  archGate,
  lintGate,
  protocol,
  combo,
  discover,
  packageFilter,
  approval,
  writeTool,
  runtimeShape,
  artifacts,
  meta,
  commentGate,
  seamGate,
  recipes,
  sites,
  docs,
  migrate,
  marketIndex,
  tooltipGate,
];


function toolchainCtx() {
  const toolchain = findToolchain();
  if (toolchain === undefined) {
    console.error('✖ 找不到一个装好依赖的模块包来借 node_modules —— 先在仓库根跑一次 pnpm install');
    process.exit(2);
  }
  return { toolchain };
}

await runSelfcheck({ modules: MODULES, ctx: toolchainCtx, self: import.meta.url });
