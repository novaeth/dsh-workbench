export const INSTALL_FAILURE_KINDS = ['permission', 'disk-full', 'auth', 'sandbox', 'unknown'] as const;

export type InstallFailureKind = (typeof INSTALL_FAILURE_KINDS)[number];

export type InstallFix =
  | { readonly kind: 'chown'; readonly path: string; readonly uid: number; readonly gid: number }
  | { readonly kind: 'chmod'; readonly path: string }
  | { readonly kind: 'space'; readonly path: string }
  | { readonly kind: 'handoff' };

export interface InstallFailure {
  readonly kind: InstallFailureKind;
  readonly command: string;
  readonly exitCode: number | null;
  readonly output: string;
  readonly summary?: string | undefined;
  readonly registry?: string | undefined;
  readonly path?: string | undefined;
  readonly mode?: string | undefined;
  readonly owner?: { readonly uid: number; readonly gid: number } | undefined;
  readonly current: { readonly uid: number; readonly gid: number };
  readonly fix: InstallFix;
}
