import { Fragment, createElement as h, useState } from 'react';
import { sourceCapabilitiesOf, type Translate } from '@dsh-workbench/shared';
import {
  Button,
  IconPlusOutlineRegular,
  IconWarningOutlineRegular,
  Input,
  Modal,
  StateDot,
} from '@deepseek-ai/dsh-client-ui-primitives';
import { sameSourceUrl, sourceFromUrl } from './discover-view';
import type { DiscoverController } from './use-discover';
import { DiscoverLoading } from './discover-states';
import { DiscoverSourceConfirm, DiscoverSourceItem } from './discover-source-item';
import styles from '../MarketPage.module.css';

export interface DiscoverSourcesDialogProps {
  readonly t: Translate;
  readonly d: DiscoverController;
















}

type UrlProblem = 'invalid' | 'duplicate';

export function DiscoverSourcesDialog(props: DiscoverSourcesDialogProps) {
  const { t, d } = props;
  const [url, setUrl] = useState('');
  const [problem, setProblem] = useState<UrlProblem | null>(null);
  const [removing, setRemoving] = useState<string | null>(null);
  const pending = d.busy || d.addingSource || d.pendingSourceId !== null;
  const selectedVisible = d.sources.some((source) => source.id === d.selected);
  const add = (): void => {
    if (pending) return;
    const parsed = sourceFromUrl(url);
    if (!parsed.ok) {
      setProblem('invalid');
      return;
    }
    if (d.sources.some((source) => sameSourceUrl(source.url, parsed.source.url))) {
      setProblem('duplicate');
      return;
    }
    setProblem(null);
    setUrl('');
    d.addSource(url);
  };
  return (
    <Modal
      open={d.manageOpen}
      onClose={() => {
        setUrl('');
        setProblem(null);
        setRemoving(null);
        (() => d.setManageOpen(false))();
      }}
      title={t('panels.discover.sourcesTitle')}
      closeLabel={t('panels.discover.close')}
      description={t('panels.discover.sourcesIntro')}
      className={styles.discoverDialog}
    >
      <div className={styles.discoverDialogBody}>
        {d.loading && !selectedVisible ? (
          d.slow ? (
            <p className={styles.discoverNotice} role="note">
              <IconWarningOutlineRegular size={14} aria-hidden="true" />
              <span>{t('panels.discover.slowHint')}</span>
            </p>
          ) : (
            <DiscoverLoading label={t('panels.discover.loading')} />
          )
        ) : null}
        {d.sources.length === 0 ? null : (
          <ul className={styles.discoverSourceList} aria-label={t('panels.discover.sourcesLabel')}>
            {d.sources.map((source) => (
              <Fragment key={source.id}>
                <DiscoverSourceItem
                  t={t}
                  source={source}
                  selected={source.id === d.selected}
                  loading={d.loading}
                  slow={d.slow}
                  problem={!d.loading && d.problem?.id === source.id ? d.problem.detail : null}
                  pending={pending}
                  enable={sourceCapabilitiesOf(source).policyActions.includes('enable')}
                  disable={sourceCapabilitiesOf(source).policyActions.includes('disable')}
                  working={source.id === d.pendingSourceId}
                  onSelect={() => d.selectSource(source.id)}
                  onRemove={() => setRemoving(source.id)}
                  onEnable={() => d.enableSource(source.id)}
                  onReadOnly={() => d.readOnlySource(source.id)}
                />
                {removing === source.id ? (
                  <DiscoverSourceConfirm
                    t={t}
                    label={source.label}
                    onCancel={() => setRemoving(null)}
                    onConfirm={() => {
                      d.removeSourceById(source.id);
                      setRemoving(null);
                    }}
                  />
                ) : null}
              </Fragment>
            ))}
          </ul>
        )}
        <form
          className={styles.discoverSourceForm}
          onSubmit={(event) => {
            event.preventDefault();
            add();
          }}
        >
          <Input
            className={styles.discoverGrow}
            value={url}
            placeholder={t('panels.discover.sourcePlaceholder')}
            aria-label={t('panels.discover.sourceUrl')}
            aria-invalid={problem !== null}
            data-modal-autofocus
            onChange={(event) => {
              setUrl(event.currentTarget.value);
              setProblem(null);
            }}
          />
          <Button
            type="submit"
            variant="primary"
            size="sm"
            aria-busy={d.addingSource}
            icon={d.addingSource ? <StateDot state="ongoing" /> : <IconPlusOutlineRegular size={13} />}
            disabled={pending || url.trim() === ''}
          >
            {d.addingSource ? t('panels.discover.addingSource') : t('panels.discover.addSource')}
          </Button>
        </form>
        {d.writeFailed === null ? null : (
          <p className={styles.discoverError} role="alert">
            {d.writeFailed}
          </p>
        )}
        {problem === null ? null : (
          <p className={styles.discoverError} role="alert">
            {problem === 'duplicate'
              ? t('panels.discover.sourceDuplicate')
              : t('panels.discover.sourceBadUrl')}
          </p>
        )}
        <p className={styles.discoverNotice} role="note">
          <IconWarningOutlineRegular size={14} aria-hidden="true" />
          <span>{t('panels.discover.sourceTrust')}</span>
        </p>
      </div>
    </Modal>
  );
}
