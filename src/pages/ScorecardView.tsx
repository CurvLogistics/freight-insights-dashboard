import { useEffect, useMemo, useState } from 'react';
import { CalendarCheck, Link2, AlertTriangle, LineChart, Users, Route, Truck } from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { useData } from '@/context/DataContext';
import { aggregate, selectLoads, addDays, businessToday, groupBy, customerShares, customerPart } from '@/lib/filters';
import { getDatasetBounds, type DateRange } from '@/lib/comparison';
import { mondayOf } from '@/lib/laneComparison';
import { formatUSDate, formatBusinessDateTime } from '@/lib/dates';
import type { ComputedLoad } from '@/types/loads';

/* ---------- helpers ---------- */

type Kpi = {
  loads: number; revenue: number; cost: number; profit: number; margin: number;
  /** GP per shipment, over loads that have revenue and carrier cost. */
  gpPer: number;
  /** Average carrier buy, over loads with a carrier cost. */
  avgBuy: number;
  finLoads: number; pending: number;
};

const kpiOf = (ls: ComputedLoad[]): Kpi => {
  const a = aggregate(ls);
  return {
    loads: a.loads, revenue: a.revenue, cost: a.cost, profit: a.profit, margin: a.margin,
    gpPer: a.finLoads ? a.profit / a.finLoads : 0, avgBuy: a.avgCost, finLoads: a.finLoads, pending: a.pendingLoads,
  };
};

const money = (n: number) => {
  const a = Math.abs(n), s = n < 0 ? '-' : '';
  return a >= 1_000_000 ? `${s}$${(a / 1_000_000).toFixed(2)}M` : `${s}$${Math.round(a).toLocaleString('en-US')}`;
};
const num = (n: number) => Math.round(n).toLocaleString('en-US');
const pct = (n: number) => `${n.toFixed(1)}%`;
const weekOf = (start: string): DateRange => ({ start, end: addDays(start, 6) });
const label = (r: DateRange) => `${formatUSDate(r.start)} – ${formatUSDate(r.end)}`;

/** ?week=YYYY-MM-DD from the URL (any day; snapped to its Monday), never after last full week. */
function readWeekParam(fallback: string): string {
  try {
    const w = new URLSearchParams(window.location.search).get('week');
    if (w && /^\d{4}-\d{2}-\d{2}$/.test(w)) {
      const m = mondayOf(w);
      return m <= fallback ? m : fallback;
    }
  } catch { /* no window */ }
  return fallback;
}

/** "↑ +12.3%" / "↓ −1.2pp". lowerIsBetter flips the colors; neutral keeps it grey. */
function Change({ cur, prev, kind, lowerIsBetter = false, neutral = false }: {
  cur: number; prev: number | null | undefined; kind: 'count' | 'money' | 'pct'; lowerIsBetter?: boolean; neutral?: boolean;
}) {
  if (prev == null) return <span className="text-muted-foreground">—</span>;
  if (kind !== 'pct' && !(prev > 0)) return <span className="text-muted-foreground">{cur > 0 ? 'new' : '—'}</span>;
  const diff = cur - prev;
  const good = lowerIsBetter ? diff < 0 : diff > 0;
  const color = neutral || Math.abs(diff) < 1e-9 ? 'text-muted-foreground' : good ? 'text-success' : 'text-destructive';
  const arrow = diff > 0 ? '↑' : diff < 0 ? '↓' : '–';
  const sign = diff > 0 ? '+' : diff < 0 ? '−' : '';
  const body = kind === 'pct' ? `${sign}${Math.abs(diff).toFixed(1)}pp` : `${sign}${Math.abs((diff / prev) * 100).toFixed(1)}%`;
  return <span className={`font-medium ${color}`}>{arrow} {body}</span>;
}

const KPI_DEFS: { key: keyof Kpi; label: string; kind: 'count' | 'money' | 'pct'; lowerIsBetter?: boolean; neutral?: boolean; tip?: string }[] = [
  { key: 'loads', label: 'Shipments', kind: 'count' },
  { key: 'revenue', label: 'Customer billing', kind: 'money' },
  { key: 'cost', label: 'Carrier cost', kind: 'money', neutral: true, tip: 'Loads with a carrier cost only. Rises with volume, so not colored.' },
  { key: 'profit', label: 'Gross profit', kind: 'money' },
  { key: 'margin', label: 'GP margin', kind: 'pct' },
  { key: 'gpPer', label: 'GP per shipment', kind: 'money', tip: 'Gross profit ÷ loads that have both revenue and carrier cost.' },
];
const showKpi = (k: Kpi, key: keyof Kpi) =>
  key === 'loads' ? num(k.loads) : key === 'margin' ? pct(k.margin) : money(k[key]);

/* ---------- page ---------- */

/**
 * Weekly Scorecard: one Mon–Sun week vs the week before and the same week last year
 * (52 weeks earlier, so Mon–Sun lines up). Same formulas as the Executive Overview.
 * Follows people / team / equipment / Booked-Locked filters; the date picker doesn't apply.
 * The URL keeps ?view=scorecard&week=… so a week can be shared as a link.
 */
export default function ScorecardView() {
  const { periodLoads, filters, viewMode, lastSyncedAt } = useData();

  const lastMonday = useMemo(() => addDays(mondayOf(businessToday()), -7), []);
  const weekOptions = useMemo(() => Array.from({ length: 26 }, (_, i) => addDays(lastMonday, -7 * i)), [lastMonday]);
  const [weekStart, setWeekStart] = useState(() => readWeekParam(lastMonday));
  const [laneMode, setLaneMode] = useState<'state' | 'lane'>('state');
  const [copied, setCopied] = useState(false);

  // Keep the week in the address bar (shareable link); clean it up when leaving the page.
  useEffect(() => {
    const url = new URL(window.location.href);
    url.searchParams.set('view', 'scorecard');
    url.searchParams.set('week', weekStart);
    window.history.replaceState(null, '', url);
    return () => {
      const u = new URL(window.location.href);
      u.searchParams.delete('view');
      u.searchParams.delete('week');
      window.history.replaceState(null, '', u);
    };
  }, [weekStart]);

  const d = useMemo(() => {
    const sel = (r: DateRange) => selectLoads(periodLoads, filters, r, viewMode);
    const curR = weekOf(weekStart);
    const prevR = weekOf(addDays(weekStart, -7));
    const lyR = weekOf(addDays(weekStart, -364));
    const { min } = getDatasetBounds(periodLoads);
    const hasLy = !!min && lyR.start >= min;

    const cur = sel(curR), prev = sel(prevR), ly = hasLy ? sel(lyR) : null;
    const k = kpiOf(cur), kp = kpiOf(prev), kl = ly ? kpiOf(ly) : null;

    // 5-week trend, ending with the selected week
    const trend = [4, 3, 2, 1, 0].map(i => { const r = weekOf(addDays(weekStart, -7 * i)); return { r, k: kpiOf(sel(r)) }; });
    const prior4 = trend.slice(0, 4).map(t => t.k);
    const avgLoads4 = prior4.reduce((s, x) => s + x.loads, 0) / 4;
    const fin4 = prior4.reduce((s, x) => s + x.finLoads, 0);
    const avgBuy4 = fin4 ? prior4.reduce((s, x) => s + x.cost, 0) / fin4 : 0;

    // Customers (split-billed loads count for each customer, with their own share)
    const byCustomer = (ls: ComputedLoad[]) =>
      groupBy(ls.flatMap(l => customerShares(l).map(s => customerPart(l, s))) as ComputedLoad[], l => (l.customerName || 'Unknown').trim().toUpperCase());
    const cC = byCustomer(cur), cP = byCustomer(prev), cL = ly ? byCustomer(ly) : null;
    const customers = [...new Set([...cC.keys(), ...cP.keys()])]
      .map(key => ({
        name: (cC.get(key) ?? cP.get(key))?.[0]?.customerName || 'Unknown',
        c: kpiOf(cC.get(key) ?? []),
        p: kpiOf(cP.get(key) ?? []),
        lyLoads: cL ? (cL.get(key)?.length ?? 0) : null,
      }))
      .sort((a, b) => b.c.loads - a.c.loads || b.p.loads - a.p.loads);

    // Lanes: state-to-state groups ("CA → NY") or exact city-to-city lanes
    const laneKey = (l: ComputedLoad) => (laneMode === 'state' ? l.stateLane : l.lane) || 'Unknown';
    const lP = groupBy(prev, laneKey);
    const lanes = [...groupBy(cur, laneKey).entries()]
      .map(([lane, ls]) => {
        const buys = ls.map(l => aggregate([l])).filter(a => a.finLoads > 0).map(a => a.cost);
        return { lane, c: kpiOf(ls), p: kpiOf(lP.get(lane) ?? []), low: buys.length ? Math.min(...buys) : null, high: buys.length ? Math.max(...buys) : null };
      })
      .filter(r => r.c.loads >= 2)
      .sort((a, b) => b.c.loads - a.c.loads)
      .slice(0, 20);

    // Carriers (loads with a carrier cost)
    const byCarrier = (ls: ComputedLoad[]) =>
      [...groupBy(ls.filter(l => aggregate([l]).finLoads > 0), l => l.carrierName || 'No carrier').entries()]
        .map(([name, xs]) => ({ name, k: kpiOf(xs) }))
        .sort((a, b) => b.k.cost - a.k.cost);
    const carC = byCarrier(cur), carP = byCarrier(prev);
    const top5 = (cs: { k: Kpi }[]) => {
      const total = cs.reduce((s, c) => s + c.k.cost, 0);
      return total ? (cs.slice(0, 5).reduce((s, c) => s + c.k.cost, 0) / total) * 100 : 0;
    };

    // Watch list: things worth a look, all from the numbers above
    const watch: string[] = [];
    const losing = [...groupBy(cur, l => l.lane || 'Unknown').entries()]
      .map(([lane, ls]) => ({ lane, a: aggregate(ls) }))
      .filter(x => x.a.finLoads > 0 && x.a.profit < 0)
      .sort((a, b) => a.a.profit - b.a.profit);
    if (losing.length) {
      watch.push(`${losing.length} lane${losing.length === 1 ? '' : 's'} lost money: ${losing.slice(0, 3).map(x => `${x.lane} (${money(x.a.profit)})`).join(', ')}${losing.length > 3 ? ', …' : ''}`);
    }
    if (kp.gpPer > 0 && k.gpPer < kp.gpPer) {
      watch.push(`GP per shipment down ${money(kp.gpPer - k.gpPer)} (${((k.gpPer / kp.gpPer - 1) * 100).toFixed(1)}%) while total GP ${k.profit >= kp.profit ? 'rose' : 'fell'}.`);
    }
    if (cL) {
      customers
        .filter(c => (c.lyLoads ?? 0) >= 5 && c.c.loads < (c.lyLoads ?? 0) * 0.8)
        .slice(0, 3)
        .forEach(c => watch.push(`${c.name}: ${c.c.loads} loads vs ${c.lyLoads} the same week last year.`));
    }
    if (k.pending) watch.push(`${k.pending} load${k.pending === 1 ? '' : 's'} with no carrier cost yet (in billing, not in GP).`);
    const noRev = cur.filter(l => !l.revenue).length;
    if (noRev) watch.push(`${noRev} load${noRev === 1 ? '' : 's'} with no revenue.`);

    return {
      curR, prevR, lyR, hasLy, k, kp, kl, trend, avgLoads4, avgBuy4,
      customers: customers.slice(0, 15), lanes, carC: carC.slice(0, 10), top5Cur: top5(carC), top5Prev: top5(carP), watch,
    };
  }, [periodLoads, filters, viewMode, weekStart, laneMode]);

  const copyLink = () => {
    void navigator.clipboard?.writeText(window.location.href);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };

  return (
    <div className="space-y-6 animate-fade-in">
      {/* Header */}
      <div className="flex items-start justify-between flex-wrap gap-3">
        <div>
          <h2 className="text-2xl font-bold flex items-center gap-2">
            <CalendarCheck className="w-6 h-6 text-primary" /> Weekly Scorecard
          </h2>
          <p className="text-sm text-muted-foreground mt-1">
            {label(d.curR)} vs prior week ({label(d.prevR)}) and same week last year ({d.hasLy ? label(d.lyR) : 'not in our data'}).
          </p>
          <p className="text-xs text-muted-foreground">
            Turvo data{lastSyncedAt ? ` as of ${formatBusinessDateTime(lastSyncedAt)}` : ''} · uses the people / team / equipment filters; the date picker doesn't apply here.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Select value={weekStart} onValueChange={setWeekStart}>
            <SelectTrigger className="h-9 w-56 text-xs" aria-label="Week"><SelectValue /></SelectTrigger>
            <SelectContent>
              {weekOptions.map(w => (
                <SelectItem key={w} value={w} className="text-xs">
                  {label(weekOf(w))}{w === lastMonday ? ' (last week)' : ''}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <button type="button" onClick={copyLink}
            className="h-9 px-3 rounded-md border text-xs font-medium flex items-center gap-1.5 hover:bg-muted">
            <Link2 className="w-3.5 h-3.5" /> {copied ? 'Copied' : 'Copy link'}
          </button>
        </div>
      </div>

      {d.k.loads === 0 ? (
        <Card><CardContent className="py-10 text-center text-sm text-muted-foreground">No loads this week for the current filters.</CardContent></Card>
      ) : (
        <>
          {/* KPIs */}
          <div className="grid grid-cols-2 lg:grid-cols-3 xl:grid-cols-6 gap-4">
            {KPI_DEFS.map(m => (
              <Card key={m.key}>
                <CardContent className="p-4">
                  <div className="text-xs text-muted-foreground font-medium uppercase tracking-wide" title={m.tip}>{m.label}</div>
                  <div className="text-2xl font-bold font-mono mt-1 whitespace-nowrap">{showKpi(d.k, m.key)}</div>
                  <div className="text-xs mt-1">
                    <Change cur={d.k[m.key]} prev={d.kp[m.key]} kind={m.kind} lowerIsBetter={m.lowerIsBetter} neutral={m.neutral} />
                    <span className="text-muted-foreground"> vs prior wk ({showKpi(d.kp, m.key)})</span>
                  </div>
                  <div className="text-xs mt-0.5">
                    {d.kl ? (
                      <>
                        <Change cur={d.k[m.key]} prev={d.kl[m.key]} kind={m.kind} lowerIsBetter={m.lowerIsBetter} neutral={m.neutral} />
                        <span className="text-muted-foreground"> vs same wk LY ({showKpi(d.kl, m.key)})</span>
                      </>
                    ) : <span className="text-muted-foreground">Same week last year: no data</span>}
                  </div>
                </CardContent>
              </Card>
            ))}
          </div>

          {/* Watch list */}
          <Card className="border-warning/40">
            <CardHeader className="pb-2">
              <CardTitle className="text-sm font-medium flex items-center gap-2">
                <AlertTriangle className="w-4 h-4 text-warning" /> Watch list
              </CardTitle>
            </CardHeader>
            <CardContent>
              {d.watch.length === 0 ? (
                <p className="text-sm text-muted-foreground">Nothing flagged this week.</p>
              ) : (
                <ul className="space-y-1 text-sm">
                  {d.watch.map((w, i) => (
                    <li key={i} className="flex items-start gap-2">
                      <span className="mt-1.5 w-1.5 h-1.5 rounded-full bg-warning shrink-0" />{w}
                    </li>
                  ))}
                </ul>
              )}
            </CardContent>
          </Card>

          {/* 5-week trend */}
          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="text-sm font-medium flex items-center gap-2"><LineChart className="w-4 h-4 text-primary" /> 5-week trend</CardTitle>
              <p className="text-xs text-muted-foreground">
                Volume vs prior 4-week average: <Change cur={d.k.loads} prev={d.avgLoads4} kind="count" />
                {' · '}Avg carrier buy vs prior 4-week weighted average: <Change cur={d.k.avgBuy} prev={d.avgBuy4} kind="money" lowerIsBetter />
              </p>
            </CardHeader>
            <CardContent className="p-0 overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="text-xs text-muted-foreground border-b bg-muted/30">
                    <th className="text-left font-medium py-2 px-4">Week of</th>
                    {d.trend.map(t => <th key={t.r.start} className="text-right font-medium py-2 px-4">{formatUSDate(t.r.start).slice(0, 5)}</th>)}
                  </tr>
                </thead>
                <tbody>
                  {([['Shipments', 'loads'], ['Billing', 'revenue'], ['Gross profit', 'profit'], ['GP margin', 'margin'], ['Avg carrier buy', 'avgBuy']] as [string, keyof Kpi][]).map(([lbl, key]) => (
                    <tr key={key} className="border-b last:border-0">
                      <td className="py-2 px-4">{lbl}</td>
                      {d.trend.map((t, i) => (
                        <td key={t.r.start} className={`py-2 px-4 text-right font-mono ${i === 4 ? 'font-semibold' : 'text-muted-foreground'}`}>{showKpi(t.k, key)}</td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </CardContent>
          </Card>

          {/* Customers */}
          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="text-sm font-medium flex items-center gap-2"><Users className="w-4 h-4 text-primary" /> Customers</CardTitle>
              <p className="text-xs text-muted-foreground">Top 15 by loads. A load billed to two customers counts for each.</p>
            </CardHeader>
            <CardContent className="p-0 overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="text-xs text-muted-foreground border-b bg-muted/30">
                    <th className="text-left font-medium py-2 px-4">Customer</th>
                    <th className="text-right font-medium py-2 px-3">Loads</th>
                    <th className="text-right font-medium py-2 px-3">Prior wk</th>
                    <th className="text-right font-medium py-2 px-3">Change</th>
                    {d.hasLy && <th className="text-right font-medium py-2 px-3">Same wk LY</th>}
                    <th className="text-right font-medium py-2 px-3">Billing</th>
                    <th className="text-right font-medium py-2 px-3">GP</th>
                    <th className="text-right font-medium py-2 px-3">Margin</th>
                    <th className="text-right font-medium py-2 px-3">Carrier spend</th>
                    <th className="text-right font-medium py-2 px-3">Avg buy</th>
                    <th className="text-right font-medium py-2 px-4">vs prior</th>
                  </tr>
                </thead>
                <tbody>
                  {d.customers.map(c => (
                    <tr key={c.name} className="border-b last:border-0">
                      <td className="py-2 px-4 max-w-[220px] truncate" title={c.name}>{c.name}</td>
                      <td className="py-2 px-3 text-right font-mono font-semibold">{c.c.loads}</td>
                      <td className="py-2 px-3 text-right font-mono text-muted-foreground">{c.p.loads}</td>
                      <td className="py-2 px-3 text-right text-xs"><Change cur={c.c.loads} prev={c.p.loads} kind="count" /></td>
                      {d.hasLy && <td className="py-2 px-3 text-right font-mono text-muted-foreground">{c.lyLoads ?? '—'}</td>}
                      <td className="py-2 px-3 text-right font-mono">{money(c.c.revenue)}</td>
                      <td className={`py-2 px-3 text-right font-mono ${c.c.profit < 0 ? 'text-destructive font-semibold' : ''}`}>{money(c.c.profit)}</td>
                      <td className="py-2 px-3 text-right font-mono">{c.c.finLoads ? pct(c.c.margin) : '—'}</td>
                      <td className="py-2 px-3 text-right font-mono">{money(c.c.cost)}</td>
                      <td className="py-2 px-3 text-right font-mono">{c.c.finLoads ? money(c.c.avgBuy) : '—'}</td>
                      <td className="py-2 px-4 text-right text-xs">{c.c.finLoads && c.p.finLoads ? <Change cur={c.c.avgBuy} prev={c.p.avgBuy} kind="money" lowerIsBetter /> : '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </CardContent>
          </Card>

          {/* Lanes */}
          <Card>
            <CardHeader className="pb-2">
              <div className="flex items-center justify-between flex-wrap gap-2">
                <CardTitle className="text-sm font-medium flex items-center gap-2"><Route className="w-4 h-4 text-primary" /> Lane pricing</CardTitle>
                <div className="flex gap-1 text-xs">
                  {(['state', 'lane'] as const).map(m => (
                    <button key={m} type="button" onClick={() => setLaneMode(m)}
                      className={`px-2.5 py-1 rounded-md border ${laneMode === m ? 'bg-primary text-primary-foreground border-primary' : 'hover:bg-muted'}`}>
                      {m === 'state' ? 'By state (CA → NY)' : 'By exact lane'}
                    </button>
                  ))}
                </div>
              </div>
              <p className="text-xs text-muted-foreground">Lanes with 2+ loads this week. Average carrier buy vs prior week; stops, equipment and urgency still vary.</p>
            </CardHeader>
            <CardContent className="p-0 overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="text-xs text-muted-foreground border-b bg-muted/30">
                    <th className="text-left font-medium py-2 px-4">Lane</th>
                    <th className="text-right font-medium py-2 px-3">Loads</th>
                    <th className="text-right font-medium py-2 px-3">Prior wk</th>
                    <th className="text-right font-medium py-2 px-3">Avg buy</th>
                    <th className="text-right font-medium py-2 px-3">Prior avg</th>
                    <th className="text-right font-medium py-2 px-3">Change</th>
                    <th className="text-right font-medium py-2 px-3">Low – high</th>
                    <th className="text-right font-medium py-2 px-4">Margin</th>
                  </tr>
                </thead>
                <tbody>
                  {d.lanes.length === 0 && (
                    <tr><td colSpan={8} className="py-6 text-center text-xs text-muted-foreground">No lane with 2+ loads this week.</td></tr>
                  )}
                  {d.lanes.map(l => (
                    <tr key={l.lane} className="border-b last:border-0">
                      <td className="py-2 px-4 max-w-[240px] truncate" title={l.lane}>{l.lane}</td>
                      <td className="py-2 px-3 text-right font-mono font-semibold">{l.c.loads}</td>
                      <td className="py-2 px-3 text-right font-mono text-muted-foreground">{l.p.loads}</td>
                      <td className="py-2 px-3 text-right font-mono">{l.c.finLoads ? money(l.c.avgBuy) : '—'}</td>
                      <td className="py-2 px-3 text-right font-mono text-muted-foreground">{l.p.finLoads ? money(l.p.avgBuy) : '—'}</td>
                      <td className="py-2 px-3 text-right text-xs">{l.c.finLoads && l.p.finLoads ? <Change cur={l.c.avgBuy} prev={l.p.avgBuy} kind="money" lowerIsBetter /> : '—'}</td>
                      <td className="py-2 px-3 text-right font-mono text-xs">{l.low != null ? `${money(l.low)} – ${money(l.high!)}` : '—'}</td>
                      <td className={`py-2 px-4 text-right font-mono ${l.c.profit < 0 ? 'text-destructive font-semibold' : ''}`}>{l.c.finLoads ? pct(l.c.margin) : '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </CardContent>
          </Card>

          {/* Carriers */}
          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="text-sm font-medium flex items-center gap-2"><Truck className="w-4 h-4 text-primary" /> Carriers</CardTitle>
              <p className="text-xs text-muted-foreground">
                Top 10 by spend. Top-5 spend concentration: <span className="font-medium text-foreground">{pct(d.top5Cur)}</span> this week vs {pct(d.top5Prev)} prior week.
              </p>
            </CardHeader>
            <CardContent className="p-0 overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="text-xs text-muted-foreground border-b bg-muted/30">
                    <th className="text-left font-medium py-2 px-4">Carrier</th>
                    <th className="text-right font-medium py-2 px-3">Moves</th>
                    <th className="text-right font-medium py-2 px-3">Spend</th>
                    <th className="text-right font-medium py-2 px-3">Avg buy</th>
                    <th className="text-right font-medium py-2 px-4">Margin on its loads</th>
                  </tr>
                </thead>
                <tbody>
                  {d.carC.map(c => (
                    <tr key={c.name} className="border-b last:border-0">
                      <td className="py-2 px-4 max-w-[240px] truncate" title={c.name}>{c.name}</td>
                      <td className="py-2 px-3 text-right font-mono">{c.k.loads}</td>
                      <td className="py-2 px-3 text-right font-mono">{money(c.k.cost)}</td>
                      <td className="py-2 px-3 text-right font-mono">{money(c.k.avgBuy)}</td>
                      <td className={`py-2 px-4 text-right font-mono ${c.k.profit < 0 ? 'text-destructive font-semibold' : ''}`}>{pct(c.k.margin)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </CardContent>
          </Card>
        </>
      )}
    </div>
  );
}
