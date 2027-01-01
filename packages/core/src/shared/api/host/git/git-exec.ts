export function withoutAskpassNoise(text: string): string {
  return text
    .split('\n')
    .filter((line) => !/unable to read askpass response/i.test(line))
    .join('\n')
    .trim();
}
