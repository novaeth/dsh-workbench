import type { BundleChange } from './bundle-install.js';
import type { ProvisionAction } from '../workbench-contract.js';

export interface ProvisionError {
  readonly code: string;
  readonly message: string;
  readonly detail?: string | undefined;
  readonly hint?: string | undefined;
  readonly helpUrl?: string | undefined;
  readonly project?: unknown;
  readonly pendingBuilds?: readonly string[] | undefined;
  readonly failure?: unknown;
}

export interface ProvisionModuleFacts {
  readonly kind?: string | undefined;
  readonly unit?: string | undefined;
  readonly pkg?: string | undefined;
  readonly version?: string | undefined;
  readonly beforeVersion?: string | undefined;
}

export interface ProvisionReply {
  readonly ok: boolean;
  readonly action?: ProvisionAction | undefined;
  readonly error?: ProvisionError | undefined;
  readonly change?: BundleChange | undefined;
  readonly module?: ProvisionModuleFacts | undefined;
  readonly entry?: ProvisionModuleFacts | undefined;
  readonly plugin?: { readonly pkg?: string | undefined } | undefined;
  readonly version?: string | undefined;
  readonly beforeVersion?: string | undefined;
  readonly previousVersion?: string | undefined;
  readonly restored?: string | undefined;
  readonly remedy?: { readonly command: string } | undefined;
  readonly added?: number | undefined;
}

export interface ProvisionFailure {
  readonly ok: false;
  readonly error: ProvisionError;
  readonly journaled?: boolean | undefined;
  readonly requestId?: string | undefined;
}
