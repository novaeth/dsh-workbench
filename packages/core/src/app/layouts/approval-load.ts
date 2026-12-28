import { useEffect, useRef, useState } from 'react';
import type { ApprovalInput } from '@dsh-workbench/shared';
import type { MarketSourcesPayload, PublishPreview } from '@dsh-workbench/shared/contract/protocol/market-index';
import { readMarketSources, readPublishPreview } from '@/shared/hooks/data/market-queries';
import { textOf } from './approval-rows';

export interface ApprovalScreenLoaded {
  readonly preview?: PublishPreview | null | undefined;
  readonly marketSources?: MarketSourcesPayload | null | undefined;
}

export interface ApprovalLoadDeps {
  readonly workspace?: string | undefined;
  readonly session?: string | undefined;
}

export interface ApprovalReads {
  readonly readPublishPreview: typeof readPublishPreview;
  readonly readMarketSources: typeof readMarketSources;
}

export interface ApprovalLoad {
  readonly key: string;
  start(onLoaded: (loaded: ApprovalScreenLoaded) => void): () => void;
}

export type ApprovalLoadFactory = (
  input: ApprovalInput,
  deps: ApprovalLoadDeps,
  reads?: Partial<ApprovalReads>,
) => ApprovalLoad;

export interface ApprovalLoadState {
  readonly key: string | undefined;
  readonly loaded: ApprovalScreenLoaded;
}

export function useApprovalScreenLoad(load: ApprovalLoad | undefined): ApprovalScreenLoaded {
  const key = load?.key;
  const [state, setState] = useState<ApprovalLoadState>({ key: undefined, loaded: {} });
  if (state.key !== key) setState({ key, loaded: {} });
  const latest = useRef(load);
  useEffect(() => {
    latest.current = load;
  });
  useEffect(() => {
    const active = latest.current;
    if (active === undefined) return undefined;
    return active.start((loaded) => {
      if (latest.current?.key !== active.key) return;
      setState({ key: active.key, loaded });
    });
  }, [key]);
  return state.key === key ? state.loaded : {};
}

const PREVIEW_ARGS = [
  'unit',
  'version',
  'author',
  'changelogNote',
  'changelogType',
  'target',
  'source',
] as const;

function readsOf(reads?: Partial<ApprovalReads>): ApprovalReads {
  return {
    readPublishPreview: reads?.readPublishPreview ?? readPublishPreview,
    readMarketSources: reads?.readMarketSources ?? readMarketSources,
  };
}

function previewKeyOf(input: ApprovalInput, deps: ApprovalLoadDeps): string {
  return [
    ...PREVIEW_ARGS.map((key) => String(input.args[key] ?? '')),
    deps.workspace ?? '',
    deps.session ?? '',
  ].join('\u0000');
}

async function attemptLoad(run: () => Promise<ApprovalScreenLoaded>): Promise<ApprovalScreenLoaded> {
  return run();
}

function liveLoad(
  key: string,
  run: () => Promise<ApprovalScreenLoaded>,
  fallback: ApprovalScreenLoaded,
): ApprovalLoad {
  return {
    key,
    start(onLoaded) {
      let live = true;
      const pending = attemptLoad(run);
      void pending.then(
        (value) => {
          if (live) onLoaded(value);
        },
        () => {
          if (live) onLoaded(fallback);
        },
      );
      return () => {
        live = false;
      };
    },
  };
}

export const publishApprovalLoad: ApprovalLoadFactory = (input, deps, reads) => {
  const reader = readsOf(reads);
  const key = previewKeyOf(input, deps);
  const args = input.args;
  const run = (): Promise<ApprovalScreenLoaded> => {
    const unit = textOf(args, 'unit');
    if (unit === '') return Promise.resolve({ preview: null });
    return reader
      .readPublishPreview(
        unit,
        textOf(args, 'version'),
        textOf(args, 'author'),
        typeof args['changelogNote'] === 'string' ? args['changelogNote'] : '',
        textOf(args, 'changelogType'),
        deps.workspace,
        textOf(args, 'target'),
        textOf(args, 'source'),
        deps.session,
      )
      .then((response) => ({ preview: response.ok ? response.preview : null }));
  };
  return liveLoad(key, run, { preview: null });
};

export const marketApprovalLoad: ApprovalLoadFactory = (_input, _deps, reads) => {
  const reader = readsOf(reads);
  return liveLoad(
    'market-sources',
    () =>
      reader.readMarketSources().then((response) => ({
        marketSources: response.ok ? { sources: response.sources, selected: response.selected } : null,
      })),
    { marketSources: null },
  );
};
