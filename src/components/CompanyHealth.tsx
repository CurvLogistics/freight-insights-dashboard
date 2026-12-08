import { useMemo } from 'react';
import { HeartPulse, CalendarDays, CalendarRange, AlertCircle } from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { useData } from '@/context/DataContext';
import { aggregate, selectLoads, addDays, businessToday, daysInRange } from '@/lib/filters';
import { getComparisonWindow, type DateRange } from '@/lib/comparison';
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
 * Top of the Executive Overview: company health vs last year for the selected dates, then
 * week over week and month over month (fixed periods, independent of the date range).
 * Follows people / team / equipment / Booked-Locked filters; not the row clicks below.
 */
export default function CompanyHealth() {
  const { periodLoads, filters, viewMode } = useData();

  const data = useMemo(() => {
    const sum = (r: DateRange, scale = 1): Totals => {
      const a = aggregate(selectLoads(periodLoads, filters, r, viewMode));
      return { loads: a.loads * scale, revenue: a.revenue * scale, profit: a.profit * scale, margin: a.margin };
    };

    // vs last year: selected range vs the same dates last year
    const range = filters.dateRange;
    const w = getComparisonWindow(range, 'yoy', periodLoads);
    const yoyCur = sum(range);
    let yoyPrev: Totals | null = null;
    let yoyNote: string | null = null;
    if (w.range && w.covered) yoyPrev = sum(w.range);
    else if (w.range && w.partial) {
      yoyPrev = sum(w.partial.range, w.partial.scale);
      yoyNote = `Only ${w.partial.coveredDays} of ${w.partial.totalDays} days last year are in our data, so last year is scaled up (estimate). Margin is not scaled.`;
    } else yoyNote = w.reason;

    const today = businessToday();
    const week = laneCompareRanges('lastWeek', today);
    const month = monthRanges(today);
    return {
      yoy: { cur: yoyCur, prev: yoyPrev, prevRange: w.range, note: yoyNote },
      week: { ...week, cur: sum(week.a), prev: sum(week.b) },
      month: { ...month, cur: sum(month.a), prev: sum(month.b) },
    };
  }, [periodLoads, filters, viewMode]);

  const { yoy, week, month } = data;

  return (
    <div className="space-y-4">
      <Card className="border-primary/40 bg-primary/5">
        <CardHeader className="pb-2">
          <CardTitle className="text-base font-semibold flex items-center gap-2">
            <HeartPulse className="w-4 h-4 text-primary" />
            Company health vs last year
          </CardTitle>
          <p className="text-xs text-muted-foreground">
            {dates(filters.dateRange)} ({daysInRange(filters.dateRange)} days)
            {yoy.prevRange && <> vs {dates(yoy.prevRange)}</>} · selected date range, same filters
          </p>
        </CardHeader>
        <CardContent>
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            {METRICS.map(m => (
              <div key={m.key}>
                <div className="text-xs text-muted-foreground font-medium uppercase tracking-wide">{m.label}</div>
                <div className="text-3xl font-bold font-mono mt-1">{show(yoy.cur, m.key)}</div>
                <div className="text-xs mt-1">
                  <Delta cur={yoy.cur[m.key]} prev={yoy.prev ? yoy.prev[m.key] : null} kind={m.kind} />
                </div>
                {yoy.prev && (
                  <div className="text-[11px] text-muted-foreground mt-0.5">Last year: {show(yoy.prev, m.key)}</div>
                )}
              </div>
            ))}
          </div>
          {yoy.note && (
            <p className="text-[11px] text-warning mt-3 flex items-start gap-1">
              <AlertCircle className="w-3.5 h-3.5 mt-0.5 shrink-0" />{yoy.note}
            </p>
          )}
        </CardContent>
      </Card>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <PeriodCard icon={CalendarDays} title="Week over week · last full week (Mon–Sun)" cur={week.cur} prev={week.prev} a={week.a} b={week.b} />
        <PeriodCard icon={CalendarRange} title="Month over month · last full month" cur={month.cur} prev={month.prev} a={month.a} b={month.b} />
      </div>
    </div>
  );
}
