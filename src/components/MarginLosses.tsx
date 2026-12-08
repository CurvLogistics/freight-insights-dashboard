import { useMemo, useState } from 'react';
import { TrendingDown } from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import LoadListDrawer, { type ExtraColumn } from '@/components/LoadListDrawer';
import { aggregate, groupBy, ownerOf } from '@/lib/filters';
import type { ComputedLoad } from '@/types/loads';

const money = (n: number) => `${n < 0 ? '-' : ''}$${Math.round(Math.abs(n)).toLocaleString('en-US')}`;
const isLosing = (l: ComputedLoad) => { const a = aggregate([l]); return a.finLoads > 0 && a.profit < 0; };

/**
 * Where margin is actually lost, in the selected period: lanes under the floor, or with
 * money-losing loads. Unlike Margin Compression it needs no prior period and no minimum volume,
 * so a lane that always loses money, a new lane or a 1–2 load lane still shows up.
 */
export default function MarginLosses({ loads, periodText, onLaneClick, extraColumns }: {
  loads: ComputedLoad[];
  periodText: string;
  onLaneClick: (lane: string) => void;
  extraColumns?: ExtraColumn[];
}) {
  const [floor, setFloor] = useState<0 | 5>(0);
  const [showAll, setShowAll] = useState(false);

  const { rows, losingLoads } = useMemo(() => {
    const losingLoads = loads.filter(isLosing);
    const rows = [...groupBy(loads, l => l.lane || 'Unknown').entries()]
      .map(([lane, ls]) => {
        const a = aggregate(ls);
        const losing = ls.filter(isLosing);
        const brokers = [...groupBy(ls, ownerOf).entries()].sort((x, y) => y[1].length - x[1].length).map(([b]) => b);
        return { lane, loads: a.loads, finLoads: a.finLoads, revenue: a.finRevenue, profit: a.profit, margin: a.margin, losing: losing.length, lostOnLosers: aggregate(losing).profit, brokers };
      })
      .filter(r => r.finLoads > 0 && (r.margin < floor || r.losing > 0))
      .sort((a, b) => a.profit - b.profit || a.margin - b.margin);
    return { rows, losingLoads };
  }, [loads, floor]);

  const totalLost = aggregate(losingLoads).profit;

  return (
    <Card>
      <CardHeader className="pb-2">
        <div className="flex items-center justify-between flex-wrap gap-2">
          <CardTitle className="text-sm font-medium flex items-center gap-2">
            <TrendingDown className="w-4 h-4 text-destructive" />
            Losing money · {periodText}
          </CardTitle>
          <div className="flex items-center gap-1 text-xs">
            {([0, 5] as const).map(f => (
              <button key={f} type="button" onClick={() => setFloor(f)}
                className={`px-2.5 py-1 rounded-md border ${floor === f ? 'bg-primary text-primary-foreground border-primary' : 'hover:bg-muted'}`}>
                {f === 0 ? 'Losing money (<0%)' : 'Below 5%'}
              </button>
            ))}
            <button type="button" onClick={() => setShowAll(true)} disabled={!losingLoads.length}
              className="ml-2 text-primary hover:underline disabled:opacity-50 disabled:no-underline">
              Show all {losingLoads.length} losing loads
            </button>
          </div>
        </div>
        <p className="text-xs text-muted-foreground">
          {losingLoads.length} loads lost {money(Math.abs(totalLost))} in this period. Lanes below {floor}% margin, or with any money-losing load,
          worst first. No prior period or minimum volume needed. Click a lane to see its loads.
        </p>
      </CardHeader>
      <CardContent className="p-0">
        <div className="overflow-auto max-h-[400px]">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="text-xs">Lane</TableHead>
                <TableHead className="text-xs">Broker</TableHead>
                <TableHead className="text-xs text-right">Loads</TableHead>
                <TableHead className="text-xs text-right">Losing loads</TableHead>
                <TableHead className="text-xs text-right">Revenue</TableHead>
                <TableHead className="text-xs text-right">Profit</TableHead>
                <TableHead className="text-xs text-right">Margin</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.length === 0 && (
                <TableRow><TableCell colSpan={7} className="text-center text-muted-foreground text-xs py-8">No lane below {floor}% and no money-losing loads in this period.</TableCell></TableRow>
              )}
              {rows.map(r => (
                <TableRow key={r.lane} className="even:bg-muted/30 cursor-pointer hover:bg-muted/60" onClick={() => onLaneClick(r.lane)}>
                  <TableCell className="text-xs font-medium max-w-[220px] truncate" title={r.lane}>{r.lane}</TableCell>
                  <TableCell className="text-xs max-w-[160px] truncate" title={r.brokers.join(', ')}>
                    {r.brokers.slice(0, 2).join(', ')}{r.brokers.length > 2 ? ` +${r.brokers.length - 2}` : ''}
                  </TableCell>
                  <TableCell className="text-xs text-right font-mono">{r.loads}</TableCell>
                  <TableCell className="text-xs text-right font-mono" title={r.losing ? `${money(r.lostOnLosers)} on these loads` : undefined}>
                    {r.losing ? <span className="text-destructive font-semibold">{r.losing}</span> : '—'}
                  </TableCell>
                  <TableCell className="text-xs text-right font-mono">{money(r.revenue)}</TableCell>
                  <TableCell className={`text-xs text-right font-mono ${r.profit < 0 ? 'text-destructive font-semibold' : ''}`}>{money(r.profit)}</TableCell>
                  <TableCell className={`text-xs text-right font-mono ${r.margin < 0 ? 'text-destructive font-semibold' : r.margin < 5 ? 'text-warning' : ''}`}>{r.margin.toFixed(1)}%</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      </CardContent>

      <LoadListDrawer
        open={showAll}
        onOpenChange={setShowAll}
        title="Loads that lost money"
        description={`${periodText}, current filters. Click a load ID to copy it for Turvo search.`}
        loads={losingLoads}
        extraColumns={extraColumns}
      />
    </Card>
  );
}
