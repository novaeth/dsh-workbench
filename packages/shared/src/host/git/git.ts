type OkRead<Field extends string> = { readonly kind: 'ok' } & { readonly [K in Field]: string };

type MissingRead<Kind extends string> = { readonly kind: Kind; readonly detail?: string | undefined };

type UnknownRead = { readonly kind: 'unknown'; readonly reason: string; readonly detail?: string | undefined };

export type OriginRead = OkRead<'remote'> | MissingRead<'no-origin'> | UnknownRead;

export type BranchRead = OkRead<'branch'> | MissingRead<'no-branch'> | UnknownRead;

export type HeadRead = OkRead<'commit'> | MissingRead<'no-head'> | UnknownRead;

export type OriginReader = (path: string) => Promise<OriginRead>;

export type BranchReader = (path: string) => Promise<BranchRead>;

export type HeadReader = (path: string) => Promise<HeadRead>;
