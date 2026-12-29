import type {
  DiscoverIntents,
  DiscoverSnapshot,
} from './discover-session-types';

export type DiscoverQueryFace = Pick<
  DiscoverSnapshot,
  | 'locale'
  | 'payload'
  | 'loading'
  | 'slow'
  | 'failure'
  | 'shown'
  | 'total'
  | 'categories'
  | 'labels'
  | 'query'
  | 'category'
  | 'selectedLabels'
  | 'sort'
  | 'problem'
  | 'uninitialized'
> &
  Pick<DiscoverIntents, 'reload' | 'setQuery' | 'setCategory' | 'toggleLabel' | 'setSort' | 'showMore'>;

export type DiscoverSourcesFace = Pick<
  DiscoverSnapshot,
  | 'sources'
  | 'selected'
  | 'transports'
  | 'loading'
  | 'slow'
  | 'busy'
  | 'addingSource'
  | 'pendingSourceId'
  | 'manageOpen'
  | 'initOpen'
  | 'defaultBranch'
  | 'problem'
  | 'notice'
  | 'writeFailed'
> &
  Pick<
    DiscoverIntents,
    | 'setManageOpen'
    | 'setInitOpen'
    | 'initialize'
    | 'enableSource'
    | 'readOnlySource'
    | 'addSource'
    | 'removeSourceById'
    | 'selectSource'
  >;

export type DiscoverDetailFace = Pick<DiscoverSnapshot, 'locale' | 'detailEntry' | 'choice'> &
  Pick<DiscoverIntents, 'openDetail' | 'closeDetail' | 'setChoice' | 'install'>;

export interface DiscoverFaces {
  readonly query: DiscoverQueryFace;
  readonly sources: DiscoverSourcesFace;
  readonly detail: DiscoverDetailFace;
}

export function facesOf(snapshot: DiscoverSnapshot, intents: DiscoverIntents): DiscoverFaces {
  const {
    reload,
    setQuery,
    setCategory,
    toggleLabel,
    setSort,
    showMore,
    setManageOpen,
    setInitOpen,
    initialize,
    enableSource,
    readOnlySource,
    addSource,
    removeSourceById,
    selectSource,
    openDetail,
    closeDetail,
    setChoice,
    install,
  } = intents;
  return {
    query: {
      locale: snapshot.locale,
      payload: snapshot.payload,
      loading: snapshot.loading,
      slow: snapshot.slow,
      failure: snapshot.failure,
      shown: snapshot.shown,
      total: snapshot.total,
      categories: snapshot.categories,
      labels: snapshot.labels,
      query: snapshot.query,
      category: snapshot.category,
      selectedLabels: snapshot.selectedLabels,
      sort: snapshot.sort,
      problem: snapshot.problem,
      uninitialized: snapshot.uninitialized,
      reload,
      setQuery,
      setCategory,
      toggleLabel,
      setSort,
      showMore,
    },
    sources: {
      sources: snapshot.sources,
      selected: snapshot.selected,
      transports: snapshot.transports,
      loading: snapshot.loading,
      slow: snapshot.slow,
      busy: snapshot.busy,
      addingSource: snapshot.addingSource,
      pendingSourceId: snapshot.pendingSourceId,
      manageOpen: snapshot.manageOpen,
      initOpen: snapshot.initOpen,
      defaultBranch: snapshot.defaultBranch,
      problem: snapshot.problem,
      notice: snapshot.notice,
      writeFailed: snapshot.writeFailed,
      setManageOpen,
      setInitOpen,
      initialize,
      enableSource,
      readOnlySource,
      addSource,
      removeSourceById,
      selectSource,
    },
    detail: {
      locale: snapshot.locale,
      detailEntry: snapshot.detailEntry,
      choice: snapshot.choice,
      openDetail,
      closeDetail,
      setChoice,
      install,
    },
  };
}
