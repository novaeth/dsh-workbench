export class OptionError extends Error {
  constructor(flag) {
    super(`${flag} 后需要提供值`);
    this.name = 'OptionError';
    this.flag = flag;
  }
}

const isFlagToken = (token) => typeof token === 'string' && token.startsWith('--');

export function parseOptions(args, spec = {}) {
  const tokens = Array.isArray(args) ? args.map(String) : [];
  const valued = new Set(spec.values ?? []);
  const repeatable = new Set(spec.repeatable ?? []);
  const optional = new Set(spec.optional ?? []);
  const present = new Set();
  const values = new Map();
  const lists = new Map();
  const positionals = [];
  const takeRequired = (flag, at) => {
    const next = tokens[at + 1];
    if (next === undefined || isFlagToken(next)) throw new OptionError(flag);
    return next;
  };
  for (let at = 0; at < tokens.length; at += 1) {
    const token = tokens[at];
    if (valued.has(token)) {
      present.add(token);
      const value = takeRequired(token, at);
      at += 1;
      if (!values.has(token)) values.set(token, value);
      continue;
    }
    if (repeatable.has(token)) {
      present.add(token);
      const value = takeRequired(token, at);
      at += 1;
      if (!lists.has(token)) lists.set(token, []);
      lists.get(token).push(value);
      continue;
    }
    if (optional.has(token)) {
      present.add(token);
      const next = tokens[at + 1];
      if (next !== undefined && !isFlagToken(next)) {
        if (!values.has(token)) values.set(token, next);
        at += 1;
      }
      continue;
    }
    if (isFlagToken(token)) {
      present.add(token);
      continue;
    }
    positionals.push(token);
  }
  return {
    tokens,
    flags: [...present],
    positionals,
    has(flag) {
      return present.has(flag);
    },
    value(flag) {
      return values.get(flag);
    },
    values(flag) {
      return [...(lists.get(flag) ?? [])];
    },
  };
}
