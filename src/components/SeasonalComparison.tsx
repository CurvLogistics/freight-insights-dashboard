import { useMemo, useState } from 'react';
import { CalendarRange } from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { useData } from '@/context/DataContext';
import { formatUSDate } from '@/lib/dates';
import { compareMonth, monthLabel, monthsWithData } from '@/lib/seasonal';

const money = (n: number) => `$${Math.round(n).toLocaleString('en-US')}`;
const compact = (n: number) => (Math.abs(n) >= 1_000_000 ? `$${(n / 1_000_000).toFixed(2)}M` : money(n));

function Change({ cur, prev, kind }: { cur: number; prev: number; kind: 'count' | 'money' | 'pct' }) {
  if (kind !== 'pct' && !(prev > 0)) return <span className="text-muted-foreground">no data last year</span>;
  const diff = cur - prev;
  const color = diff > 0 ? 'text-success' : diff < 0 ? 'text-destructive' : 'text-muted-foreground';
  const sign = diff > 0 ? '+' : diff < 0 ? '−' : '';
  const abs = Math.abs(diff);
  const text = kind === 'pct' ? `${sign}${abs.toFixed(1)}pp`
    : `${sign}${kind === 'money' ? compact(abs) : Math.round(abs).toLocaleString('en-US')} / ${sign}${Math.abs((diff / prev) * 100).toFixed(0)}%`;
  return <span className={`font-medium ${color}`}>{diff > 0 ? '↑' : diff < 0 ? '↓' : '–'} {text}</span>;
}

/**
 * Seasonal view: one calendar month vs the same month last year (e.g. November 2026 vs November 2025).
 * Uses every toolbar filter except the date range, so it works for a person, group or team too.
 */
export default function SeasonalComparison() {
  const { periodLoads, filters, viewMode, apiStart } = useData();
  const months = useMemo(() => monthsWithData(periodLoads), [periodLoads]);
  // Months that have a last-year month inside our data, newest first.
  const comparable = useMemo(() => months.filter(m => months.includes(`${Number(m.slice(0, 4)) - 1}${m.slice(4)}`)), [months]);
  const [picked, setPicked] = useState<string | null>(null);
  const month = picked && comparable.includes(picked) ? picked : comparable[0];

  const c = useMemo(
    () => (month ? compareMonth(periodLoads, filters, viewMode, month) : null),
    [periodLoads, filters, viewMode, month],
  );
  if (!c) return null;

  const personFilter = filters.owners.length > 0;
  const lastYearFromCsv = !!apiStart && c.lastYearRange.start < apiStart;
  const rows: { label: string; cur: string; prev: string; change: JSX.Element }[] = [
    { label: 'Loads', cur: c.cur.loads.toLocaleString('en-US'), prev: c.prev.loads.toLocaleString('en-US'), change: <Change cur={c.cur.loads} prev={c.prev.loads} kind="count" /> },
    { label: 'Revenue', cur: compact(c.cur.revenue), prev: compact(c.prev.revenue), change: <Change cur={c.cur.revenue} prev={c.prev.revenue} kind="money" /> },
    { label: 'Gross profit', cur: compact(c.cur.profit), prev: compact(c.prev.profit), change: <Change cur={c.cur.profit} prev={c.prev.profit} kind="money" /> },
    { label: 'Margin', cur: `${c.cur.margin.toFixed(1)}%`, prev: c.prev.loads ? `${c.prev.margin.toFixed(1)}%` : '—', change: c.prev.loads ? <Change cur={c.cur.margin} prev={c.prev.margin} kind="pct" /> : <span className="text-muted-foreground">—</span> },
  ];

  return (
    <Card>
      <CardHeader className="pb-3">
        <div className="flex items-center justify-between flex-wrap gap-2">
          <CardTitle className="text-sm font-medium flex items-center gap-2">
            <CalendarRange className="w-4 h-4 text-primary" />
            Same month, year over year
          </CardTitle>
          <Select value={month} onValueChange={setPicked}>
            <SelectTrigger className="h-8 w-52 text-xs"><SelectValue /></SelectTrigger>
            <SelectContent>
              {comparable.map(m => (
                <SelectItem key={m} value={m} className="text-xs">
                  {monthLabel(m)} vs {monthLabel(`${Number(m.slice(0, 4)) - 1}${m.slice(4)}`).split(' ')[1]}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <p className="text-xs text-muted-foreground">
          {formatUSDate(c.range.start)} – {formatUSDate(c.range.end)} vs {formatUSDate(c.lastYearRange.start)} – {formatUSDate(c.lastYearRange.end)}
          {c.toDate && ' (month to date, same days last year)'}. Uses every filter except the date range.
        </p>
      </CardHeader>
      <CardContent className="p-0">
        <table className="w-full text-sm">
          <thead>
            <tr className="text-xs text-muted-foreground border-b bg-muted/30">
              <th className="text-left font-medium py-2 px-4"></th>
              <th className="text-right font-medium py-2 px-4">{monthLabel(c.month)}</th>
              <th className="text-right font-medium py-2 px-4">{monthLabel(c.lastYearMonth)}</th>
              <th className="text-right font-medium py-2 px-4">Change</th>
            </tr>
          </thead>
          <tbody>
            {rows.map(r => (
              <tr key={r.label} className="border-b last:border-0">
                <td className={`py-2 px-4 ${r.label === 'Loads' ? 'font-semibold' : ''}`}>{r.label}</td>
                <td className={`py-2 px-4 text-right font-mono ${r.label === 'Loads' ? 'font-semibold' : ''}`}>{r.cur}</td>
                <td className="py-2 px-4 text-right font-mono text-muted-foreground">{r.prev}</td>
                <td className="py-2 px-4 text-right text-xs">{r.change}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {(!c.lastYearCovered || (personFilter && lastYearFromCsv)) && (
          <p className="text-[11px] text-warning px-4 py-2 border-t">
            {!c.lastYearCovered
              ? 'Last year’s month starts before our data, so its numbers are incomplete.'
              : 'Most imported loads from last year have no sales rep (Turvo shows “TurvoBot”), so per-person numbers for last year are incomplete. Team totals are complete.'}
          </p>
        )}
      </CardContent>
    </Card>
  );
}
