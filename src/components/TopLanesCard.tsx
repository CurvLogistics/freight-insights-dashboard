import { useMemo, useState } from 'react';
import { TrendingUp } from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { useData } from '@/context/DataContext';
import { useRole } from '@/auth/useRole';
import { useSavedGroups } from '@/hooks/useSavedGroups';
import { groupForSelection } from '@/lib/peopleGroups';
import { topLanesByVolume, type NameCount } from '@/lib/topLanes';
import { formatUSDate } from '@/lib/dates';

const money = (n: number | null) => (n == null ? '—' : `$${Math.round(n).toLocaleString('en-US')}`);
const firstName = (name: string) => (name === 'Unassigned' ? name : name.split(' ')[0]);
const list = (items: NameCount[], max: number, short = false) =>
  items.slice(0, max).map(i => `${short ? firstName(i.name) : i.name} ${i.loads}`).join(' · ') + (items.length > max ? ` · +${items.length - max}` : '');

/**
 * Top lanes by load count for whoever is picked in the people filter (a person, a group like
 * "Agent team", or the whole team), with who runs each lane — so agents can see and sell each
 * other's strong lanes. Follows every toolbar filter (dates, teams, equipment, search).
 */
export default function TopLanesCard() {
  const { loads, filters } = useData();
  const { groups } = useSavedGroups();
  // A Broker only has their own loads: no team, no people filter, no "Run by"
  const { canSeeAll } = useRole();
  const [limit, setLimit] = useState(10);
  const rows = useMemo(() => topLanesByVolume(loads, limit), [loads, limit]);

  const who = !canSeeAll ? 'Your loads'
    : filters.owners.length === 0 ? 'Whole team'
    : groupForSelection(filters.owners, groups)?.name
    ?? (filters.owners.length <= 2 ? filters.owners.join(' + ') : `${filters.owners.length} people`);
  const showAgents = canSeeAll && filters.owners.length !== 1;
  // Brokers get rates, margin and cost per lane, but not who the customers are
  const showCustomers = canSeeAll;

  return (
    <Card>
      <CardHeader className="pb-3">
        <div className="flex items-center justify-between flex-wrap gap-2">
          <CardTitle className="text-base flex items-center gap-2">
            <TrendingUp className="h-4 w-4 text-primary" />
            Top lanes by volume · {who}
          </CardTitle>
          <div className="flex gap-1">
            {[10, 25].map(n => (
              <button key={n} type="button" onClick={() => setLimit(n)}
                className={`px-2 py-1 rounded text-xs ${limit === n ? 'bg-primary text-primary-foreground' : 'bg-muted text-muted-foreground hover:text-foreground'}`}>
                Top {n}
              </button>
            ))}
          </div>
        </div>
        {canSeeAll && (
          <p className="text-xs text-muted-foreground">
            Pick a person or group in the people filter to see their strongest lanes{showAgents ? ', and who runs each one' : ''}.
          </p>
        )}
      </CardHeader>
      <CardContent className="p-0">
        {rows.length === 0 ? (
          <p className="text-xs text-muted-foreground px-6 pb-6">No loads with a lane for this selection.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="text-muted-foreground border-b bg-muted/30">
                  <th className="text-left py-2 px-3 w-8">#</th>
                  <th className="text-left py-2 px-3">Lane</th>
                  <th className="text-right py-2 px-3">Loads</th>
                  <th className="text-right py-2 px-3">Share</th>
                  <th className="text-right py-2 px-3">Avg rate</th>
                  <th className="text-right py-2 px-3">Avg cost</th>
                  <th className="text-right py-2 px-3">Margin</th>
                  <th className="text-right py-2 px-3">Last run</th>
                  {showAgents && <th className="text-left py-2 px-3">Run by</th>}
                  {showCustomers && <th className="text-left py-2 px-3">Top customers</th>}
                </tr>
              </thead>
              <tbody>
                {rows.map((r, i) => (
                  <tr key={r.lane} className="border-b last:border-0 hover:bg-muted/30">
                    <td className="py-1.5 px-3 text-muted-foreground">{i + 1}</td>
                    <td className="py-1.5 px-3 font-medium whitespace-nowrap">{r.lane}</td>
                    <td className="py-1.5 px-3 text-right font-mono">{r.loads}</td>
                    <td className="py-1.5 px-3 text-right font-mono text-muted-foreground">{r.sharePct.toFixed(0)}%</td>
                    <td className="py-1.5 px-3 text-right font-mono">{money(r.avgRate)}</td>
                    <td className="py-1.5 px-3 text-right font-mono">{money(r.avgCost)}</td>
                    <td className="py-1.5 px-3 text-right font-mono">{r.margin == null ? '—' : `${r.margin.toFixed(1)}%`}</td>
                    <td className="py-1.5 px-3 text-right font-mono whitespace-nowrap">{r.lastRun ? formatUSDate(r.lastRun) : '—'}</td>
                    {showAgents && <td className="py-1.5 px-3 whitespace-nowrap" title={list(r.agents, 99)}>{list(r.agents, 3, true)}</td>}
                    {showCustomers && <td className="py-1.5 px-3 text-muted-foreground max-w-[260px] truncate" title={list(r.customers, 99)}>{list(r.customers, 2)}</td>}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
