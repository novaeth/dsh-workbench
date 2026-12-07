interface GenerationInput {
  readonly profileDir: string;
  readonly version?: string | undefined;
  readonly workbenchHome?: string | undefined;
  readonly writeOut?: ((line: string) => void) | undefined;
}

interface GenerationResult {
  readonly ok: boolean;
  readonly code: number;
  readonly message?: string | undefined;
}

export interface GenerationInstallInput extends GenerationInput {
  readonly allowDowngrade?: boolean | undefined;
  readonly runPnpm?: ((versionDir: string) => Promise<void>) | undefined;
}

export interface GenerationInstallResult extends GenerationResult {
  readonly coreDir?: string | undefined;
}

export type GenerationAdoptInput = GenerationInput;

export interface GenerationAdoptResult extends GenerationResult {
  readonly pointer?: string | undefined;
}

export function defaultRunPnpm(versionDir: string): Promise<void>;

export function versionOfProfile(profileDir: string, asked?: string | undefined): string | undefined;

export function installGeneration(input: GenerationInstallInput): Promise<GenerationInstallResult>;

export function adoptGeneration(input: GenerationAdoptInput): GenerationAdoptResult;
