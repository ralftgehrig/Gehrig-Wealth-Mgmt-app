import type {
  Account,
  BalanceSnapshot,
  NetWorthSnapshot,
  AssetCategory,
  AccountType,
} from '../types';
import { ACCOUNT_CATEGORY } from '../types';

export function computeNetWorth(
  accounts: Account[],
  latestSnapshots: Record<string, BalanceSnapshot>
): NetWorthSnapshot {
  const date = new Date().toISOString().split('T')[0];
  const byMember: Record<string, number> = {};
  const byCategory: Record<AssetCategory, number> = {
    equity: 0,
    pension: 0,
    property: 0,
    cash: 0,
    crypto: 0,
    debt: 0,
  };
  const byType: Record<AccountType, number> = {} as Record<AccountType, number>;

  let assets = 0;
  let liabilities = 0;

  for (const account of accounts) {
    if (!account.is_active) continue;
    const snap = latestSnapshots[account.id];
    if (!snap) continue;

    const gbp = snap.gbp_balance;
    const signed = account.is_liability ? -gbp : gbp;

    // By member
    if (!byMember[account.family_member_id]) byMember[account.family_member_id] = 0;
    byMember[account.family_member_id] += signed;

    // By category
    const cat = ACCOUNT_CATEGORY[account.account_type] ?? 'cash';
    byCategory[cat] = (byCategory[cat] ?? 0) + signed;

    // By type
    byType[account.account_type] = (byType[account.account_type] ?? 0) + signed;

    if (account.is_liability) {
      liabilities += gbp;
    } else {
      assets += gbp;
    }
  }

  return {
    date,
    total_gbp: assets - liabilities,
    by_member: byMember,
    by_category: byCategory,
    by_type: byType,
    assets_gbp: assets,
    liabilities_gbp: liabilities,
  };
}

/**
 * Build a time series of net worth from historical snapshots. Each point also carries the signed
 * (liabilities negative) balance of every active account as of that date, so the total can be
 * broken down per account.
 */
export function buildNetWorthTimeSeries(
  accounts: Account[],
  allSnapshots: BalanceSnapshot[]
): NetWorthHistoryPoint[] {
  // Group snapshots by date
  const byDate: Record<string, BalanceSnapshot[]> = {};
  for (const snap of allSnapshots) {
    if (!byDate[snap.snapshot_date]) byDate[snap.snapshot_date] = [];
    byDate[snap.snapshot_date].push(snap);
  }

  const accountById = new Map(accounts.map((a) => [a.id, a]));

  // For each date, use latest snapshot per account up to that date
  const dates = Object.keys(byDate).sort();
  const result: NetWorthHistoryPoint[] = [];

  // Running state: latest snapshot per account
  const latest: Record<string, BalanceSnapshot> = {};

  for (const date of dates) {
    // Update latest for any accounts snapshotted on this date
    for (const snap of byDate[date]) {
      const prev = latest[snap.account_id];
      if (!prev || snap.snapshot_date > prev.snapshot_date) {
        latest[snap.account_id] = snap;
      }
    }

    // Sum up all accounts we have snapshots for
    let total = 0;
    const byAccount: Record<string, number> = {};
    for (const [accountId, snap] of Object.entries(latest)) {
      const account = accountById.get(accountId);
      if (!account || !account.is_active) continue;
      const signed = account.is_liability ? -snap.gbp_balance : snap.gbp_balance;
      byAccount[accountId] = signed;
      total += signed;
    }

    result.push({ date, total, byAccount });
  }

  return result;
}

export interface NetWorthHistoryPoint {
  date: string;
  total: number;
  /** Signed GBP balance per account id at this date (liabilities negative); sums to `total`. */
  byAccount?: Record<string, number>;
}

export interface PeriodGrowth {
  change: number | null;
  changePct: number | null;
}

/**
 * Locates a cutoff date within the (date-ascending) history: the latest point on or before it, and
 * the first point after it with the fraction of the way the cutoff sits between the two. History
 * is balance-snapshot-driven and sparse/irregular, so an exact reading for that day rarely exists
 * and values are estimated by linear interpolation between the surrounding snapshots. When the
 * cutoff is after the last snapshot there is nothing later to interpolate with (`after` is null,
 * so use `before` as-is); when there is no snapshot on or before the cutoff there is nothing to go
 * on at all (returns null).
 */
function bracket(history: NetWorthHistoryPoint[], cutoffDate: string) {
  let before: NetWorthHistoryPoint | null = null;
  for (const point of history) {
    if (point.date <= cutoffDate) {
      before = point;
      continue;
    }
    if (!before) return null;
    const beforeTime = new Date(before.date).getTime();
    const afterTime = new Date(point.date).getTime();
    const cutoffTime = new Date(cutoffDate).getTime();
    return { before, after: point, frac: (cutoffTime - beforeTime) / (afterTime - beforeTime) };
  }
  return before ? { before, after: null, frac: 0 } : null;
}

function valueAsOf(history: NetWorthHistoryPoint[], cutoffDate: string): number | null {
  const b = bracket(history, cutoffDate);
  if (!b) return null;
  return b.after ? b.before.total + (b.after.total - b.before.total) * b.frac : b.before.total;
}

/** Per-account counterpart of valueAsOf — estimates each account's balance at the cutoff date. */
function accountValuesAsOf(history: NetWorthHistoryPoint[], cutoffDate: string): Record<string, number> | null {
  const b = bracket(history, cutoffDate);
  if (!b || !b.before.byAccount) return null;
  const from = b.before.byAccount;
  const to = b.after?.byAccount;
  if (!to) return { ...from };
  const result: Record<string, number> = {};
  for (const id of new Set([...Object.keys(from), ...Object.keys(to)])) {
    const start = from[id] ?? 0;
    result[id] = start + ((to[id] ?? 0) - start) * b.frac;
  }
  return result;
}

export interface AccountContribution {
  accountId: string;
  /** Signed GBP change in this account's contribution to net worth over the period. */
  change: number;
}

export interface PeriodGrowthDetail extends PeriodGrowth {
  /** Per-account breakdown of `change`, or null when it can't be worked out. */
  contributions: AccountContribution[] | null;
}

/** Each account's change in balance between two cutoff dates; the changes sum to the net worth change. */
function contributionsBetween(history: NetWorthHistoryPoint[], startCutoff: string, endCutoff: string): AccountContribution[] | null {
  const start = accountValuesAsOf(history, startCutoff);
  const end = accountValuesAsOf(history, endCutoff);
  if (!start || !end) return null;
  return [...new Set([...Object.keys(start), ...Object.keys(end)])]
    .map((accountId) => ({ accountId, change: (end[accountId] ?? 0) - (start[accountId] ?? 0) }))
    .filter((c) => Math.abs(c.change) >= 0.5);
}

function growthBetween(history: NetWorthHistoryPoint[], startCutoff: string, endCutoff: string): PeriodGrowthDetail {
  const contributions = contributionsBetween(history, startCutoff, endCutoff);
  const startValue = valueAsOf(history, startCutoff);
  const endValue = valueAsOf(history, endCutoff);
  if (startValue === null || endValue === null) return { change: null, changePct: null, contributions };
  const change = endValue - startValue;
  const changePct = startValue ? change / startValue : null;
  return { change, changePct, contributions };
}

/**
 * Growth for each of the last `years` complete calendar years (e.g. 2023/2024/2025 when run in
 * 2026), the cumulative growth across that whole span, and year-to-date growth for the current,
 * still-in-progress year — each measured against the nearest known balance at the relevant
 * year-end cutoff.
 */
export function buildNetWorthGrowth(history: NetWorthHistoryPoint[], years = 3, today: Date = new Date()) {
  const currentYear = today.getFullYear();
  const lastCompleteYear = currentYear - 1;
  const firstYear = lastCompleteYear - years + 1;

  const byYear = Array.from({ length: years }, (_, i) => {
    const year = firstYear + i;
    return { year, ...growthBetween(history, `${year - 1}-12-31`, `${year}-12-31`) };
  });

  const cumulative = {
    fromYear: firstYear,
    toYear: lastCompleteYear,
    ...growthBetween(history, `${firstYear - 1}-12-31`, `${lastCompleteYear}-12-31`),
  };

  const ytd = {
    year: currentYear,
    ...growthBetween(history, `${currentYear - 1}-12-31`, today.toISOString().slice(0, 10)),
  };

  return { byYear, cumulative, ytd };
}
