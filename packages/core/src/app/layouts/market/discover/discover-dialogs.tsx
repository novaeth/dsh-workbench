import { Fragment, createElement as h } from 'react';
import type { Translate } from '@dsh-workbench/shared';
import type { DiscoverDetailFace, DiscoverSourcesFace } from '../discover-faces';
import { DiscoverConfirm } from './discover-confirm';
import { DiscoverInitDialog } from './discover-init-dialog';
import { DiscoverSourcesDialog } from './discover-sources-dialog';

export interface DiscoverDialogsProps {
  readonly t: Translate;
  readonly sources: DiscoverSourcesFace;
  readonly detail: DiscoverDetailFace;
}

export function DiscoverDialogs({ t, sources, detail }: DiscoverDialogsProps) {
  return (
    <Fragment>
      <DiscoverSourcesDialog t={t} sources={sources} />
      <DiscoverConfirm
        t={t}
        locale={detail.locale}
        choice={detail.choice}
        transports={sources.transports}
        onCancel={() => detail.setChoice(null)}
        onConfirm={detail.install}
      />
      <DiscoverInitDialog
        key={sources.initOpen ? 'open' : 'closed'}
        t={t}
        open={sources.initOpen}
        defaultBranch={sources.defaultBranch}
        busy={sources.busy}
        onClose={() => sources.setInitOpen(false)}
        onConfirm={sources.initialize}
      />
    </Fragment>
  );
}