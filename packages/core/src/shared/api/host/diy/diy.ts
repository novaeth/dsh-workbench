import type { DshHostContext } from '@dsh-workbench/shared/host-internal/base';
import { workshopDir } from '@dsh-workbench/shared/host-internal/data';

export function workshopPathOf(_ctx: DshHostContext): string | null {
  try {
    return workshopDir();
  } catch {
    return null;
  }
}
