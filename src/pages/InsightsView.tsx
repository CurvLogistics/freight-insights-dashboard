import { useMemo, useState } from 'react';
import { useData } from '@/context/DataContext';
import { finRev, finCost } from '@/lib/computeLoads';
import { customerShares, customerPart, aggregate } from '@/lib/filters';
import { formatUSDate } from '@/lib/dates';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { AlertTriangle, TrendingUp, Target, Eye, Info, CircleAlert } from 'lucide-react';
import InfoTip from '@/components/InfoTip';
import { DataTrustBadge, DataWarnings } from '@/components/DataTrust';
import LoadListDrawer from '@/components/LoadListDrawer';
import type { ComputedLoad } from '@/types/loads';

/** Fewest loads with revenue and cost, in each period, before a lane can be flagged. */
const MIN_LANE_LOADS = 3;

/** An action, and the loads behind it (clicking it opens them in a list). */
interface InsightAction { text: string; title?: string; description?: string; loads?: ComputedLoad[] }

const fmt = (n: number) => {
  const a = Math.abs(n), s = n < 0 ? '-' : '';
  return a >= 1_000_000 ? `${s}$${(a / 1_000_000).toFixed(2)}M` : a >= 1_000 ? `${s}$${(a / 1_000).toFixed(0)}K` : `${s}$${Math.round(a).toLocaleString('en-US')}`;
};
/** Exact dollars, as on the Executive Overview KPI cards. */
const dollars = (n: number) => `${n < 0 ? '-' : ''}$${Math.round(Math.abs(n)).toLocaleString('en-US')}`;
/** Loads with both revenue and carrier cost: the only ones counted in profit / margin. */
const hasFin = (l: Parameters<typeof aggregate>[0][number]) => aggregate([l]).finLoads > 0;
const signed = (n: number) => n >= 0 ? `+${n.toLocaleString('en-US')}` : n.toLocaleString('en-US');
const signedFmt = (n: number) => n >= 0 ? `+${fmt(Math.abs(n))}` : `-${fmt(Math.abs(n))}`;


/** Title-case a lane, strip state codes: "SANTA MARIA, CA → CHICAGO, IL" → "Santa Maria → Chicago" */
function cleanLane(lane: string) {
  return lane
    .replace(/,\s*[A-Z]{2}/g, '')
    .split(' → ')
    .map(part => part.trim().replace(/\w\S*/g, w => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase()))
    .join(' → ');
}

/** Clean customer name: title-case, drop suffixes like INC., LLC */
function cleanCustomer(raw: string) {
  return raw
    .replace(/\b(INC\.?|LLC\.?|CORP\.?|CO\.?|LTD\.?)\s*$/i, '')
    .trim()
    .replace(/\w\S*/g, w => {
      const lower = w.toLowerCase();
      if (['of', 'the', 'and', 'for'].includes(lower)) return lower;
      return w.charAt(0).toUpperCase() + w.slice(1).toLowerCase();
    })
    .replace(/\s+/g, ' ')
    .trim();
}

export default function InsightsView() {
  const { loads, prevLoads: prevPeriodLoads, kpiPrev, compWindow: comp, filters, comparisonMode, timeframePreset } = useData();

  const [openAction, setOpenAction] = useState<InsightAction | null>(null);

  const insights = useMemo(() => {
    const curLoads = loads;

    // Same numbers as the Executive Overview KPI cards: aggregate() for both periods and
    // kpiPrev (scaled when the comparison window is only partly synced).
    const hasComp = !!kpiPrev && kpiPrev.loads.length > 0;
    const vsLabel = comparisonMode === 'yoy' ? 'vs last year' : 'vs prior period';
    const prevLoads = prevPeriodLoads; // lane analysis: fully synced window only

    const cur = aggregate(curLoads);
    const prev = kpiPrev ? aggregate(kpiPrev.loads) : null;
    const k = kpiPrev?.scale ?? 1;

    const curCount = cur.loads, curRev = cur.revenue, curProfit = cur.profit, curMargin = cur.margin;
    const prevCount = prev ? prev.loads * k : 0;
    const prevRev = prev ? prev.revenue * k : 0;
    const prevProfit = prev ? prev.profit * k : 0;
    const prevMargin = prev ? prev.margin : 0;

    const dLoads = Math.round(curCount - prevCount);
    const dRev = curRev - prevRev;
    const dProfit = curProfit - prevProfit;
    const dMargin = curMargin - prevMargin;

    // Top customers by profit
    const custMap = new Map<string, { rev: number; cost: number; loads: number; items: ComputedLoad[] }>();
    curLoads.flatMap(l => customerShares(l).map(sh => customerPart(l, sh))).forEach(l => {
      const name = l.customerName || 'Unknown';
      const e = custMap.get(name) || { rev: 0, cost: 0, loads: 0, items: [] };
      if (hasFin(l)) { e.rev += finRev(l); e.cost += finCost(l); } e.loads++; e.items.push(l);
      custMap.set(name, e);
    });
    const topCusts = [...custMap.entries()]
      .map(([name, d]) => ({ name: cleanCustomer(name), profit: d.rev - d.cost, margin: d.rev > 0 ? ((d.rev - d.cost) / d.rev) * 100 : 0, loads: d.loads, items: d.items }))
      .sort((a, b) => b.profit - a.profit);

    // Lane analysis. Averages and margins use only loads with both revenue and carrier cost, so loads
    // still waiting for a carrier cost don't make a lane look cheaper or more profitable than it is.
    type LaneAcc = { curRev: number; curCost: number; curLoads: number; curFin: number; prevRev: number; prevCost: number; prevLoads: number; prevFin: number; items: ComputedLoad[] };
    const laneMap = new Map<string, LaneAcc>();
    const laneEntry = (key: string) => laneMap.get(key) || { curRev: 0, curCost: 0, curLoads: 0, curFin: 0, prevRev: 0, prevCost: 0, prevLoads: 0, prevFin: 0, items: [] };
    curLoads.forEach(l => {
      const key = l.lane || 'Unknown';
      const e = laneEntry(key);
      e.curLoads++; e.items.push(l);
      if (hasFin(l)) { e.curFin++; e.curRev += finRev(l); e.curCost += finCost(l); }
      laneMap.set(key, e);
    });
    prevLoads.forEach(l => {
      const key = l.lane || 'Unknown';
      const e = laneEntry(key);
      e.prevLoads++;
      if (hasFin(l)) { e.prevFin++; e.prevRev += finRev(l); e.prevCost += finCost(l); }
      laneMap.set(key, e);
    });
    const lanes = [...laneMap.entries()].map(([lane, d]) => {
      const curM = d.curRev > 0 ? ((d.curRev - d.curCost) / d.curRev) * 100 : 0;
      const prevM = d.prevRev > 0 ? ((d.prevRev - d.prevCost) / d.prevRev) * 100 : 0;
      const avgCurCost = d.curFin > 0 ? d.curCost / d.curFin : 0;
      const avgPrevCost = d.prevFin > 0 ? d.prevCost / d.prevFin : 0;
      return {
        lane: cleanLane(lane), curMargin: curM, prevMargin: prevM, marginDelta: curM - prevM, curLoads: d.curLoads,
        costDelta: avgCurCost - avgPrevCost, avgCurCost, avgPrevCost, items: d.items,
        // Enough costed loads in both periods to compare fairly
        comparable: d.curFin >= MIN_LANE_LOADS && d.prevFin >= MIN_LANE_LOADS,
      };
    });
    const compressed = lanes.filter(l => l.comparable && l.marginDelta < -2)
      .sort((a, b) => a.marginDelta - b.marginDelta).slice(0, 2);
    const costRisers = lanes.filter(l => l.comparable && l.costDelta > 0).sort((a, b) => b.costDelta - a.costDelta).slice(0, 2);

    // Biggest Issue — single sentence, max 12 words
    let biggestIssue = '';
    if (!hasComp) {
      biggestIssue = topCusts.length > 0
        ? `No ${comparisonMode === 'yoy' ? 'last-year' : 'prior-period'} data to compare — showing current period only`
        : 'No loads in the selected period';
    } else if (dMargin < -1 && compressed.length > 0) {
      biggestIssue = `Margin down ${Math.abs(dMargin).toFixed(1)}pp driven by ${compressed[0].lane}`;
    } else if (dProfit < 0 && dLoads > 0) {
      biggestIssue = 'More loads but less profit — pricing or cost issue';
    } else if (dProfit < 0) {
      biggestIssue = `Profit down ${fmt(Math.abs(dProfit))} ${vsLabel}`;
    } else if (dLoads < 0) {
      biggestIssue = `Volume down ${Math.abs(dLoads)} loads ${vsLabel}`;

    } else if (costRisers.length > 0) {
      biggestIssue = `Carrier costs rising on ${costRisers[0].lane}`;
    } else {
      biggestIssue = 'No major issues — performance stable';
    }

    // What Changed — short, signal-focused
    const highlights: string[] = [];
    if (!hasComp) { /* no comparative highlights without comparison data */ }
    else {
      // Describe volume and revenue separately, using the actual direction of each.
      // "Flat" only when revenue moved less than 2% vs the comparison period.
      const loadsWord = (n: number) => `${n} load${n === 1 ? '' : 's'}`;
      const volPart = dLoads > 0 ? `Volume up ${loadsWord(dLoads)}` : dLoads < 0 ? `Volume down ${loadsWord(Math.abs(dLoads))}` : 'Volume flat';
      const revPct = prevRev > 0 ? (dRev / prevRev) * 100 : null;
      const revPart = dRev === 0 || (revPct != null && Math.abs(revPct) < 2) ? 'revenue flat'
        : `revenue ${dRev > 0 ? 'up' : 'down'} ${fmt(Math.abs(dRev))}${revPct != null ? ` (${revPct > 0 ? '+' : ''}${revPct.toFixed(0)}%)` : ''}`;
      highlights.push(`${volPart}, ${revPart}`);
      if (dLoads > 0 && dProfit < 0) highlights.push(`More loads but profit down ${fmt(Math.abs(dProfit))}`);
    }

    if (hasComp && Math.abs(dMargin) >= 1) highlights.push(`Margin ${dMargin > 0 ? 'up' : 'down'} ${Math.abs(dMargin).toFixed(1)}pp ${vsLabel}`);
    if (compressed.length > 0) highlights.push(`Compression on ${compressed.map(c => c.lane).join(', ')}`);
    if (costRisers.length > 0) highlights.push(`Cost pressure on ${costRisers.map(c => c.lane).join(', ')}`);
    if (topCusts.length >= 2) {
      highlights.push(`Top profit: ${topCusts.slice(0, 2).map(c => c.name).join(', ')}`);
    }
    if (highlights.length === 0) highlights.push('No significant changes');

    // Actions — each opens the loads behind it
    const actions: InsightAction[] = [];
    if (compressed.length > 0) {
      const l = compressed[0];
      actions.push({ text: `Review pricing on ${l.lane} (margin compression)`, title: l.lane, loads: l.items,
        description: `Margin ${l.curMargin.toFixed(1)}% vs ${l.prevMargin.toFixed(1)}% ${vsLabel}.` });
    }
    if (costRisers.length > 0) {
      const l = costRisers[0];
      actions.push({ text: `Re-engage carriers on ${l.lane} (cost increase)`, title: l.lane, loads: l.items,
        description: `Average carrier cost ${dollars(l.avgCurCost)} vs ${dollars(l.avgPrevCost)} ${vsLabel}.` });
    }
    const lowMarginCusts = topCusts.filter(c => c.loads >= 2 && c.margin < 8).slice(0, 1);
    if (lowMarginCusts.length > 0) {
      const c = lowMarginCusts[0];
      actions.push({ text: `Review ${c.name} pricing (margin <8%)`, title: c.name, loads: c.items,
        description: `Margin ${c.margin.toFixed(1)}% on ${c.loads} loads this period.` });
    }
    if (actions.length === 0) actions.push({ text: 'No urgent actions identified' });

    // Warnings — same counts as the Executive Overview
    const warnings: string[] = [];
    if (cur.pendingLoads > 0) warnings.push(`${cur.pendingLoads} ${cur.pendingLoads === 1 ? 'load has' : 'loads have'} no carrier cost yet (${fmt(cur.pendingRevenue)} revenue), so ${cur.pendingLoads === 1 ? 'it is' : 'they are'} left out of profit and margin`);
    const noRevenue = cur.loads - cur.finLoads - cur.pendingLoads;
    if (noRevenue > 0) warnings.push(`${noRevenue} ${noRevenue === 1 ? 'load has' : 'loads have'} no revenue yet or ${noRevenue === 1 ? 'is' : 'are'} missing a rate`);
    if (!hasComp && comp.reason) warnings.push(comp.reason);
    else if (kpiPrev?.coveredDays != null) warnings.push(`Comparison is an estimate: only ${kpiPrev.coveredDays} of ${kpiPrev.totalDays} days are synced, scaled up.`);

    return { curCount, curRev, curProfit, curMargin, dLoads, dRev, dProfit, dMargin, biggestIssue, highlights, actions, warnings, hasComp };
  }, [loads, prevPeriodLoads, kpiPrev, comp, comparisonMode]);

  const presetLabels: Record<string, string> = { rolling7: 'Rolling 7', rolling30: 'Rolling 30', mtd: 'MTD', qtd: 'QTD', ytd: 'YTD', custom: 'Custom' };
  const compLabels: Record<string, string> = { prior: 'vs Prior', yoy: 'vs YoY' };
  const ctx = [presetLabels[timeframePreset] || 'Custom', compLabels[comparisonMode] || 'vs Prior'];
  if (filters.owners.length > 0) ctx.push(filters.owners.length <= 2 ? filters.owners.join(' + ') : `${filters.owners.length} people`);
  if (filters.excludedTeams.length > 0) ctx.push(`Excl. ${filters.excludedTeams.join(', ')}`);
  if (filters.equipmentType !== 'all') ctx.push(filters.equipmentType);
  ctx.splice(1, 0, `${formatUSDate(filters.dateRange.start)} – ${formatUSDate(filters.dateRange.end)}`);

    const Delta = ({ val, display }: { val: number; display: string }) => !insights.hasComp ? null : (
    <span className={val < 0 ? 'text-destructive' : 'text-green-600 dark:text-green-400'}>({display})</span>
  );

  return (
    <div className="space-y-4 max-w-2xl">
      {/* Header + Biggest Issue */}
      <div>
        <div className="flex items-center gap-2">
          <h1 className="text-xl font-bold text-foreground">Insights</h1>
          <DataTrustBadge
            level={insights.warnings.length === 0 ? 'verified' : insights.warnings.length === 1 ? 'partial' : 'incomplete'}
            tooltip="Insights are derived from available data. Check warnings below for gaps."
          />
        </div>
        <p className="text-xs text-muted-foreground mt-0.5">{ctx.join(' · ')}</p>
        <div className="mt-3 flex items-start gap-2 rounded-md bg-destructive/10 border border-destructive/20 px-3 py-2">
          <CircleAlert className="w-4 h-4 text-destructive mt-0.5 shrink-0" />
          <p className="text-sm font-medium text-foreground">{insights.biggestIssue}</p>
        </div>
      </div>

      {/* Financial Snapshot */}
      <Card>
        <CardHeader className="pb-2 pt-4 px-4">
          <CardTitle className="text-sm flex items-center gap-1.5">
            <TrendingUp className="w-3.5 h-3.5 text-primary" />
            Financial Snapshot
          </CardTitle>
        </CardHeader>
        <CardContent className="px-4 pb-4 space-y-1 text-sm font-mono">
          <div className="flex justify-between">
            <span className="text-muted-foreground">Loads</span>
            <span>{insights.curCount.toLocaleString('en-US')} <Delta val={insights.dLoads} display={signed(insights.dLoads)} /></span>
          </div>
          <div className="flex justify-between">
            <span className="text-muted-foreground">Revenue</span>
            <span>{fmt(insights.curRev)} <Delta val={insights.dRev} display={signedFmt(insights.dRev)} /></span>
          </div>
          <div className="flex justify-between">
            <span className="text-muted-foreground flex items-center gap-1">Gross Profit <InfoTip text="Revenue minus carrier cost" /></span>
            <span>{dollars(insights.curProfit)} <Delta val={insights.dProfit} display={signedFmt(insights.dProfit)} /></span>
          </div>
          <div className="flex justify-between">
            <span className="text-muted-foreground flex items-center gap-1">Margin <InfoTip text="Gross profit as a percentage of revenue. Change shown in percentage points (pp)." /></span>
            <span>{insights.curMargin.toFixed(1)}% <Delta val={insights.dMargin} display={`${insights.dMargin >= 0 ? '+' : ''}${insights.dMargin.toFixed(1)}pp`} /></span>
          </div>
        </CardContent>
      </Card>

      {/* What Changed */}
      <Card>
        <CardHeader className="pb-2 pt-4 px-4">
          <CardTitle className="text-sm flex items-center gap-1.5">
            <Eye className="w-3.5 h-3.5 text-primary" />
            What Changed
          </CardTitle>
        </CardHeader>
        <CardContent className="px-4 pb-4">
          <ul className="space-y-1 text-sm">
            {insights.highlights.map((h, i) => (
              <li key={i} className="flex items-start gap-2">
                <span className="mt-1.5 w-1.5 h-1.5 rounded-full bg-primary shrink-0" />
                <span className="text-foreground">{h}</span>
              </li>
            ))}
          </ul>
        </CardContent>
      </Card>

      {/* Actions */}
      <Card>
        <CardHeader className="pb-2 pt-4 px-4">
          <CardTitle className="text-sm flex items-center gap-1.5">
            <Target className="w-3.5 h-3.5 text-primary" />
            Actions
          </CardTitle>
        </CardHeader>
        <CardContent className="px-4 pb-4">
          <ul className="space-y-1.5 text-sm">
            {insights.actions.map((a, i) => (
              <li key={i} className="flex items-start gap-2">
                <Badge variant="outline" className="text-[10px] px-1.5 py-0 shrink-0 mt-0.5 font-semibold">{i + 1}</Badge>
                {a.loads?.length ? (
                  <button type="button" onClick={() => setOpenAction(a)}
                    className="text-left text-primary underline-offset-2 hover:underline focus-visible:underline focus-visible:outline-none">
                    {a.text} <span className="text-muted-foreground text-xs">· {a.loads.length} loads</span>
                  </button>
                ) : (
                  <span className="text-foreground">{a.text}</span>
                )}
              </li>
            ))}
          </ul>
        </CardContent>
      </Card>

      {/* Data Warnings */}
      {insights.warnings.length > 0 && (
        <Card className="border-yellow-500/30">
          <CardHeader className="pb-2 pt-4 px-4">
            <CardTitle className="text-sm flex items-center gap-1.5 text-yellow-600 dark:text-yellow-400">
              <AlertTriangle className="w-3.5 h-3.5" />
              Data Warnings
            </CardTitle>
          </CardHeader>
          <CardContent className="px-4 pb-4">
            <ul className="space-y-1 text-xs text-muted-foreground">
              {insights.warnings.map((w, i) => (
                <li key={i} className="flex items-start gap-1.5">
                  <Info className="w-3 h-3 mt-0.5 shrink-0" />
                  <span>{w}</span>
                </li>
              ))}
            </ul>
          </CardContent>
        </Card>
      )}

      <LoadListDrawer
        open={openAction != null}
        onOpenChange={o => { if (!o) setOpenAction(null); }}
        title={openAction?.title ?? ''}
        description={openAction?.description ? `${openAction.description} Click a load ID to copy it for Turvo search.` : undefined}
        loads={openAction?.loads ?? []}
        highlightMissingFinancials
      />
    </div>
  );
}
