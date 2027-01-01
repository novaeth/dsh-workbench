import type { HandoffValue } from '@dsh-workbench/shared/host-internal/unit';

export type OpencliResult = HandoffValue;

export type OpencliSession = 'persistent' | 'ephemeral' | 'none';

export interface Opencli {
  json(
    args: readonly string[],
    options?: { key?: string; workdir?: string; session?: OpencliSession },
  ): Promise<OpencliResult>;
}
