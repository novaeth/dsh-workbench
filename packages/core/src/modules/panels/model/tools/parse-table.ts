import type { ParseTable } from '@dsh-workbench/shared/host-internal/unit';
import { hasPlanContent } from '../flow/plan';
import { compilePanelsParseTable } from './tool-descriptor';
import { panelsToolDescriptorsOf } from './panels-tool-descriptors';

export function panelsParseTable(): ParseTable {
  return compilePanelsParseTable(panelsToolDescriptorsOf());
}

export { hasPlanContent };
