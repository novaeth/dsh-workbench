import { promptlessGitEnvOf, promptlessProcessEnvOf } from '@dsh-workbench/shared/host-internal/platform';

export function gitNoPromptEnv(): Readonly<Record<string, string>> {
  return promptlessGitEnvOf();
}

export function gitNoPromptProcessEnv(): Readonly<Record<string, string>> {
  return promptlessProcessEnvOf(process.env);
}

export function withoutAskpassNoise(text: string): string {
  return text
    .split('\n')
    .filter((line) => !/unable to read askpass response/i.test(line))
    .join('\n')
    .trim();
}
