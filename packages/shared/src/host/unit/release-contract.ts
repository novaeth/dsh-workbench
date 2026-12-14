export const RELEASE_CONTRACT = { current: 1, minimum: 1, minimumToolchain: '1.7.0' } as const;

export interface ReleaseContract {
  readonly contract: number;
  readonly gate: boolean;
  readonly argvOnly: boolean;
  readonly verifyFirst: boolean;
}

export function releaseContractOf(value: unknown): ReleaseContract | undefined {
  if (typeof value !== 'object' || value === null) return undefined;
  const row = value as Record<string, unknown>;
  const contract = row['contract'];
  if (typeof contract !== 'number' || !Number.isInteger(contract) || contract < 1) return undefined;
  return {
    contract,
    gate: row['gate'] === true,
    argvOnly: row['argvOnly'] === true,
    verifyFirst: row['verifyFirst'] === true,
  };
}

export function releaseContractOfText(text: string): ReleaseContract | undefined {
  const version = /"contract"\s*:\s*(\d+)/.exec(text);
  if (version === null) return undefined;
  return releaseContractOf({
    contract: Number(version[1]),
    gate: /"gate"\s*:\s*true/.test(text),
    argvOnly: /"argvOnly"\s*:\s*true/.test(text),
    verifyFirst: /"verifyFirst"\s*:\s*true/.test(text),
  });
}

export function releaseContractProblemOf(
  contract: ReleaseContract | undefined,
  minimum: number = RELEASE_CONTRACT.minimum,
  toolchainFloor: string = RELEASE_CONTRACT.minimumToolchain,
): string | undefined {
  const upgrade = `pnpm add -D '@dsh-workbench/module-tools@>=${toolchainFloor}'`;
  if (contract === undefined) {
    return `工具链没有给出发布契约版本（不认识 release --contract）：先升级工具链，${upgrade}。`;
  }
  if (contract.contract < minimum || !contract.gate || !contract.argvOnly || !contract.verifyFirst) {
    return (
      `工具链的发布契约太旧（要 @dsh-workbench/module-tools@>=${toolchainFloor}；` +
      '--gate / argv-only / verify 优先三项也得齐）：先升级工具链，' +
      `${upgrade}。`
    );
  }
  return undefined;
}
