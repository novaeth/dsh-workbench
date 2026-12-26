import type {
  AnyPanelsToolDescriptor,
  PanelsToolDescriptor,
  PanelsToolRuntimeDeps,
} from './tool-descriptor';
import { panelToolDescriptors } from './tools';
import { marketToolDescriptors } from '../market-routes/market-tools';
import { planToolDescriptors } from '../flow/plan-tool';
import { stepToolDescriptors } from '../flow/step-tool';
import { diyToolDescriptors } from '../diy/diy-tools';
import { surfaceToolDescriptors } from '../diy/diy-surface';
import { specToolDescriptors } from '../diy/diy-spec';
import { logToolDescriptors } from '../diy/diy-logs';
import { buildToolDescriptors } from '../diy/diy-build';
import { gateToolDescriptors } from '../diy/diy-gate';
import { publishToolDescriptors } from '../diy/diy-publish';
import { browserToolDescriptors } from '../diy-browser/diy-browser-tools';
import { debugToolDescriptors } from '../diy-browser/diy-debug-tools';
import { recordToolDescriptors } from '../diy-record/diy-record-tools';
import { longTaskToolDescriptors } from './long-task-tools';
import { toolboxToolDescriptors } from './toolbox-tools';
import { diagToolDescriptors } from './diag-tool';
import { logToolDescriptors as diagnoseLogToolDescriptors } from './log-tool';

function listOf<Runtime>(list: readonly PanelsToolDescriptor<Runtime>[]): readonly AnyPanelsToolDescriptor[] {
  return list as unknown as readonly AnyPanelsToolDescriptor[];
}

function boundOf<Runtime>(
  list: readonly PanelsToolDescriptor<Runtime>[],
  deps: PanelsToolRuntimeDeps,
): readonly AnyPanelsToolDescriptor[] {
  const runtime = deps as unknown as Runtime;
  return list.map((descriptor): PanelsToolDescriptor<Runtime> => ({
    ...descriptor,
    description:
      typeof descriptor.description === 'function' ? descriptor.description(runtime) : descriptor.description,
    parameters:
      typeof descriptor.parameters === 'function' ? descriptor.parameters(runtime) : descriptor.parameters,
    execute: (raw, exec) => descriptor.execute(raw, exec, runtime),
  })) as unknown as readonly AnyPanelsToolDescriptor[];
}

export function panelsToolDescriptorsOf(deps?: PanelsToolRuntimeDeps): readonly AnyPanelsToolDescriptor[] {
  const families: readonly (readonly AnyPanelsToolDescriptor[])[] = [
    listOf(panelToolDescriptors),
    listOf(marketToolDescriptors),
    listOf(planToolDescriptors),
    listOf(stepToolDescriptors),
    listOf(diyToolDescriptors),
    listOf(surfaceToolDescriptors),
    listOf(specToolDescriptors),
    listOf(logToolDescriptors),
    listOf(buildToolDescriptors),
    listOf(gateToolDescriptors),
    listOf(publishToolDescriptors),
    listOf(browserToolDescriptors),
    listOf(debugToolDescriptors),
    listOf(recordToolDescriptors),
    listOf(longTaskToolDescriptors),
    listOf(toolboxToolDescriptors),
    listOf(diagToolDescriptors),
    listOf(diagnoseLogToolDescriptors),
  ];
  if (deps === undefined) return families.flat();
  return families.flatMap((family) => boundOf(family, deps));
}
