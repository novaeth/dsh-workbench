export const RECENT_SEATS_ROUTE = 'recent-seats';

export interface RecentSeatsSnapshot {
  readonly epoch: string;
  readonly order: readonly string[];
}
