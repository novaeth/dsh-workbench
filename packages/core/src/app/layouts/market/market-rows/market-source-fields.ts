export interface ModuleSourceInput {
  readonly spec?: string | undefined;
  readonly registry?: string | undefined;
  readonly registryManaged?: boolean | undefined;
}

export interface ModuleSourceFields {
  readonly spec?: string;
  readonly registry?: string;
  readonly registryManaged?: true;
}

export function moduleSourceFields(module: ModuleSourceInput): ModuleSourceFields {
  return {
    ...(module.spec === undefined ? {} : { spec: module.spec }),
    ...(module.registry === undefined ? {} : { registry: module.registry }),
    ...(module.registryManaged === true ? { registryManaged: true as const } : {}),
  };
}
