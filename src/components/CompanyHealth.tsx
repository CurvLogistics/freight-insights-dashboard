import { useMemo } from 'react';
import { CalendarDays, CalendarRange } from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { useData } from '@/context/DataContext';
import { aggregate, selectLoads, addDays, businessToday, daysInRange } from '@/lib/filters';
import type { DateRange } from '@/lib/comparison';
import { laneCompareRanges } from '@/lib/laneComparison';
import { formatUSDate } from '@/lib/dates';

type Totals = { loads: number; revenue: number; profit: number; margin: number };

const money = (n: number) =>
  Math.abs(n) >= 1_000_000 ? `$${(n / 1_000_000).toFixed(2)}M` : `$${Math.round(n).toLocaleString('en-US')}`;
const dates = (r: DateRange) => `${formatUSDate(r.start)} – ${formatUSDate(r.end)}`;

/** Last full calendar month and the month before it, e.g. on 12/08: Nov 1–30 vs Oct 1–31. */
function monthRanges(today: string): { a: DateRange; b: DateRange } {
  const firstThis = `${today.slice(0, 7)}-01`;
  const aEnd = addDays(firstThis, -1);
  const aStart = `${aEnd.slice(0, 7)}-01`;
  const bEnd = addDays(aStart, -1);
  return { a: { start: aStart, end: aEnd }, b: { start: `${bEnd.slice(0, 7)}-01`, end: bEnd } };
}

function Delta({ cur, prev, kind }: { cur: number; prev: number | null; kind: 'count' | 'money' | 'pct' }) {
  if (prev == null) return <span className="text-muted-foreground">—</span>;
  if (kind !== 'pct' && !(prev > 0)) return <span className="text-muted-foreground">no data</span>;
  const diff = cur - prev;
  const color = diff > 0 ? 'text-success' : diff < 0 ? 'text-destructive' : 'text-muted-foreground';
  const arrow = diff > 0 ? '↑' : diff < 0 ? '↓' : '–';
  const sign = diff > 0 ? '+' : diff < 0 ? '−' : '';
  const abs = Math.abs(diff);
  const text = kind === 'pct'
    ? `${sign}${abs.toFixed(1)}pp`
    : `${sign}${kind === 'money' ? money(abs) : Math.round(abs).toLocaleString('en-US')} / ${sign}${Math.abs((diff / prev) * 100).toFixed(0)}%`;
  return <span className={`font-medium ${color}`}>{arrow} {text}</span>;
}

const METRICS: { key: keyof Totals; label: string; kind: 'count' | 'money' | 'pct' }[] = [
  { key: 'loads', label: 'Loads', kind: 'count' },
  { key: 'revenue', label: 'Revenue', kind: 'money' },
  { key: 'profit', label: 'Gross profit', kind: 'money' },
  { key: 'margin', label: 'Margin', kind: 'pct' },
];
const show = (t: Totals, key: keyof Totals) =>
  key === 'loads' ? Math.round(t.loads).toLocaleString('en-US') : key === 'margin' ? `${t.margin.toFixed(1)}%` : money(t[key]);

function PeriodCard({ icon: Icon, title, cur, prev, a, b }: {
  icon: React.ElementType; title: string; cur: Totals; prev: Totals; a: DateRange; b: DateRange;
}) {
  return (
    <Card>
      <CardHeader className="pb-2">
        <CardTitle className="text-sm font-medium flex items-center gap-2"><Icon className="w-4 h-4 text-primary" />{title}</CardTitle>
        <p className="text-xs text-muted-foreground">
          {dates(a)} ({daysInRange(a)} days) vs {dates(b)} ({daysInRange(b)} days)
        </p>
      </CardHeader>
      <CardContent className="p-0">
        <table className="w-full text-sm">
          <thead>
            <tr className="text-xs text-muted-foreground border-b bg-muted/30">
              <th className="text-left font-medium py-2 px-4"></th>
              <th className="text-right font-medium py-2 px-4">This period</th>
              <th className="text-right font-medium py-2 px-4">Before</th>
              <th className="text-right font-medium py-2 px-4">Change</th>
            </tr>
          </thead>
          <tbody>
            {METRICS.map(m => (
              <tr key={m.key} className="border-b last:border-0">
                <td className={`py-2 px-4 ${m.key === 'loads' ? 'font-semibold' : ''}`}>{m.label}</td>
                <td className="py-2 px-4 text-right font-mono">{show(cur, m.key)}</td>
                <td className="py-2 px-4 text-right font-mono text-muted-foreground">{prev.loads ? show(prev, m.key) : '—'}</td>
                <td className="py-2 px-4 text-right text-xs">
                  <Delta cur={cur[m.key]} prev={m.kind === 'pct' && !prev.loads ? null : prev[m.key]} kind={m.kind} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </CardContent>
    </Card>
  );
}

/**
 * Below the KPI cards: week over week (last full Mon–Sun week vs the week before) and
 * month over month (last full month vs the month before). Fixed periods, independent of the
 * date range. Follows people / team / equipment / Booked-Locked filters, not row clicks.
 */
export default function CompanyHealth() {
  const { periodLoads, filters, viewMode } = useData();

  const { week, month } = useMemo(() => {
    const sum = (r: DateRange): Totals => {
      const a = aggregate(selectLoads(periodLoads, filters, r, viewMode));
      return { loads: a.loads, revenue: a.revenue, profit: a.profit, margin: a.margin };
    };
    const today = businessToday();
    const w = laneCompareRanges('lastWeek', today);
    const m = monthRanges(today);
    return {
      week: { ...w, cur: sum(w.a), prev: sum(w.b) },
      month: { ...m, cur: sum(m.a), prev: sum(m.b) },
    };
  }, [periodLoads, filters, viewMode]);

  return (
    <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
      <PeriodCard icon={CalendarDays} title="Week over week · last full week (Mon–Sun)" cur={week.cur} prev={week.prev} a={week.a} b={week.b} />
      <PeriodCard icon={CalendarRange} title="Month over month · last full month" cur={month.cur} prev={month.prev} a={month.a} b={month.b} />
    </div>
  );
}
