import { useState, useCallback, useMemo } from 'react';
import { useData } from '@/context/DataContext';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { TrendingUp, TrendingDown, DollarSign, Package, BarChart3, AlertCircle, X } from 'lucide-react';
import InfoTip from '@/components/InfoTip';
import { METRIC_INFO } from '@/lib/metricInfo';
import { DataTrustBadge, DataWarnings } from '@/components/DataTrust';
import type { TrustLevel } from '@/components/DataTrust';
import { BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, LineChart, Line, LabelList } from 'recharts';
import InteractiveRankTable, { DEFAULT_QUICK_SORTS } from '@/components/InteractiveRankTable';
import ComparisonRankTable, { ComparisonRow } from '@/components/ComparisonRankTable';
import BusinessIntelligence from '@/components/BusinessIntelligence';
import SeasonalComparison from '@/components/SeasonalComparison';
import CompanyHealth from '@/components/CompanyHealth';
import { ESTIMATED_PERSON_NOTE, countEstimated } from '@/lib/history';
import { finRev, finCost, isRatePending, DATA_QUALITY_CHECKS, getDataQualityLoads, computeDataQuality, type DataQualityIssue } from '@/lib/computeLoads';
import LoadListDrawer, { type ExtraColumn } from '@/components/LoadListDrawer';
import MarginLosses from '@/components/MarginLosses';
import { aggregate, groupBy, shipDate, teamOf, ownerOf, applyFocus, splitByCustomer, matchesFilters, selectLoads, minRankLoads, MIN_CUSTOMER_LOADS, daysInRange, VIEW_MODE_HELP, type Focus } from '@/lib/filters';
import { formatUSShortDate, formatUSDate } from '@/lib/dates';
import { getDatasetBounds, getComparisonWindow } from '@/lib/comparison';
import { LANE_COMPARE_PRESETS, laneCompareRanges, type LaneComparePreset, type LaneCompareRanges } from '@/lib/laneComparison';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import DateInputUS from '@/components/DateInputUS';

const fmt = (n?: number) => n != null ? `$${Math.round(n).toLocaleString('en-US')}` : '—';
const pct = (n?: number) => n != null ? `${n.toFixed(1)}%` : '—';
const fmtCompact = (n: number) => {
  const abs = Math.abs(n);
  if (abs >= 1_000_000) return `$${(n / 1_000_000).toFixed(1)}M`;
  if (abs >= 1_000) return `$${(n / 1_000).toFixed(0)}K`;
  return `$${Math.round(n).toLocaleString('en-US')}`;
};
/** KPI card value: $1M+ as $5.31M so it fits the card; the exact amount shows on hover. */
const fmtKpi = (n: number) => (Math.abs(n) >= 1_000_000 ? `${n < 0 ? '-' : ''}$${(Math.abs(n) / 1_000_000).toFixed(2)}M` : fmt(n));
/** Per-load profit / margin in load lists. Loads with no carrier cost yet show "—". */
const loadFin = (l: Parameters<typeof aggregate>[0][number]) => aggregate([l]);
const PROFIT_COLUMNS: ExtraColumn[] = [
  {
    label: 'Profit', align: 'right',
    render: l => { const a = loadFin(l); return a.finLoads ? <span className={a.profit < 0 ? 'text-destructive font-semibold' : ''}>{fmt(a.profit)}</span> : '—'; },
    csv: l => { const a = loadFin(l); return a.finLoads ? Math.round(a.profit) : ''; },
  },
  {
    label: 'Margin', align: 'right',
    render: l => { const a = loadFin(l); return a.finLoads ? <span className={a.profit < 0 ? 'text-destructive font-semibold' : ''}>{pct(a.margin)}</span> : '—'; },
    csv: l => { const a = loadFin(l); return a.finLoads ? a.margin.toFixed(1) : ''; },
  },
];
const rangeLabel = (r: { start: string; end: string }) => `${formatUSDate(r.start)} – ${formatUSDate(r.end)}`;

const SHOW_BROKER_COMPARISON = false;

export default function DashboardView() {
  const { loads, prevLoads, compWindow, kpiPrev, rawLoads, periodLoads, comparisonMode, viewMode, filters, setFilters, setTimeframePreset } = useData();
  const [dashFilter, setDashFilter] = useState<Focus>(null);
  // Lane click → list of that lane's loads (RPT: drill into a lane). 'period' = the page's date
  // range (Lanes table); 'compare' = Lane Comparison's own two date ranges.
  const [laneDrawer, setLaneDrawer] = useState<{ lane: string; source: 'period' | 'compare' } | null>(null);

  // A row click (customer / broker / lane) filters EVERY section on this page, including
  // Business Intelligence below — before, only the KPIs and charts followed it.
    // A customer click keeps only that customer's part of split-billed loads (applyFocus).
  const filteredLoads = useMemo(() => applyFocus(loads, dashFilter), [loads, dashFilter]);
  const filteredPrevLoads = useMemo(() => applyFocus(prevLoads, dashFilter), [prevLoads, dashFilter]);

  const cur = aggregate(filteredLoads);
  const totalLoads = cur.loads, totalRevenue = cur.revenue, totalProfit = cur.profit, avgMargin = cur.margin;
  const pendingPlural = cur.pendingLoads === 1 ? 'load' : 'loads';
  const revenueNote = cur.pendingLoads ? `incl. ${fmtCompact(cur.pendingRevenue)} on ${cur.pendingLoads} ${pendingPlural} with no carrier cost yet` : undefined;
  const profitNote = cur.pendingLoads ? `excl. ${cur.pendingLoads} ${pendingPlural} with no carrier cost yet (${fmtCompact(cur.pendingRevenue)} revenue)` : undefined;

  // Comparison period KPI metrics: the same number of days right before (or the same dates last year).
  // When the window is only mostly synced (e.g. Rolling 90 with history a few days short), totals are
  // scaled up from the synced days so the cards still answer "is this number good?".
  const kpiPrevLoads = useMemo(() => (kpiPrev ? applyFocus(kpiPrev.loads, dashFilter) : []), [kpiPrev, dashFilter]);
  const prevPeriodMetrics = useMemo(() => {
    if (!kpiPrev || kpiPrevLoads.length === 0) return null;
    const a = aggregate(kpiPrevLoads);
    const k = kpiPrev.scale;
    const modeLabel = comparisonMode === 'yoy' ? 'vs last year' : `vs prior ${kpiPrev.totalDays}d`;
    const dates = `${formatUSDate(kpiPrev.range.start)} – ${formatUSDate(kpiPrev.range.end)}`;
    const title = kpiPrev.coveredDays != null
      ? `Compared with ${dates}. Only ${kpiPrev.coveredDays} of those ${kpiPrev.totalDays} days are synced, so loads, revenue and profit are scaled up to ${kpiPrev.totalDays} days (estimate). Margin % is not scaled.`
      : `Compared with ${dates} (${kpiPrev.totalDays} days, same filters).`;
    return {
      revenue: a.revenue * k, profit: a.profit * k, margin: a.margin, loads: a.loads * k,
      modeLabel: kpiPrev.coveredDays != null ? `${modeLabel} (est.)` : modeLabel, title,
    };
  }, [kpiPrev, kpiPrevLoads, comparisonMode]);

  // Same period last year for whatever dates are selected (e.g. Rolling 7 → the same 7 days last year),
  // shown on the KPI cards next to the main comparison. When the toggle is already "same period last
  // year", the main line is that comparison, so this second line is skipped.
  const yoyWindow = useMemo(() => getComparisonWindow(filters.dateRange, 'yoy', periodLoads), [filters.dateRange, periodLoads]);
  const yoyMetrics = useMemo(() => {
    if (comparisonMode === 'yoy') return null;
    const { range, covered, partial } = yoyWindow;
    if (!range || (!covered && !partial)) return null;
    const ls = applyFocus(selectLoads(periodLoads, filters, covered ? range : partial!.range, viewMode), dashFilter);
    if (ls.length === 0) return null;
    const a = aggregate(ls);
    const k = covered ? 1 : partial!.scale;
    const dates = `${formatUSDate(range.start)} – ${formatUSDate(range.end)}`;
    const title = covered
      ? `Same period last year: ${dates} (${daysInRange(range)} days, same filters).`
      : `Same period last year: ${dates}. Only ${partial!.coveredDays} of those ${partial!.totalDays} days are synced, so loads, revenue and profit are scaled up to ${partial!.totalDays} days (estimate). Margin % is not scaled.`;
    return {
      revenue: a.revenue * k, profit: a.profit * k, margin: a.margin, loads: a.loads * k,
      label: covered ? 'vs same period last year' : 'vs same period last year (est.)', title,
    };
  }, [comparisonMode, yoyWindow, periodLoads, filters, viewMode, dashFilter]);

  // Build comparison rows for entities
  const buildComparisonRows = useCallback((
    keyFnCur: (l: typeof loads[0]) => string,
    keyFnPrev: (l: typeof prevLoads[0]) => string,
    curData: typeof loads,
    prevData: typeof prevLoads,
  ): ComparisonRow[] => {
    const curMap = new Map<string, { loads: number; revenue: number; cost: number }>();
    curData.forEach(l => {
      const k = keyFnCur(l);
      const e = curMap.get(k) || { loads: 0, revenue: 0, cost: 0 };
      e.loads++; e.revenue += finRev(l); e.cost += finCost(l);
      curMap.set(k, e);
    });
    const prevMap = new Map<string, { loads: number; revenue: number; cost: number }>();
    prevData.forEach(l => {
      const k = keyFnPrev(l);
      const e = prevMap.get(k) || { loads: 0, revenue: 0, cost: 0 };
      e.loads++; e.revenue += finRev(l); e.cost += finCost(l);
      prevMap.set(k, e);
    });

    const allKeys = new Set([...curMap.keys(), ...prevMap.keys()]);
    const rows: ComparisonRow[] = [];
    allKeys.forEach(name => {
      const c = curMap.get(name) || { loads: 0, revenue: 0, cost: 0 };
      const p = prevMap.get(name) || { loads: 0, revenue: 0, cost: 0 };
      const profitCur = c.revenue - c.cost;
      const profitPrev = p.revenue - p.cost;
      const marginCur = c.revenue > 0 ? (profitCur / c.revenue) * 100 : 0;
      const marginPrev = p.revenue > 0 ? (profitPrev / p.revenue) * 100 : 0;
      rows.push({
        name,
        loadsCur: c.loads, loadsPrev: p.loads,
        revenueCur: c.revenue, revenuePrev: p.revenue,
        profitCur, profitPrev,
        marginCur, marginPrev,
      });
    });
    return rows;
  }, []);

  const hasPrev = prevLoads.length > 0;

  const compBrokers = useMemo(() =>
    SHOW_BROKER_COMPARISON && hasPrev ? buildComparisonRows(ownerOf, ownerOf, loads, prevLoads) : [],
    [hasPrev, loads, prevLoads, buildComparisonRows]);

  // Lane Comparison has its own two date ranges (RPT-09), default last full Mon–Sun week vs the week before. Same
  // owner / team / equipment / search filters and Booked-Locked mode as the rest of the page.
  const [lanePreset, setLanePreset] = useState<LaneComparePreset>('lastWeek');
  const [laneRanges, setLaneRanges] = useState<LaneCompareRanges>(() => laneCompareRanges('lastWeek'));
  const pickLanePreset = (p: LaneComparePreset) => {
    setLanePreset(p);
    if (p !== 'custom') setLaneRanges(laneCompareRanges(p));
  };
  const setLaneDate = (which: 'a' | 'b', side: 'start' | 'end', iso: string) => {
    setLanePreset('custom');
    setLaneRanges(r => ({ ...r, [which]: { ...r[which], [side]: iso } }));
  };
  const laneRangeError = laneRanges.a.start > laneRanges.a.end || laneRanges.b.start > laneRanges.b.end
    ? 'Each range needs a start date on or before its end date.' : null;
  const datasetStart = useMemo(() => getDatasetBounds(periodLoads).min, [periodLoads]);
  const compLanes = useMemo(() => {
    if (laneRangeError) return [];
    const a = selectLoads(periodLoads, filters, laneRanges.a, viewMode);
    const b = selectLoads(periodLoads, filters, laneRanges.b, viewMode);
    return buildComparisonRows(l => l.lane, l => l.lane, a, b);
  }, [periodLoads, filters, laneRanges, viewMode, laneRangeError, buildComparisonRows]);
  // Loads in either Lane Comparison range with carrier cost but no customer rate yet (left out of profit/margin).
  const laneRatePending = useMemo(() => {
    if (laneRangeError) return [];
    return [laneRanges.a, laneRanges.b].flatMap(r => selectLoads(periodLoads, filters, r, viewMode)).filter(isRatePending);
  }, [periodLoads, filters, laneRanges, viewMode, laneRangeError]);
  const laneDrawerData = useMemo(() => {
    if (!laneDrawer) return null;
    const { lane, source } = laneDrawer;
    if (source === 'period') {
      const ls = loads.filter(l => l.lane === lane);
      return { loads: ls, description: `${ls.length} loads, ${rangeLabel(filters.dateRange)}, current filters.` };
    }
    const a = selectLoads(periodLoads, filters, laneRanges.a, viewMode).filter(l => l.lane === lane);
    const b = selectLoads(periodLoads, filters, laneRanges.b, viewMode).filter(l => l.lane === lane);
    return {
      loads: [...a, ...b],
      description: `${a.length} loads ${rangeLabel(laneRanges.a)} (this period) and ${b.length} loads ${rangeLabel(laneRanges.b)} (compared to).`,
    };
  }, [laneDrawer, loads, periodLoads, filters, laneRanges, viewMode]);

  // Revenue trend
  const trendData = [...groupBy(filteredLoads.filter(l => shipDate(l)), l => shipDate(l)).entries()]
    .sort((a, b) => a[0].localeCompare(b[0]))
    .map(([date, ls]) => {
      const a = aggregate(ls);
      return { date: formatUSShortDate(date), revenue: a.revenue, profit: a.profit, margin: a.finRevenue > 0 ? a.margin : null };
    });
  const trendMaxRevenue = Math.max(0, ...trendData.map(t => t.revenue));
  const trendMinProfit = Math.min(0, ...trendData.map(t => t.profit));
  const trendAxisMin = trendMinProfit < -0.05 * trendMaxRevenue ? 'auto' : 0;

  // Team breakdown (team only, no broker fallback)
  const teamData = [...groupBy(filteredLoads, l => teamOf(l)).entries()]
    .map(([name, ls]) => { const a = aggregate(ls); return { name, loads: a.loads, revenue: a.revenue, profit: a.profit, margin: a.margin }; })
    .sort((a, b) => b.revenue - a.revenue);
  // Start the axis at $0 unless a team has a meaningfully negative profit; a tiny loss
  // (e.g. -$169) made Recharts pick a "nice" floor of about -$1M.
  const teamMaxRevenue = Math.max(0, ...teamData.map(t => t.revenue));
  const teamMinProfit = Math.min(0, ...teamData.map(t => t.profit));
  const teamAxisMin = teamMinProfit < -0.05 * teamMaxRevenue ? 'auto' : 0;

   // Brokers: the broker on the load (ownerOf), loads with none go to "Unassigned" so the
  // table can always add up to the total. Same rule as the owner filter and Productivity.
  const minLoads = minRankLoads(filters.dateRange);
  const periodText = rangeLabel(filters.dateRange);
  const rankGroups = (groups: Map<string, typeof loads>, what: string, min = minLoads) => {
    const all = [...groups.entries()]
      .map(([name, ls]) => { const a = aggregate(ls); return { name, loads: a.loads, revenue: a.finRevenue, cost: a.cost, profit: a.profit, margin: a.margin, hasAnyCost: a.finLoads > 0 }; });
    const rows = all.filter(r => r.loads >= min && r.revenue > 0 && r.hasAnyCost);
    // Distinct loads: a split-billed load sits under each of its customers but is one load.
    const shownIds = new Set(rows.flatMap(r => (groups.get(r.name) ?? []).map(l => l.loadId)));
    const shownLoads = shownIds.size;
    const hiddenGroups = all.length - rows.length;
    const note = shownLoads === loads.length
      ? `All ${loads.length} loads from ${periodText} included.`
      : `Showing ${shownLoads} of ${loads.length} loads from ${periodText}. ${loads.length - shownLoads} loads are hidden: they belong to ${hiddenGroups} ${what} with fewer than ${min} loads or no carrier cost. Totals at the top include them.`;
    return { rows, note };
  };

    // % of Profit is each row's share of the profit of ALL loads in the current filters.
  const allProfit = aggregate(loads).profit;
  const rankBy = (keyFn: (l: typeof loads[0]) => string, what: string) => rankGroups(groupBy(loads, keyFn), what);
  // Split-billed loads count toward every customer on them, each with its own billed amount.
  const qualifiedCust = rankGroups(splitByCustomer(loads), 'customers', MIN_CUSTOMER_LOADS);
  const qualifiedBrokers = rankBy(ownerOf, 'brokers');
  const qualifiedLanes = rankBy(l => l.lane, 'lanes');
  const rankEmpty = (what: string, min = minLoads) =>
    loads.length === 0 ? 'No loads in this period' : `No ${what} with ${min}+ loads and carrier cost in this period`;

  const handleRowClick = useCallback((type: 'customer' | 'broker' | 'lane') => (name: string) => {
    setDashFilter(prev => prev?.type === type && prev.value === name ? null : { type, value: name });
  }, []);

  const handleLaneClick = useCallback((source: 'period' | 'compare') => (name: string) => {
    const deselect = dashFilter?.type === 'lane' && dashFilter.value === name;
    setDashFilter(deselect ? null : { type: 'lane', value: name });
    setLaneDrawer(deselect ? null : { lane: name, source });
  }, [dashFilter]);

  // Data Quality follows the owner / team / equipment / search filters (RPT-07) but covers all dates.
  const scopedRaw = useMemo(() => rawLoads.filter(l => matchesFilters(l, filters)), [rawLoads, filters]);
  const dq = useMemo(() => computeDataQuality(scopedRaw), [scopedRaw]);
   const qualityItems = (Object.keys(DATA_QUALITY_CHECKS) as DataQualityIssue[]).map(key => {
    const value = dq[key];
    return { key, label: DATA_QUALITY_CHECKS[key].label, value, pct: dq.totalLoads ? (value / dq.totalLoads) * 100 : 0 };
  });
  const [dqIssue, setDqIssue] = useState<DataQualityIssue | null>(null);
  const dqLoads = useMemo(() => (dqIssue ? getDataQualityLoads(scopedRaw, dqIssue) : []), [scopedRaw, dqIssue]);

  const compLabel = comparisonMode === 'yoy' ? 'YoY' : 'Prior Period';

  return (
    <div className="space-y-6 animate-fade-in">
      <div className="flex items-center justify-between flex-wrap gap-2">
        <div>
          <div className="flex items-center gap-2">
            <h2 className="text-2xl font-bold">Executive Overview</h2>
            <DataTrustBadge
              level={(() => {
                const missPct = dq.totalLoads > 0 ? ((dq.missingRevenue + dq.missingCarrierCost) / (dq.totalLoads * 2)) * 100 : 0;
                if (missPct === 0) return 'verified' as TrustLevel;
                if (missPct < 10) return 'partial' as TrustLevel;
                return 'incomplete' as TrustLevel;
              })()}
              tooltip={dq.missingRevenue + dq.missingCarrierCost === 0
                ? 'All loads have revenue and cost data'
                : `${dq.missingRevenue} loads missing revenue, ${dq.missingCarrierCost} missing cost`}
            />
          </div>
          <p className="text-muted-foreground text-sm mt-1">
            {totalLoads} loads · <span className="font-medium text-foreground">{rangeLabel(filters.dateRange)}</span>
            {' · vs '}{comparisonMode === 'yoy' ? 'same period last year' : `the ${daysInRange(filters.dateRange)} days before and same period last year`}
            {' · '}{viewMode === 'locked' ? 'Locked only' : 'All booked'}
            <InfoTip text={VIEW_MODE_HELP} className="ml-1 align-text-bottom" />
          </p>
        </div>
        {dashFilter && (
          <div className="flex items-center gap-2">
            {dashFilter.type === 'lane' && (
              <button type="button" onClick={() => setLaneDrawer({ lane: dashFilter.value, source: 'period' })}
                className="text-xs font-medium text-primary hover:underline">
                View loads
              </button>
            )}
            <button
              onClick={() => setDashFilter(null)}
              className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md bg-primary/10 text-primary hover:bg-primary/20 transition-colors"
            >
              Filtered by {dashFilter.type}: {dashFilter.value}
              <X className="w-3 h-3" />
            </button>
          </div>
        )}
      </div>

      {!compWindow.covered && compWindow.partial && (
        <div className="flex items-start gap-2 text-xs text-muted-foreground bg-muted/50 border rounded-md px-3 py-2">
          <AlertCircle className="w-3.5 h-3.5 mt-0.5 shrink-0 text-warning" />
          <span>
            {compLabel} ({formatUSDate(compWindow.range?.start)}–{formatUSDate(compWindow.range?.end)}) starts before our data ({formatUSDate(compWindow.dataStart)}).
            {' '}The KPI cards compare against the {compWindow.partial.coveredDays} synced days, scaled to {compWindow.partial.totalDays} (marked “est.”); the tables below don’t show a comparison.
          </span>
        </div>
      )}
      {!compWindow.covered && !compWindow.partial && compWindow.reason && (
        <div className="flex items-start gap-2 text-xs font-medium text-destructive bg-destructive/5 border border-destructive/40 rounded-md px-3 py-2">
          <AlertCircle className="w-3.5 h-3.5 mt-0.5 shrink-0 text-destructive" />
          <span>
            No {compLabel} comparison: {compWindow.reason}
            {compWindow.coveredPart && (
              <>
                {' '}
                <button
                  type="button"
                  className="font-medium text-primary hover:underline"
                  onClick={() => {
                    const part = compWindow.coveredPart!;
                    setTimeframePreset('custom');
                    setFilters(f => ({ ...f, dateRange: part }));
                  }}
                >
                  Compare {formatUSDate(compWindow.coveredPart.start)} – {formatUSDate(compWindow.coveredPart.end)} instead
                </button>
              </>
            )}
          </span>
        </div>
      )}

      {/* KPI Cards: loads is the headline number (it's what the team cares about most) */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4">
        <KPICard headline title="Loads" value={totalLoads.toLocaleString('en-US')} icon={Package} color="primary"
          subtitle={`${formatUSDate(filters.dateRange.start)} – ${formatUSDate(filters.dateRange.end)} · ${daysInRange(filters.dateRange)} days`}
          tip={METRIC_INFO.filteredLoads.text} tipSource={METRIC_INFO.filteredLoads.source}
          comparison={prevPeriodMetrics ? { current: totalLoads, previous: prevPeriodMetrics.loads } : undefined} isCount compLabel={prevPeriodMetrics?.modeLabel} compTitle={prevPeriodMetrics?.title}
          yoy={yoyMetrics ? { current: totalLoads, previous: yoyMetrics.loads } : undefined} yoyLabel={yoyMetrics?.label} yoyTitle={yoyMetrics?.title}
          footnote={`of ${dq.totalLoads.toLocaleString('en-US')} active loads on file (all dates)`}
          footnoteTip={`All active loads synced from Turvo, every date, for the current people / team / equipment filters — the date range doesn't apply. Canceled and draft loads are excluded (${rawLoads.length.toLocaleString('en-US')} synced in total). Same base as Data Quality.`} />
        <KPICard title="Total Revenue" value={fmtKpi(totalRevenue)} exact={fmt(totalRevenue)} icon={DollarSign} color="primary" note={revenueNote}
          tip={METRIC_INFO.totalRevenue.text} tipSource={METRIC_INFO.totalRevenue.source}
          comparison={prevPeriodMetrics ? { current: totalRevenue, previous: prevPeriodMetrics.revenue } : undefined} compLabel={prevPeriodMetrics?.modeLabel} compTitle={prevPeriodMetrics?.title}
          yoy={yoyMetrics ? { current: totalRevenue, previous: yoyMetrics.revenue } : undefined} yoyLabel={yoyMetrics?.label} yoyTitle={yoyMetrics?.title} />
        <KPICard title="Gross Profit" value={fmtKpi(totalProfit)} exact={fmt(totalProfit)} icon={totalProfit >= 0 ? TrendingUp : TrendingDown} color="accent" note={profitNote}
          comparison={prevPeriodMetrics ? { current: totalProfit, previous: prevPeriodMetrics.profit } : undefined} compLabel={prevPeriodMetrics?.modeLabel} compTitle={prevPeriodMetrics?.title}
          yoy={yoyMetrics ? { current: totalProfit, previous: yoyMetrics.profit } : undefined} yoyLabel={yoyMetrics?.label} yoyTitle={yoyMetrics?.title}
          tip={METRIC_INFO.grossProfit.text} tipSource={METRIC_INFO.grossProfit.source} />
        <KPICard title="Margin %" value={pct(avgMargin)} icon={BarChart3} color="accent" note={profitNote}
          comparison={prevPeriodMetrics ? { current: avgMargin, previous: prevPeriodMetrics.margin } : undefined} isMargin compLabel={prevPeriodMetrics?.modeLabel} compTitle={prevPeriodMetrics?.title}
          yoy={yoyMetrics ? { current: avgMargin, previous: yoyMetrics.margin } : undefined} yoyLabel={yoyMetrics?.label} yoyTitle={yoyMetrics?.title}
          tip={METRIC_INFO.marginPct.text} tipSource={METRIC_INFO.marginPct.source} />
      </div>

      {/* Same period last year for the selected dates, whatever the comparison toggle is */}
      {comparisonMode !== 'yoy' && yoyWindow.range && (
        <p className="text-[11px] text-muted-foreground -mt-2">
          Same period last year: {formatUSDate(yoyWindow.range.start)} – {formatUSDate(yoyWindow.range.end)}
          {yoyMetrics
            ? (yoyWindow.covered ? '' : ' (only partly synced, so the cards show a scaled estimate)')
            : yoyWindow.covered || yoyWindow.partial
              ? ' — no loads on those dates for the current filters.'
              : ` — not available: our data starts ${formatUSDate(yoyWindow.dataStart)}. Import older Turvo history in Settings to compare.`}
        </p>
      )}

      {/* One person / group vs a period that uses imported history: say the person split is estimated */}
      {filters.owners.length > 0 && kpiPrevLoads.length > 0 && countEstimated(kpiPrevLoads) > 0 && (
        <p className="text-[11px] text-muted-foreground -mt-2">
          <span className="font-medium text-foreground">
            {countEstimated(kpiPrevLoads).toLocaleString('en-US')} of {kpiPrevLoads.length.toLocaleString('en-US')} comparison-period loads are estimated for this selection.
          </span>{' '}
          {ESTIMATED_PERSON_NOTE}
        </p>
      )}

      {/* Week over week + Month over month */}
      <CompanyHealth />

      {/* Monthly / annual comparison */}
      <SeasonalComparison />

      {/* Data Quality */}
      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-sm font-medium flex items-center gap-2">
            <AlertCircle className="w-4 h-4 text-warning" />
            Data Quality <span className="font-normal text-muted-foreground">· all dates</span>
            <InfoTip text="Canceled and draft loads are excluded. Covers every date, not the selected range. Click a number to see the loads and fix them in Turvo." />
          </CardTitle>
        </CardHeader>
        <CardContent>
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
                      {qualityItems.map(q => (
              <button
                key={q.key}
                type="button"
                onClick={() => setDqIssue(q.key)}
                title={q.value > 0 ? `Show the ${q.value} loads` : 'All loads complete'}
                className="text-center rounded-lg p-2 hover:bg-muted/60 transition-colors"
              >
                <div className={`text-2xl font-bold font-mono ${q.pct > 20 ? 'text-destructive' : q.value > 0 ? 'text-warning' : 'text-success'}`}>
                  {q.value > 0 && q.pct < 1 ? '<1' : q.pct.toFixed(0)}%
                </div>
                <div className="text-xs text-muted-foreground mt-1">{q.label}</div>
                <div className={`text-xs ${q.value > 0 ? 'text-primary underline underline-offset-2' : 'text-muted-foreground'}`}>{q.value} of {dq.totalLoads}</div>
              </button>
            ))}
          </div>
        </CardContent>
      </Card>

      {/* Charts */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <Card>
          <CardHeader className="pb-2"><CardTitle className="text-sm font-medium">Revenue & Profit Trend · {rangeLabel(filters.dateRange)}</CardTitle></CardHeader>
          <CardContent>
            <ResponsiveContainer width="100%" height={250}>
              <LineChart data={trendData}>
                <CartesianGrid strokeDasharray="3 3" stroke="hsl(220,15%,90%)" />
                <XAxis dataKey="date" tick={{ fontSize: 11 }} />
                <YAxis yAxisId="usd" tick={{ fontSize: 11 }} tickFormatter={v => `$${(v / 1000).toFixed(0)}k`} domain={[trendAxisMin, 'auto']} allowDataOverflow={trendAxisMin === 0} />
                <YAxis yAxisId="pct" orientation="right" tick={{ fontSize: 11 }} tickFormatter={v => `${v}%`} domain={['auto', 'auto']} />
                <Tooltip formatter={(v: number, name: string) => [name === 'Margin %' ? `${v.toFixed(1)}%` : fmt(v), name]} />
                <Line yAxisId="usd" type="monotone" dataKey="revenue" name="Revenue" stroke="hsl(220,70%,45%)" strokeWidth={2} dot={{ r: 3 }} />
                <Line yAxisId="usd" type="monotone" dataKey="profit" name="Profit" stroke="hsl(170,60%,42%)" strokeWidth={2} dot={{ r: 3 }} />
                <Line yAxisId="pct" type="monotone" dataKey="margin" name="Margin %" stroke="hsl(35,90%,50%)" strokeWidth={1.5} strokeDasharray="4 3" dot={false} connectNulls />
              </LineChart>
            </ResponsiveContainer>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2"><CardTitle className="text-sm font-medium">Revenue by Team · {rangeLabel(filters.dateRange)}</CardTitle></CardHeader>
          <CardContent>
            <ResponsiveContainer width="100%" height={250}>
              <BarChart data={teamData}>
                <CartesianGrid strokeDasharray="3 3" stroke="hsl(220,15%,90%)" />
                <XAxis dataKey="name" tick={{ fontSize: 11 }} />
                <YAxis tick={{ fontSize: 11 }} tickFormatter={v => `$${(v/1000).toFixed(0)}k`} domain={[teamAxisMin, 'auto']} allowDataOverflow={teamAxisMin === 0} />
                <Tooltip formatter={(v: number, name: string, item) =>
                  name === 'Profit' ? [`${fmt(v)} (${item.payload.margin.toFixed(1)}% margin)`, name] : [fmt(v), name]} />
                <Bar dataKey="revenue" name="Revenue" fill="hsl(220,70%,45%)" radius={[4, 4, 0, 0]} />
                <Bar dataKey="profit" name="Profit" fill="hsl(170,60%,42%)" radius={[4, 4, 0, 0]}>
                  <LabelList dataKey="margin" position="top" fontSize={10} formatter={(v: number) => `${v.toFixed(1)}%`} />
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </CardContent>
        </Card>
      </div>

           {SHOW_BROKER_COMPARISON && hasPrev && (
        <ComparisonRankTable title={`Broker Comparison (${compLabel})`} data={compBrokers} onRowClick={handleRowClick('broker')} selectedRow={dashFilter?.type === 'broker' ? dashFilter.value : null} nameLabel="Broker" />
      )}

      {/* Lane Comparison — its own two date ranges (RPT-09) */}
      <div className="space-y-2">
        <div className="flex flex-wrap items-end gap-3">
          <h3 className="text-lg font-bold mr-auto">Lane Comparison</h3>
          <Select value={lanePreset} onValueChange={v => pickLanePreset(v as LaneComparePreset)}>
            <SelectTrigger className="h-9 w-52 text-xs" aria-label="Lane comparison period"><SelectValue /></SelectTrigger>
            <SelectContent>
              {LANE_COMPARE_PRESETS.map(p => <SelectItem key={p.value} value={p.value}>{p.label}</SelectItem>)}
            </SelectContent>
          </Select>
        </div>
        <p className="text-xs text-muted-foreground">Uses its own two date ranges below, not the date range at the top.</p>
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <span className="font-medium w-16">This period</span>
          <DateInputUS value={laneRanges.a.start} onChange={iso => setLaneDate('a', 'start', iso)} className="w-36" />
          <span className="text-muted-foreground">to</span>
          <DateInputUS value={laneRanges.a.end} onChange={iso => setLaneDate('a', 'end', iso)} className="w-36" />
          <span className="text-muted-foreground ml-1">({laneRangeError ? '—' : daysInRange(laneRanges.a)} days)</span>
        </div>
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <span className="font-medium w-16">Compared to</span>
          <DateInputUS value={laneRanges.b.start} onChange={iso => setLaneDate('b', 'start', iso)} className="w-36" />
          <span className="text-muted-foreground">to</span>
          <DateInputUS value={laneRanges.b.end} onChange={iso => setLaneDate('b', 'end', iso)} className="w-36" />
          <span className="text-muted-foreground ml-1">({laneRangeError ? '—' : daysInRange(laneRanges.b)} days)</span>
        </div>
        {laneRangeError && <p className="text-xs text-destructive">{laneRangeError}</p>}
        {!laneRangeError && datasetStart && laneRanges.b.start < datasetStart && (
          <p className="text-xs text-warning">Synced data starts {formatUSDate(datasetStart)}, so the comparison period is incomplete. Import older loads in Settings to fill it.</p>
        )}
        {laneRatePending.length > 0 && (
          <div className="flex items-start gap-2 text-xs text-warning bg-warning/10 border border-warning/40 rounded-md px-3 py-2">
            <AlertCircle className="w-3.5 h-3.5 mt-0.5 shrink-0" />
            <span>
              <span className="font-medium">Rate still missing on {laneRatePending.length.toLocaleString('en-US')} load{laneRatePending.length === 1 ? '' : 's'}</span>
              {' '}({[...new Set(laneRatePending.map(l => l.customerName || 'Unknown customer'))].slice(0, 5).join(', ')}): carrier cost is in, customer rate isn’t yet.
              {' '}Left out of lane profit and margin until priced, so they don’t show as losing money.
            </span>
          </div>
        )}
        <ComparisonRankTable
          title={`${formatUSDate(laneRanges.a.start)} – ${formatUSDate(laneRanges.a.end)} vs ${formatUSDate(laneRanges.b.start)} – ${formatUSDate(laneRanges.b.end)}`}
          data={compLanes} onRowClick={handleLaneClick('compare')} selectedRow={dashFilter?.type === 'lane' ? dashFilter.value : null}
          nameLabel="Lane" exportName="Lane Comparison" />
      </div>

      {/* One table per entity (RPT-12/13): Top-by-profit and Bottom-by-margin were the same rows
          sorted two ways, so each is now one scrolling table with quick sorts and a % of profit column. */}
      <InteractiveRankTable title={`Lanes · ${periodText}`} data={qualifiedLanes.rows} footnote={qualifiedLanes.note} emptyMessage={rankEmpty('lanes')}
        defaultSort="profit" defaultDir="desc" quickSorts={DEFAULT_QUICK_SORTS} totalProfit={allProfit}
        onRowClick={handleLaneClick('period')} selectedRow={dashFilter?.type === 'lane' ? dashFilter.value : null} />

      {/* Where margin is lost, no history needed (catches always-losing / new / low-volume lanes) */}
      <MarginLosses loads={filteredLoads} periodText={periodText} onLaneClick={handleLaneClick('period')} extraColumns={PROFIT_COLUMNS} />

      <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
        <InteractiveRankTable title={`Brokers · ${periodText}`} data={qualifiedBrokers.rows} footnote={qualifiedBrokers.note} emptyMessage={rankEmpty('brokers')}
          defaultSort="profit" defaultDir="desc" quickSorts={DEFAULT_QUICK_SORTS} totalProfit={allProfit}
          onRowClick={handleRowClick('broker')} selectedRow={dashFilter?.type === 'broker' ? dashFilter.value : null} />
        <InteractiveRankTable title={`Customers · ${periodText}`} data={qualifiedCust.rows} footnote={qualifiedCust.note} emptyMessage={rankEmpty('customers', MIN_CUSTOMER_LOADS)}
          defaultSort="profit" defaultDir="desc" quickSorts={DEFAULT_QUICK_SORTS} totalProfit={allProfit}
          onRowClick={handleRowClick('customer')} selectedRow={dashFilter?.type === 'customer' ? dashFilter.value : null} />
      </div>

      <LoadListDrawer
        open={dqIssue != null}
        onOpenChange={o => { if (!o) setDqIssue(null); }}
        title={dqIssue ? DATA_QUALITY_CHECKS[dqIssue].label : ''}
        description={dqIssue ? `${DATA_QUALITY_CHECKS[dqIssue].fix} Fixed loads drop off after the next Turvo sync.` : undefined}
        loads={dqLoads}
        highlightMissingFinancials
      />
      <LoadListDrawer
        open={laneDrawer != null}
        onOpenChange={o => { if (!o) setLaneDrawer(null); }}
        title={laneDrawer?.lane ?? ''}
        description={laneDrawerData ? `${laneDrawerData.description} Click a load ID to copy it for Turvo search.` : undefined}
        loads={laneDrawerData?.loads ?? []}
        extraColumns={PROFIT_COLUMNS}
      />

      {/* Business Intelligence Layer */}

        <BusinessIntelligence loads={filteredLoads} prevLoads={filteredPrevLoads} />
    </div>
  );
}

interface KPICardProps {
  title: string;
  value: string;
  icon: React.ElementType;
  color: string;
  comparison?: { current: number; previous: number };
  isMargin?: boolean;
  isCount?: boolean;
  compLabel?: string;
  /** Hover text on the change line: exact comparison dates (and scaling, if estimated). */
  compTitle?: string;
  /** Second change line: same period last year, shown whatever the comparison toggle is. */
  yoy?: { current: number; previous: number };
  yoyLabel?: string;
  yoyTitle?: string;
  tip?: string;
  tipSource?: string;
  note?: string;
  /** Full value shown on hover when `value` is shortened. */
  exact?: string;
  /** Headline card: twice as wide, bigger number. */
  headline?: boolean;
  /** Small line under the title, e.g. the date range. */
  subtitle?: string;
  /** Small line at the bottom of the card, with its own tooltip. */
  footnote?: string;
  footnoteTip?: string;
}

function KPICard({ title, value, icon: Icon, color, comparison, isMargin, isCount, compLabel = 'vs prior', compTitle, yoy, yoyLabel = 'vs same period last year', yoyTitle, tip, tipSource, note, exact, headline, subtitle, footnote, footnoteTip }: KPICardProps) {
  const fmtDiff = (n: number) => (isMargin ? `${n.toFixed(1)}pp` : isCount ? Math.round(n).toLocaleString('en-US') : fmtCompact(n));
  const fmtValue = (n: number) => (isMargin ? pct(n) : isCount ? Math.round(n).toLocaleString('en-US') : fmtCompact(n));
  // One "↑ +12 / +8% vs …" line. Used for the main comparison and for same period last year.
  const changeLine = (
    cmp: { current: number; previous: number } | undefined,
    label: string,
    title: string | undefined,
    emptyText: string,
    showPrevious = false,
  ): React.ReactNode => {
    if (!cmp) return null;
    if (cmp.previous > 0) {
      const diff = cmp.current - cmp.previous;
      const pctChange = (diff / cmp.previous) * 100;
      const isPositive = diff > 0;
      const isNeutral = diff === 0;
      const colorClass = isNeutral ? 'text-muted-foreground' : isPositive ? 'text-success' : 'text-destructive';
      const arrow = isPositive ? '↑' : isNeutral ? '–' : '↓';
      return (
        <p className={`${headline ? 'text-sm' : 'text-xs'} font-medium mt-1 cursor-help ${colorClass}`} title={title}>
          {arrow} {isPositive ? '+' : diff < 0 ? '-' : ''}{fmtDiff(Math.abs(diff))} / {isPositive ? '+' : ''}{pctChange.toFixed(0)}% {label}
          {showPrevious && <span className="text-muted-foreground font-normal"> ({fmtValue(cmp.previous)})</span>}
        </p>
      );
    }
    if (cmp.previous === 0 && cmp.current > 0) return <p className="text-xs font-medium mt-1 text-destructive">{emptyText}</p>;
    return null;
  };
  const changeEl = changeLine(comparison, compLabel, compTitle, 'No prior period data');
  const yoyEl = changeLine(yoy, yoyLabel, yoyTitle, 'No loads in the same period last year', true);

  return (
    <Card className={headline ? 'sm:col-span-2 border-primary/40 bg-primary/5' : undefined}>
      <CardContent className="p-5">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0 flex-1">
            <div className={`${headline ? 'text-sm text-foreground font-semibold' : 'text-xs text-muted-foreground font-medium'} uppercase tracking-wide flex items-center gap-1`}>{title}{tip && <InfoTip text={tip} source={tipSource} />}</div>
            {subtitle && <p className="text-[11px] text-muted-foreground mt-0.5">{subtitle}</p>}
            <p className={`${headline ? 'text-5xl' : 'text-2xl'} font-bold mt-1 font-mono whitespace-nowrap`} title={exact}>{value}</p>
            {changeEl}
            {yoyEl}
            {note && <p className="text-[11px] text-muted-foreground mt-1 leading-snug">{note}</p>}
            {footnote && (
              <p className="text-[11px] text-muted-foreground mt-2 flex items-center gap-1">
                {footnote}{footnoteTip && <InfoTip text={footnoteTip} />}
              </p>
            )}
          </div>
          <div className={`w-10 h-10 rounded-lg flex items-center justify-center shrink-0 ${color === 'accent' ? 'bg-accent/10' : 'bg-primary/10'}`}>
            <Icon className={`w-5 h-5 ${color === 'accent' ? 'text-accent' : 'text-primary'}`} />
          </div>
        </div>
      </CardContent>
    </Card>
  );
}
