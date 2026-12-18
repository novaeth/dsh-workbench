import { useEffect, useState } from 'react';
import { CHECK_SETTLE_BUDGET_MS } from '../market-rows/market-freshness';

export function useCheckingOverBudget(checking: boolean): boolean {
  const [over, setOver] = useState(false);

  useEffect(() => {
    const id = globalThis.setTimeout(() => setOver(checking), checking ? CHECK_SETTLE_BUDGET_MS : 0);
    return () => globalThis.clearTimeout(id);
  }, [checking]);

  return over && checking;
}
