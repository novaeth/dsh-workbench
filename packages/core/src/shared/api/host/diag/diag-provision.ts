import type { DiagRecorder } from '@dsh-workbench/shared/host-internal/runtime';
import type { ProvisionHandler, ProvisionReply, ProvisionRequest } from '@dsh-workbench/shared/host-internal/supply';
import type { BundleChange } from '@dsh-workbench/shared/contract/protocol/bundle-install';

function failedOf(result: ProvisionReply): boolean {
  return result.ok === false || result.change?.application === 'failed';
}

function detailOf(request: ProvisionRequest, result: ProvisionReply): Record<string, string> {
  const change: BundleChange | undefined = result.change;
  const code = change?.errorCode;
  const stage = change?.stage;
  return {
    action: request.action,
    ...(code !== undefined && code !== '' ? { reason: code } : {}),
    ...(stage !== undefined ? { stage } : {}),
  };
}

const CAUSE_LIMIT = 200;

function causeOf(result: ProvisionReply): { readonly code: string; readonly message: string } | undefined {
  const change: BundleChange | undefined = result.change;
  if (change === undefined) return undefined;
  const detail = typeof change.errorDetail === 'string' ? change.errorDetail : '';
  const line = detail
    .split('\n')
    .map((one) => one.trim())
    .find((one) => one !== '');
  if (line === undefined) return undefined;
  const code = typeof change.errorCode === 'string' ? change.errorCode : 'install-failed';
  return { code, message: line.length <= CAUSE_LIMIT ? line : `${line.slice(0, CAUSE_LIMIT)}…` };
}

function keyOf(request: ProvisionRequest): string {
  return `provision:${request.action}:${request.unit ?? request.id ?? request.spec ?? ''}`;
}

export function withDiagProvision(handler: ProvisionHandler, diag?: DiagRecorder): ProvisionHandler {
  return {
    ...handler,
    async handle(request: ProvisionRequest) {
      const result = await handler.handle(request);
      if (failedOf(result)) {
        const cause = causeOf(result);
        diag?.once(keyOf(request), {
          code: 'SUPPLY_INSTALL_FAILED',
          level: 'error',
          ...(request.unit === undefined && request.spec === undefined
            ? {}
            : {
                subject: {
                  ...(request.unit === undefined ? {} : { unit: request.unit }),
                  ...(request.spec === undefined ? {} : { pkg: request.spec }),
                },
              }),
          detail: detailOf(request, result),
          ...(cause === undefined ? {} : { cause }),
        });
      }
      return result;
    },
  };
}
