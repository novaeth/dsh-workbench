export function pluginListInvocation(
  command: string,
  quote: (value: string) => string = (value) => value,
): string {
  return `${quote(command)} plugin list -f json`;
}
