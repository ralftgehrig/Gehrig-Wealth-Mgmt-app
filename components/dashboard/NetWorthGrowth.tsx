'use client';

import { useState } from 'react';
import { BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, Cell } from 'recharts';
import { TrendingUp, TrendingDown, ChevronDown } from 'lucide-react';
import { formatPercent } from '@/lib/utils';
import { useDisplayCurrency } from '@/lib/display-currency';
import { buildNetWorthGrowth, type AccountContribution, type NetWorthHistoryPoint } from '@/lib/calculations/net-worth';
import type { Account } from '@/lib/types';

const YEARS = 5;
const TOP_N = 5;

type AccountInfo = Pick<Account, 'id' | 'name' | 'provider' | 'is_liability'>;

interface NetWorthGrowthProps {
  history: NetWorthHistoryPoint[];
  accounts: AccountInfo[];
}

function GrowthTile({
  label,
  change,
  changePct,
  emphasis,
  selected,
  onSelect,
}: {
  label: string;
  change: number | null;
  changePct: number | null;
  emphasis?: boolean;
  selected: boolean;
  onSelect: () => void;
}) {
  const { fmt, mask } = useDisplayCurrency();
  const surface = emphasis ? 'bg-primary-50' : 'bg-gray-50';

  if (change === null || changePct === null) {
    return (
      <div className={`rounded-xl p-3 ${surface}`}>
        <p className="text-xs text-gray-500 font-medium">{label}</p>
        <p className="text-sm text-gray-300 mt-1.5">No data</p>
      </div>
    );
  }

  const positive = change >= 0;
  const tone = positive ? 'text-green-600' : 'text-red-500';
  return (
    <button
      type="button"
      onClick={onSelect}
      aria-expanded={selected}
      className={`rounded-xl p-3 text-left transition-shadow hover:shadow-sm ${surface} ${selected ? 'ring-2 ring-primary-500' : ''}`}
    >
      <div className="flex items-center justify-between">
        <p className="text-xs text-gray-500 font-medium">{label}</p>
        <ChevronDown className={`w-3.5 h-3.5 text-gray-400 transition-transform ${selected ? 'rotate-180' : ''}`} />
      </div>
      <div className={`flex items-center gap-1 mt-1 ${tone}`}>
        {positive ? <TrendingUp className="w-3.5 h-3.5 flex-shrink-0" /> : <TrendingDown className="w-3.5 h-3.5 flex-shrink-0" />}
        <p className="text-lg font-bold">{mask(formatPercent(changePct))}</p>
      </div>
      <p className={`text-xs mt-0.5 ${tone}`}>{mask(fmt(change))}</p>
    </button>
  );
}

function ContributorList({
  title,
  rows,
  hiddenCount,
  hiddenTotal,
  maxAbs,
  positive,
}: {
  title: string;
  rows: { id: string; name: string; subtitle: string; change: number }[];
  hiddenCount: number;
  hiddenTotal: number;
  maxAbs: number;
  positive: boolean;
}) {
  const { fmt, mask } = useDisplayCurrency();
  const tone = positive ? 'text-green-600' : 'text-red-500';
  const bar = positive ? 'bg-green-500' : 'bg-red-500';

  return (
    <div className="min-w-0">
      <p className={`text-xs font-semibold uppercase tracking-wide mb-2 ${tone}`}>{title}</p>
      {rows.length === 0 ? (
        <p className="text-sm text-gray-400">None</p>
      ) : (
        <ul className="space-y-2.5">
          {rows.map((r) => (
            <li key={r.id}>
              <div className="flex items-baseline justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-sm font-medium text-gray-900 truncate">{r.name}</p>
                  {r.subtitle && <p className="text-xs text-gray-400 truncate">{r.subtitle}</p>}
                </div>
                <p className={`text-sm font-semibold flex-shrink-0 ${tone}`}>
                  {positive ? '+' : ''}{mask(fmt(r.change))}
                </p>
              </div>
              <div className="h-1 bg-gray-100 rounded-full mt-1 overflow-hidden">
                <div className={`h-full rounded-full ${bar}`} style={{ width: `${maxAbs ? (Math.abs(r.change) / maxAbs) * 100 : 0}%` }} />
              </div>
            </li>
          ))}
        </ul>
      )}
      {hiddenCount > 0 && (
        <p className="text-xs text-gray-400 mt-2.5">
          + {hiddenCount} more · {mask(fmt(hiddenTotal))}
        </p>
      )}
    </div>
  );
}

function ContributorPanel({
  label,
  contributions,
  accounts,
}: {
  label: string;
  contributions: AccountContribution[] | null;
  accounts: AccountInfo[];
}) {
  const info = new Map(accounts.map((a) => [a.id, a]));
  const toRow = (c: AccountContribution) => {
    const a = info.get(c.accountId);
    return {
      id: c.accountId,
      name: a?.name ?? 'Unknown account',
      subtitle: [a?.provider, a?.is_liability ? 'debt' : null].filter(Boolean).join(' · '),
      change: c.change,
    };
  };

  const gains = (contributions ?? []).filter((c) => c.change > 0).sort((a, b) => b.change - a.change);
  const losses = (contributions ?? []).filter((c) => c.change < 0).sort((a, b) => a.change - b.change);
  const maxAbs = Math.max(0, ...gains.slice(0, TOP_N).map((c) => c.change), ...losses.slice(0, TOP_N).map((c) => -c.change));
  const rest = (list: AccountContribution[]) => list.slice(TOP_N).reduce((sum, c) => sum + c.change, 0);

  return (
    <div className="rounded-xl border border-gray-100 p-4">
      <p className="text-sm font-semibold text-gray-900 mb-3">What drove {label}</p>
      {contributions === null ? (
        <p className="text-sm text-gray-400">No per-account breakdown available for this period.</p>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-6">
          <ContributorList
            title="Top contributors"
            rows={gains.slice(0, TOP_N).map(toRow)}
            hiddenCount={Math.max(0, gains.length - TOP_N)}
            hiddenTotal={rest(gains)}
            maxAbs={maxAbs}
            positive
          />
          <ContributorList
            title="Top detractors"
            rows={losses.slice(0, TOP_N).map(toRow)}
            hiddenCount={Math.max(0, losses.length - TOP_N)}
            hiddenTotal={rest(losses)}
            maxAbs={maxAbs}
            positive={false}
          />
        </div>
      )}
    </div>
  );
}

export default function NetWorthGrowth({ history, accounts }: NetWorthGrowthProps) {
  const { fmt, mask } = useDisplayCurrency();
  const growth = buildNetWorthGrowth(history, YEARS);
  const [selected, setSelected] = useState<string | null>(null);
  const toggle = (key: string) => setSelected((cur) => (cur === key ? null : key));

  const periods = [
    ...growth.byYear.map((y) => ({ key: String(y.year), ...y })),
    { key: 'YTD', ...growth.ytd },
  ];
  const selectedPeriod = periods.find((p) => p.key === selected);

  // Chronological left to right, current (in-progress) year rightmost.
  const chartData = [
    ...growth.byYear.map((y) => ({
      label: String(y.year),
      pct: y.changePct !== null ? Math.round(y.changePct * 1000) / 10 : null,
      partial: false,
    })),
    {
      label: 'YTD',
      pct: growth.ytd.changePct !== null ? Math.round(growth.ytd.changePct * 1000) / 10 : null,
      partial: true,
    },
  ];
  const hasChartData = chartData.some((d) => d.pct !== null);

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-3 sm:grid-cols-6 gap-3">
        {periods.map((p) => (
          <GrowthTile
            key={p.key}
            label={p.key}
            change={p.change}
            changePct={p.changePct}
            emphasis={p.key === 'YTD'}
            selected={selected === p.key}
            onSelect={() => toggle(p.key)}
          />
        ))}
      </div>

      {selectedPeriod && (
        <ContributorPanel
          label={selectedPeriod.key === 'YTD' ? `${selectedPeriod.year} so far` : selectedPeriod.key}
          contributions={selectedPeriod.contributions}
          accounts={accounts}
        />
      )}

      {hasChartData && (
        <ResponsiveContainer width="100%" height={160}>
          <BarChart data={chartData}>
            <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#f3f4f6" />
            <XAxis dataKey="label" tick={{ fontSize: 11, fill: '#9ca3af' }} tickLine={false} axisLine={false} />
            <YAxis
              tickFormatter={(v: number) => mask(`${v}%`)}
              tick={{ fontSize: 10, fill: '#9ca3af' }}
              tickLine={false}
              axisLine={false}
              width={44}
            />
            <Tooltip
              formatter={(v: number | string) => (v === null || v === undefined ? 'No data' : mask(`${Number(v).toFixed(1)}%`))}
              contentStyle={{ borderRadius: '12px', border: '1px solid #f3f4f6', fontSize: '12px' }}
            />
            <Bar dataKey="pct" radius={[6, 6, 6, 6]}>
              {chartData.map((d, i) => {
                const color = d.pct === null ? '#e5e7eb' : d.pct >= 0 ? '#22c55e' : '#ef4444';
                return <Cell key={i} fill={color} fillOpacity={d.partial ? 0.5 : 1} />;
              })}
            </Bar>
          </BarChart>
        </ResponsiveContainer>
      )}

      {/* 5-year cumulative total */}
      {growth.cumulative.change !== null && growth.cumulative.changePct !== null && (
        <div className="pt-3 border-t border-gray-100 flex items-center justify-between">
          <p className="text-sm text-gray-500">
            {growth.cumulative.fromYear}–{growth.cumulative.toYear} total
          </p>
          <div className={`flex items-center gap-2 ${growth.cumulative.change >= 0 ? 'text-green-600' : 'text-red-500'}`}>
            {growth.cumulative.change >= 0
              ? <TrendingUp className="w-4 h-4 flex-shrink-0" />
              : <TrendingDown className="w-4 h-4 flex-shrink-0" />}
            <p className="text-base font-bold">{mask(formatPercent(growth.cumulative.changePct))}</p>
            <p className="text-sm font-semibold">{mask(fmt(growth.cumulative.change))}</p>
          </div>
        </div>
      )}
    </div>
  );
}
