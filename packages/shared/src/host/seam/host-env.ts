import { envTextOf, overlayEnvOf } from '../platform/integration/env-policy.js';

export function hostEnvOf(
  env: Readonly<Record<string, string | undefined>> | undefined,
): Record<string, string | undefined> {
  return overlayEnvOf(process.env, env);
}

export function definedEnvOf(
  env: Readonly<Record<string, string | undefined>> | undefined,
): Record<string, string> {
  return envTextOf(env ?? {});
}
