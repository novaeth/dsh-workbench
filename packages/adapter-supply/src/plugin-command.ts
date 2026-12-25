export function pluginListInvocation(
  command: string,
  quote: (value: string) => string = (value) => value,
): string {
  return `${quote(command)} plugin list -f json`;
}

export function listInvocation(
  command: string,
  options: {
    readonly catalog?: boolean | undefined;
    readonly quote?: ((value: string) => string) | undefined;
  } = {},
): string {
  const quote = options.quote ?? ((value: string) => value);
  return `${quote(command)} list${options.catalog === true ? ' --catalog' : ''} -f json`;
}
