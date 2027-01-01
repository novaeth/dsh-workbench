export const RECENT_SEATS_ROUTE = 'recent-seats';

export interface RecentSeatRow {
  readonly workspaceId: string | null;
  readonly workspace: string;
}

export interface RecentSeatsSnapshot {
  readonly epoch: string;
  readonly order: readonly string[];
  readonly rows: Readonly<Record<string, RecentSeatRow>>;
  readonly engaged: readonly string[];
}
