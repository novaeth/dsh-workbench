import { apiGet, logLineOf } from '@dsh-workbench/shared';
import { RECENT_SEATS_ROUTE, type RecentSeatsSnapshot } from '@dsh-workbench/shared/contract/protocol/recent-seats';

export async function readRecentSeats(): Promise<RecentSeatsSnapshot | undefined> {
  try {
    const answer = await apiGet<RecentSeatsSnapshot>(RECENT_SEATS_ROUTE);
    return answer.ok ? answer : undefined;
  } catch (error) {
    console.warn(logLineOf('最近分组抢位顺序没读成'), error);
    return undefined;
  }
}
