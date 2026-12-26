function flagsOfArgs(args) {
  return Array.isArray(args) ? args.map(String) : [];
}

export function createCheckContext({ only, args = [], scope } = {}) {
  const flags = flagsOfArgs(args);
  return {
    only: typeof only === 'string' && only !== '' ? only : undefined,
    args: flags,
    flags,
    scope,
  };
}

export function flagOf(context, flag) {
  const flags = Array.isArray(context?.flags) ? context.flags : [];
  const at = flags.indexOf(flag);
  if (at === -1) return undefined;
  const value = flags[at + 1];
  return value === undefined || value.startsWith('--') ? undefined : value;
}

export function isOnly(context, name) {
  return typeof name === 'string' && context?.only === name;
}
