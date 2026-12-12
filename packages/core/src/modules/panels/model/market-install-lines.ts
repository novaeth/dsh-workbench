import { profilePnpmCommand, quoteShellArg } from '@dsh-workbench/shared/host';

export function moduleInstallLine(options: {
  readonly spec: string;
  readonly profileDir: string;
  readonly registry?: string | undefined;
}): string {
  const pnpm = profilePnpmCommand(options.profileDir);
  const prefix = [pnpm.command, ...pnpm.args].map(quoteShellArg).join(' ');
  const store = pnpm.storeDir === undefined ? '' : ` --store-dir ${quoteShellArg(pnpm.storeDir)}`;
  const registry = options.registry === undefined ? '' : ` --registry ${quoteShellArg(options.registry)}`;
  return `${prefix} add --dir ${quoteShellArg(options.profileDir)} ${quoteShellArg(options.spec)} --save-exact${store}${registry}`;
}

export function profileInstallLine(profileDir: string): string {
  const pnpm = profilePnpmCommand(profileDir);
  const prefix = [pnpm.command, ...pnpm.args].map(quoteShellArg).join(' ');
  const store = pnpm.storeDir === undefined ? '' : ` --store-dir ${quoteShellArg(pnpm.storeDir)}`;
  return `${prefix} install --frozen-lockfile --dir ${quoteShellArg(profileDir)}${store}`;
}
