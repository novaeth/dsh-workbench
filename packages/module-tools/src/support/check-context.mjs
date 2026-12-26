import { parseOptions } from './options.mjs';

const CHECK_OPTIONS = { values: ['--file'] };

export function createCheckContext({ only, args = [], options } = {}) {
  const parsed = options ?? parseOptions(args, CHECK_OPTIONS);
  return {
    only: typeof only === 'string' && only !== '' ? only : undefined,
    flags: parsed.tokens,
    options: parsed,
  };
}

export function flagOf(context, flag) {
  return context?.options?.value(flag);
}

export function isOnly(context, name) {
  return typeof name === 'string' && context?.only === name;
}
