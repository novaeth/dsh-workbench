import { runSelfcheck } from '../../../module-tools/scripts/selfcheck/selfcheck-run.mjs';
import * as host from './checks/host.mjs';
import * as client from './checks/client.mjs';
import * as kitFace from './checks/kit-face.mjs';
import * as skillRefs from './checks/skill-refs.mjs';
import * as skillEntry from './checks/skill-entry.mjs';
import * as skillWeight from './checks/skill-weight.mjs';
import * as slots from './checks/slots.mjs';
import * as cssHygiene from './checks/css-hygiene.mjs';
import * as cardReporting from './checks/card-reporting.mjs';
import * as wiring from './checks/wiring.mjs';
import * as shellArtifacts from './checks/shell-artifacts.mjs';
import * as shellScripts from './checks/shell-scripts.mjs';
import * as rightbarWire from './checks/rightbar-wire.mjs';
import * as workshop from './checks/workshop.mjs';
import * as workshopWiring from './checks/workshop-wiring.mjs';
import * as diyEntry from './checks/diy-entry.mjs';
import * as diySkillCoverage from './checks/diy-skill-coverage.mjs';
import * as diyTools from './checks/diy-tools.mjs';
import * as gateChain from './checks/gate-chain.mjs';
import * as kernelShape from './checks/kernel-shape.mjs';
import * as platform from './checks/platform.mjs';
import * as deploymentCi from './checks/deployment-ci.mjs';
import * as testPathLiterals from './checks/test-path-literals.mjs';
import * as platformCi from './checks/platform-ci.mjs';
import * as marketSeam from './checks/market-seam.mjs';
import * as bootstrapSeam from './checks/bootstrap-seam.mjs';
import * as seamIntent from './checks/seam-intent.mjs';
import * as toolOutput from './checks/tool-output.mjs';
import * as faultExits from './checks/fault-exits.mjs';
import * as sidebarContract from './checks/sidebar-contract.mjs';
import * as hostState from './checks/host-state.mjs';
import * as messageOfCheck from './checks/message-of.mjs';
import * as lifecycleOwner from './checks/lifecycle-owner.mjs';
import * as timersSeam from './checks/timers-seam.mjs';
import * as logPrefix from './checks/log-prefix.mjs';
import * as conventionLiterals from './checks/convention-literals.mjs';
import * as outputTail from './checks/output-tail.mjs';
import * as valueGuards from './checks/value-guards.mjs';
import * as unusedExports from './checks/unused-exports.mjs';

const ENTRY_CHECKS = [
  host,
  client,
  kitFace,
  skillRefs,
  skillEntry,
  skillWeight,
  slots,
];

const PANEL_CHECKS = [
  cssHygiene,
  cardReporting,
  wiring,
  shellArtifacts,
  shellScripts,
  rightbarWire,
  workshop,
  workshopWiring,
  diyEntry,
  diySkillCoverage,
  diyTools,
];

const SYSTEM_CHECKS = [
  gateChain,
  kernelShape,
  platform,
  deploymentCi,
  testPathLiterals,
  platformCi,
  marketSeam,
  bootstrapSeam,
  seamIntent,
  faultExits,
  sidebarContract,
  toolOutput,
  hostState,
  messageOfCheck,
  lifecycleOwner,
  timersSeam,
  logPrefix,
  conventionLiterals,
  valueGuards,
  outputTail,
  unusedExports,
];

const MODULES = [...ENTRY_CHECKS, ...PANEL_CHECKS, ...SYSTEM_CHECKS];

await runSelfcheck({ modules: MODULES, ctx: () => ({}), self: import.meta.url });
