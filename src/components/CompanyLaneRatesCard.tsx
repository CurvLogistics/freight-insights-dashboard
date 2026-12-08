import { useEffect, useMemo, useState } from 'react';
import { useAuth } from '@clerk/react';
import { Loader2, Building2 } from 'lucide-react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import InfoTip from '@/components/InfoTip';
import { authHeader } from '@/lib/loadsRepository';
import { formatUSDate } from '@/lib/dates';
import { MIN_LANE_LOADS, RANGE_MIN_LOADS, ROUND_TO, type LaneMarketResult, type LaneMarketRow } from '@/lib/laneMarket';

const money = (n: number) => `$${n.toLocaleString('en-US')}`;

/**
 * What the company pays carriers per lane, across every broker's loads, anonymized on the server
 * (api/lane-rates.ts). No names, load IDs or revenue, and no clickable rows.
 */
export default function CompanyLaneRatesCard() {
  const { getToken } = useAuth();
  const [days, setDays] = useState('90');
  const [level, setLevel] = useState<LaneMarketRow['level']>('state');
  const [search, setSearch] = useState('');
  const [data, setData] = useState<LaneMarketResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);
    (async () => {
      try {
        const res = await fetch(`/api/lane-rates?days=${days}`, { cache: 'no-store', headers: await authHeader(getToken) });
        const body = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(body.error || `Lane rates error ${res.status}`);
        if (!cancelled) setData(body as LaneMarketResult);
      } catch (err) {
        if (!cancelled) setError(err instanceof Error ? err.message : 'Could not load lane rates');
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => { cancelled = true; };
  }, [days, getToken]);

  const rows = useMemo(() => {
    const q = search.trim().toLowerCase();
    return (data?.lanes ?? [])
      .filter(r => r.level === level)
      .filter(r => !q || `${r.origin} ${r.destination} ${r.equipment}`.toLowerCase().includes(q));
  }, [data, level, search]);

  return (
    <Card>
      <CardHeader className="pb-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <CardTitle className="text-sm font-medium flex items-center gap-2">
              <Building2 className="w-4 h-4" />
              Company lane rates
              <InfoTip text={`Carrier cost per load across all company loads, not only yours. Covered loads with a carrier rate only. A lane shows once it has ${MIN_LANE_LOADS}+ loads from other brokers; the typical range (middle half of loads) needs ${RANGE_MIN_LOADS}+ loads. All amounts are rounded to $${ROUND_TO}.`} />
            </CardTitle>
            <CardDescription className="text-xs">
              Anonymized: no customers, carriers, brokers or load IDs.
              {data && ` ${formatUSDate(data.start)} – ${formatUSDate(data.end)}.`}
            </CardDescription>
          </div>
          <div className="flex items-center gap-2">
            <Input value={search} onChange={e => setSearch(e.target.value)} placeholder="Search lane or equipment" className="h-9 w-48 text-xs" />
            <Select value={level} onValueChange={v => setLevel(v as LaneMarketRow['level'])}>
              <SelectTrigger className="h-9 w-36 text-xs"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="state">State → State</SelectItem>
                <SelectItem value="city">City → City</SelectItem>
              </SelectContent>
            </Select>
            <Select value={days} onValueChange={setDays}>
              <SelectTrigger className="h-9 w-32 text-xs"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="30">Last 30 days</SelectItem>
                <SelectItem value="90">Last 90 days</SelectItem>
                <SelectItem value="180">Last 180 days</SelectItem>
                <SelectItem value="365">Last 365 days</SelectItem>
              </SelectContent>
            </Select>
          </div>
        </div>
      </CardHeader>
      <CardContent className="p-0">
        {error && <p className="text-xs text-destructive px-6 pb-4">{error}</p>}
        {loading && !data && (
          <p className="text-xs text-muted-foreground px-6 pb-4 flex items-center gap-2"><Loader2 className="w-3.5 h-3.5 animate-spin" /> Loading lane rates…</p>
        )}
        {data && (
          <div className="overflow-auto max-h-[400px]">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="text-xs">Lane</TableHead>
                  <TableHead className="text-xs">Equipment</TableHead>
                  <TableHead className="text-xs text-right">Loads</TableHead>
                  <TableHead className="text-xs text-right">Avg cost</TableHead>
                  <TableHead className="text-xs text-right">Median cost</TableHead>
                  <TableHead className="text-xs text-right">Typical range</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {rows.map(r => (
                  <TableRow key={`${r.origin}|${r.destination}|${r.equipment}`}>
                    <TableCell className="text-xs">{r.origin} → {r.destination}</TableCell>
                    <TableCell className="text-xs text-muted-foreground">{r.equipment}</TableCell>
                    <TableCell className="text-xs text-right font-mono">{r.loads}</TableCell>
                    <TableCell className="text-xs text-right font-mono">{money(r.avgCost)}</TableCell>
                    <TableCell className="text-xs text-right font-mono">{money(r.medianCost)}</TableCell>
                    <TableCell className="text-xs text-right font-mono text-muted-foreground">
                      {r.typicalLow != null && r.typicalHigh != null ? `${money(r.typicalLow)} – ${money(r.typicalHigh)}` : '—'}
                    </TableCell>
                  </TableRow>
                ))}
                {rows.length === 0 && (
                  <TableRow>
                    <TableCell colSpan={6} className="text-xs text-muted-foreground text-center py-6">
                      No lanes with enough loads{search ? ' match this search' : ' in this period'}.
                    </TableCell>
                  </TableRow>
                )}
              </TableBody>
            </Table>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
