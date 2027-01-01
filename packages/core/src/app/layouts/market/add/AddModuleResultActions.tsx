import { Fragment, createElement as h } from 'react';
import type { Translate } from '@dsh-workbench/shared';
import { Spinner } from '@dsh-workbench/shared';
import { Button } from '@deepseek-ai/dsh-client-ui-primitives';
import type { AddModuleFlowView, AddModuleResultAction } from './add-module-flow';
import styles from './AddModule.module.css';

export interface AddModuleResultActionCallbacks {
  readonly onRemove: () => void;
  readonly onClose: () => void;
  readonly onApprove: () => void;
  readonly onChangeRegistry: () => void;
  readonly onRetry: () => void;
  readonly onRetryDeps: () => void;
}

const RESULT_ACTIONS: Record<
  Exclude<AddModuleResultAction, 'remove'>,
  {
    readonly variant: 'primary' | 'outline';
    readonly label: string;
    readonly callback: Exclude<keyof AddModuleResultActionCallbacks, 'onRemove'>;
  }
> = {
  close: { variant: 'outline', label: 'panels.market.add.close', callback: 'onClose' },
  approve: { variant: 'primary', label: 'panels.market.approve.install', callback: 'onApprove' },
  changeRegistry: { variant: 'outline', label: 'panels.market.add.changeRegistry', callback: 'onChangeRegistry' },
  retry: { variant: 'primary', label: 'panels.market.add.retry', callback: 'onRetry' },
  retryDeps: { variant: 'primary', label: 'panels.market.add.retryDeps', callback: 'onRetryDeps' },
};

export function AddModuleResultActions({
  t,
  view,
  removing,
  retryingDeps,
  callbacks,
}: {
  readonly t: Translate;
  readonly view: AddModuleFlowView;
  readonly removing: boolean;
  readonly retryingDeps: boolean;
  readonly callbacks: AddModuleResultActionCallbacks;
}) {
  return (
    <Fragment>
      {view.actions.map((action) => {
        if (action === 'remove') {
          return (
            <Button
              key={action}
              type="button"
              variant="outline"
              size="md"
              className={styles.dangerAction}
              disabled={removing}
              aria-busy={removing}
              onClick={callbacks.onRemove}
            >
              {removing ? <Spinner size={12} /> : null}
              {t(removing ? 'panels.market.uninstalling' : 'panels.market.add.remove')}
            </Button>
          );
        }
        const spec = RESULT_ACTIONS[action];
        const busy = action === 'retryDeps' && retryingDeps;
        return (
          <Button
            key={action}
            type="button"
            variant={spec.variant}
            size="md"
            disabled={busy}
            aria-busy={busy}
            onClick={callbacks[spec.callback]}
          >
            {busy ? <Spinner size={12} /> : null}
            {t(busy ? 'panels.market.add.retryingDeps' : spec.label)}
          </Button>
        );
      })}
    </Fragment>
  );
}
