import type { ModuleUpdateBlock } from '@dsh-workbench/shared/contract/protocol/bundle-install';

export function installedBlockedText(block: ModuleUpdateBlock | undefined): string {
  if (block === undefined) return '';
  const required = Object.values(block.requirements ?? {})[0];
  return required === undefined ? '' : ` · 要求工作台 ${required}，当前 ${block.runtimeVersion ?? ''}`;
}
