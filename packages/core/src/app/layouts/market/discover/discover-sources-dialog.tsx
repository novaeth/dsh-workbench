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
import type { DiscoverSourcesFace } from '../discover-faces';
import { DiscoverLoading } from './discover-states';
import { DiscoverSourceConfirm, DiscoverSourceItem } from './discover-source-item';
import styles from '../MarketPage.module.css';

export interface DiscoverSourcesDialogProps {
  readonly t: Translate;
  readonly sources: DiscoverSourcesFace;
















}

type UrlProblem = 'invalid' | 'duplicate';

export function DiscoverSourcesDialog(props: DiscoverSourcesDialogProps) {
  const { t, sources: face } = props;
  const [url, setUrl] = useState('');
  const [problem, setProblem] = useState<UrlProblem | null>(null);
  const [removing, setRemoving] = useState<string | null>(null);
  const pending = face.busy || face.addingSource || face.pendingSourceId !== null;
  const selectedVisible = face.sources.some((source) => source.id === face.selected);
  const add = (): void => {
    if (pending) return;
    const parsed = sourceFromUrl(url);
    if (!parsed.ok) {
      setProblem('invalid');
      return;
    }
    if (face.sources.some((source) => sameSourceUrl(source.url, parsed.source.url))) {
      setProblem('duplicate');
      return;
    }
    setProblem(null);
    setUrl('');
    face.addSource(url);
  };
  return (
    <Modal
      open={face.manageOpen}
      onClose={() => {
        setUrl('');
        setProblem(null);
        setRemoving(null);
        (() => face.setManageOpen(false))();
      }}
      title={t('panels.discover.sourcesTitle')}
      closeLabel={t('panels.discover.close')}
      description={t('panels.discover.sourcesIntro')}
      className={styles.discoverDialog}
    >
      <div className={styles.discoverDialogBody}>
        {face.loading && !selectedVisible ? (
          face.slow ? (
            <p className={styles.discoverNotice} role="note">
              <IconWarningOutlineRegular size={14} aria-hidden="true" />
              <span>{t('panels.discover.slowHint')}</span>
            </p>
          ) : (
            <DiscoverLoading label={t('panels.discover.loading')} />
          )
        ) : null}
        {face.sources.length === 0 ? null : (
          <ul className={styles.discoverSourceList} aria-label={t('panels.discover.sourcesLabel')}>
            {face.sources.map((source) => (
              <Fragment key={source.id}>
                <DiscoverSourceItem
                  t={t}
                  source={source}
                  selected={source.id === face.selected}
                  loading={face.loading}
                  slow={face.slow}
                  problem={!face.loading && face.problem?.id === source.id ? face.problem.detail : null}
                  pending={pending}
                  enable={sourceCapabilitiesOf(source).policyActions.includes('enable')}
                  disable={sourceCapabilitiesOf(source).policyActions.includes('disable')}
                  working={source.id === face.pendingSourceId}
                  onSelect={() => face.selectSource(source.id)}
                  onRemove={() => setRemoving(source.id)}
                  onEnable={() => face.enableSource(source.id)}
                  onReadOnly={() => face.readOnlySource(source.id)}
                />
                {removing === source.id ? (
                  <DiscoverSourceConfirm
                    t={t}
                    label={source.label}
                    onCancel={() => setRemoving(null)}
                    onConfirm={() => {
                      face.removeSourceById(source.id);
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
            aria-busy={face.addingSource}
            icon={face.addingSource ? <StateDot state="ongoing" /> : <IconPlusOutlineRegular size={13} />}
            disabled={pending || url.trim() === ''}
          >
            {face.addingSource ? t('panels.discover.addingSource') : t('panels.discover.addSource')}
          </Button>
        </form>
        {face.writeFailed === null ? null : (
          <p className={styles.discoverError} role="alert">
            {face.writeFailed}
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
