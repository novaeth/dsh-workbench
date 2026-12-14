import type { Deployment } from '@dsh-workbench/shared';

export function newWorkbenchVisibleOf(deployment: Deployment): boolean {
  return deployment === 'web';
}
