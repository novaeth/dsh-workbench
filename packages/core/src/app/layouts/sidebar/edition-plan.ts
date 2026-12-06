import type { SidebarEdition } from '@/kernel/contract/sidebar-edition';

export interface SidebarEditionPlanInput {
  readonly preferred: SidebarEdition;
  readonly officialPresent: boolean;
}

export type SidebarEditionPlan = 'keep-official' | 'register-own' | 'wait-custom' | 'wait-official';

export function planSidebarEdition(input: SidebarEditionPlanInput): SidebarEditionPlan {
  if (input.preferred === 'custom') return input.officialPresent ? 'wait-custom' : 'register-own';
  return input.officialPresent ? 'keep-official' : 'wait-official';
}
