import { useData } from '@/context/DataContext';
import { ViewType } from '@/types/loads';
import { LayoutDashboard, Truck, MapPin, Users, AlertTriangle, Upload, Search, UserCheck, Building2, Lightbulb, Settings, X, Wallet } from 'lucide-react';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { useMemo, useRef } from 'react';
import AskClaude from '@/components/AskClaude';
import { useRole } from '@/auth/useRole';
import { isActiveLoad } from '@/lib/computeLoads';
import DateInputUS from '@/components/DateInputUS';
import TeamFilter from '@/components/TeamFilter';
import { REGION_NAMES } from '@/lib/regions';
import PeopleFilter from '@/components/PeopleFilter';
import { VIEW_MODE_HELP } from '@/lib/filters';
import { usePendingUsers } from '@/hooks/usePendingUsers';
import { UserButton } from '@clerk/react';
import NotificationBell from '@/components/NotificationBell';
import { formatBusinessDateTime, formatUSDate } from '@/lib/dates';

const navItems: { id: ViewType; label: string; icon: React.ElementType }[] = [
  { id: 'dashboard', label: 'Executive Overview', icon: LayoutDashboard },
  { id: 'productivity', label: 'Productivity', icon: Users },
  { id: 'service', label: 'Service Performance', icon: Truck },
  { id: 'lanes', label: 'Lane Intelligence', icon: MapPin },
  { id: 'customer-scorecard', label: 'Customer Scorecard', icon: Building2 },
  { id: 'carrier-scorecard', label: 'Carrier Scorecard', icon: UserCheck },
  { id: 'cash-flow', label: 'Cash Flow', icon: Wallet },
  { id: 'exceptions', label: 'Exception Center', icon: AlertTriangle },
  { id: 'insights', label: 'Insights', icon: Lightbulb },
  { id: 'settings', label: 'Settings', icon: Settings },
];

/** Sidebar CSV import is hidden — all data now comes from the Turvo API. Flip to true to bring it back. */
const SHOW_CSV_IMPORT = false;

export default function AppLayout({ children }: { children: React.ReactNode }) {
  const { can, canSeeAll } = useRole();
  const pendingUsers = usePendingUsers();
  
  const {
    currentView, setCurrentView, filters, setFilters, importCSV,
    teams, owners, equipmentTypes, comparisonMode, setComparisonMode,
    timeframePreset, setTimeframePreset, viewMode, setViewMode,
    dataSource, dataLoading, dataError, refreshLoads, rawLoads, historyLoads, apiStart, importBusy,
    resetFilters, filtersActive, asOf, setAsOf, snapshotAt, snapshots, lastSyncedAt,
  } = useData();

  // Same base as "Total Loads in Dataset": canceled/draft loads are synced but excluded from every metric.
  const activeCount = useMemo(() => rawLoads.filter(isActiveLoad).length, [rawLoads]);
  const inactiveCount = rawLoads.length - activeCount;
  const fmtN = (n: number) => n.toLocaleString('en-US');

  const sourceLabel =
  dataLoading ? 'Loading…' :
  dataSource === 'turvo'
   ? `Turvo · ${fmtN(activeCount)} loads${historyLoads.length ? ` + ${fmtN(historyLoads.length)} history` : ''}${lastSyncedAt ? ` · synced ${formatBusinessDateTime(lastSyncedAt)}` : ''}` :
  dataSource === 'csv' ? `CSV import · ${fmtN(activeCount)} loads` :
  'No data, open Settings';

  const sourceTitle = dataError ?? (
    rawLoads.length
      ? `${fmtN(activeCount)} active loads (${fmtN(rawLoads.length)} synced, ${fmtN(inactiveCount)} canceled/draft excluded).` +
        (historyLoads.length ? ` Plus ${fmtN(historyLoads.length)} imported history loads, used only for dates before ${formatUSDate(apiStart)}.` : '') +
        ' Click to refresh.'
      : 'Refresh data'
  );

  const fileRef = useRef<HTMLInputElement>(null);

  const handleUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      void importCSV(reader.result as string);
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  return (
    <div className="flex h-screen overflow-hidden">
      {/* Sidebar */}
      <aside className="w-60 bg-sidebar flex flex-col shrink-0">
        <div className="p-5 border-b border-sidebar-border">
          <h1 className="text-lg font-bold text-sidebar-primary-foreground flex items-center gap-2">
            <Truck className="w-5 h-5 text-sidebar-primary" />
            <span className="text-sidebar-foreground">FreightOps</span>
          </h1>
          <p className="text-xs text-sidebar-foreground/50 mt-1">Logistics Intelligence</p>
          <button
            type="button"
            title={sourceTitle}
           onClick={() => void refreshLoads()}
            className={`mt-2 w-full text-left text-[11px] leading-snug rounded px-2 py-1.5 transition-colors ${
              dataSource === 'turvo'
                ? 'bg-emerald-500/15 text-emerald-300'
                : dataError
                  ? 'bg-amber-500/15 text-amber-200'
                  : 'bg-sidebar-accent/40 text-sidebar-foreground/60'
            }`}
          >
            {sourceLabel}
          </button>
        </div>

        <nav className="flex-1 p-3 space-y-1 overflow-y-auto">
          {navItems.filter(({ id }) => can(`page.${id}`)).map(({ id, label, icon: Icon }) => (
            <button
              key={id}
              onClick={() => setCurrentView(id)}
              className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm transition-colors ${
                currentView === id
                  ? 'bg-sidebar-accent text-sidebar-primary font-medium'
                  : 'text-sidebar-foreground/70 hover:bg-sidebar-accent/50 hover:text-sidebar-foreground'
              }`}
            >
              <Icon className="w-4 h-4" />
              {label}
              {id === 'settings' && pendingUsers > 0 && (
                <span
                  className="ml-auto min-w-[20px] h-5 px-1.5 rounded-full bg-destructive text-destructive-foreground text-[11px] font-semibold flex items-center justify-center"
                  title={`${pendingUsers} ${pendingUsers === 1 ? 'person is' : 'people are'} waiting for access`}
                  aria-label={`${pendingUsers} waiting for access`}
                >
                  {pendingUsers}
                </span>
              )}
            </button>
          ))}
        </nav>

          {SHOW_CSV_IMPORT && (
          <div className="p-3 border-t border-sidebar-border">
            <input ref={fileRef} type="file" accept=".csv" onChange={handleUpload} className="hidden" />
            <button
              onClick={() => fileRef.current?.click()}
              disabled={importBusy || dataLoading}
              className="w-full flex items-center justify-center gap-2 px-3 py-2.5 rounded-lg text-sm bg-sidebar-primary/20 text-sidebar-primary hover:bg-sidebar-primary/30 transition-colors font-medium disabled:opacity-50"
            >
              <Upload className="w-4 h-4" />
              {importBusy ? 'Importing…' : 'Import Turvo CSV'}
            </button>
          </div>
        )}
      </aside>

      {/* Main */}
      <main className="flex-1 flex flex-col overflow-hidden">
        {/* Toolbar */}
        <header className="bg-card border-b px-6 py-3 flex items-center gap-3 shrink-0 flex-wrap">
          {/* Search on the left, notifications + profile on the right, always on one line */}
          <div className="flex items-center gap-3 w-full">
            <div className="relative flex-1 max-w-sm min-w-[180px]">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
              <Input
                placeholder="Search loads, customers, carriers, cities..."
                value={filters.search}
                onChange={e => setFilters(f => ({ ...f, search: e.target.value }))}
                className="pl-9 h-9"
              />
            </div>
            <div className="ml-auto flex items-center gap-2 shrink-0">
              <NotificationBell />
              <UserButton />
            </div>
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            {/* Timeframe Preset */}
            <Select value={timeframePreset} onValueChange={v => setTimeframePreset(v as any)}>
              <SelectTrigger className="h-9 w-28 text-xs"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="rolling7">Rolling 7</SelectItem>
                <SelectItem value="rolling30">Rolling 30</SelectItem>
                <SelectItem value="rolling90">Rolling 90</SelectItem>
                <SelectItem value="mtd">MTD</SelectItem>
                <SelectItem value="qtd">QTD</SelectItem>
                <SelectItem value="ytd">YTD</SelectItem>
                <SelectItem value="custom">Custom</SelectItem>
              </SelectContent>
            </Select>

            {/* Custom date range (always visible for reference, editable when custom) */}
                    <DateInputUS
              value={filters.dateRange.start}
              onChange={iso => {
                setTimeframePreset('custom');
                setFilters(f => ({ ...f, dateRange: { ...f.dateRange, start: iso } }));
              }}
              className="w-36"
            />
            <span className="text-muted-foreground text-xs">to</span>
            <DateInputUS
              value={filters.dateRange.end}
              onChange={iso => {
                setTimeframePreset('custom');
                setFilters(f => ({ ...f, dateRange: { ...f.dateRange, end: iso } }));
              }}
              className="w-36"
            />

            {/* Compare Mode */}
            <Select value={comparisonMode} onValueChange={v => setComparisonMode(v as any)}>
              <SelectTrigger className="h-9 w-36 text-xs"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="prior">Prior Period</SelectItem>
                <SelectItem value="yoy">Same Period Last Year</SelectItem>
              </SelectContent>
            </Select>

            {/* View Mode: Booked vs Locked */}
            <Select value={viewMode} onValueChange={v => setViewMode(v as any)}>
              <SelectTrigger className="h-9 w-28 text-xs" title={VIEW_MODE_HELP}><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="booked">Booked</SelectItem>
                <SelectItem value="locked">Locked</SelectItem>
              </SelectContent>
            </Select>

            {/* As of: live data, or a saved snapshot (e.g. Monday 8 AM for a weekly report) */}
            <Select value={asOf ?? 'live'} onValueChange={v => setAsOf(v === 'live' ? null : v)}>
              <SelectTrigger
                className={`h-9 w-52 text-xs ${asOf ? 'border-warning text-warning' : ''}`}
                title="Show the data exactly as it was at a past sync. Snapshots exist only from the day they were switched on."
              >
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="live">As of: live (latest sync)</SelectItem>
                {snapshots.map(s => (
                  <SelectItem key={s.takenAt} value={s.takenAt}>As of: {formatBusinessDateTime(s.takenAt)}</SelectItem>
                ))}
                {snapshots.length === 0 && <SelectItem value="none" disabled>No snapshots saved yet</SelectItem>}
              </SelectContent>
            </Select>

            {/* People and Team filters: only for roles that see everyone's loads (a Broker only has their own) */}
            {canSeeAll && (
              <>
                {/* Account owners: none selected = whole team; several = combined totals */}
                <PeopleFilter
                  people={owners}
                  selected={filters.owners}
                  onChange={owners => setFilters(f => ({ ...f, owners }))}
                />

                {/* Teams: include / exclude */}
                <TeamFilter
                  teams={teams}
                  excluded={filters.excludedTeams}
                  onChange={excludedTeams => setFilters(f => ({ ...f, excludedTeams }))}
                />
              </>
            )}

            {/* Pickup / delivery regions (lib/regions.ts) */}
            <Select value={filters.pickupRegion ?? 'all'} onValueChange={v => setFilters(f => ({ ...f, pickupRegion: v }))}>
              <SelectTrigger className="h-9 w-48 text-xs" aria-label="Pickup region"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All Pickup Regions</SelectItem>
                {REGION_NAMES.map(r => <SelectItem key={r} value={r}>Pickup: {r}</SelectItem>)}
              </SelectContent>
            </Select>
            <Select value={filters.deliveryRegion ?? 'all'} onValueChange={v => setFilters(f => ({ ...f, deliveryRegion: v }))}>
              <SelectTrigger className="h-9 w-48 text-xs" aria-label="Delivery region"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All Delivery Regions</SelectItem>
                {REGION_NAMES.map(r => <SelectItem key={r} value={r}>Delivery: {r}</SelectItem>)}
              </SelectContent>
            </Select>

            {/* Equipment */}
            <Select value={filters.equipmentType} onValueChange={v => setFilters(f => ({ ...f, equipmentType: v }))}>
              <SelectTrigger className="h-9 w-36 text-xs"><SelectValue placeholder="Equipment" /></SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All Equipment</SelectItem>
                {equipmentTypes.map(t => <SelectItem key={t} value={t}>{t}</SelectItem>)}
              </SelectContent>
            </Select>

            <button
              type="button"
              onClick={resetFilters}
              disabled={!filtersActive}
              className="h-9 flex items-center gap-1.5 px-3 rounded-md border text-xs text-muted-foreground hover:bg-muted hover:text-foreground transition-colors disabled:opacity-40 disabled:pointer-events-none"
            >
              <X className="w-3.5 h-3.5" />
              Clear filters
            </button>
          </div>
        </header>

        {asOf && (
          <div className="px-6 py-2 text-xs bg-warning/10 border-b border-warning/30 text-warning flex items-center gap-2">
            Showing data as of {formatBusinessDateTime(snapshotAt ?? asOf)} (saved snapshot), not live.
            <button type="button" className="underline" onClick={() => setAsOf(null)}>Back to live</button>
          </div>
        )}

        {/* Content */}
        {/* Extra bottom space when the floating Ask Claude button is shown, so it never covers the end of a table */}
        <div className={`flex-1 overflow-auto p-6 ${can('askClaude') ? 'pb-24' : ''}`}>
          {children}
        </div>
      </main>

      {/* Admin + management only for now */}
      {can('askClaude') && <AskClaude />}
    </div>
  );
}
