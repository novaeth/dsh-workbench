import { productEnvOf, unitEnvOf, type ProductEnvInput, type UnitEnvInput } from '../runtime/env-policy.js';

export type SeamEnvInput = ProductEnvInput;

export type SeamUnitEnvInput = UnitEnvInput;


export function seamProductEnv(input: SeamEnvInput): Record<string, string> {
  return productEnvOf(input);
}


export function seamUnitEnv(input: SeamUnitEnvInput): Record<string, string> {
  return unitEnvOf(input);
}
