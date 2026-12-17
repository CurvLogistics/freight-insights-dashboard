import React, { createContext, useContext, useState, useMemo, useCallback, useEffect } from 'react';
import { Load, ComputedLoad, DataQuality, ViewType } from '@/types/loads';
import { computeDataQuality, parseCSV, isActiveLoad } from '@/lib/computeLoads';
import { useAuth } from '@clerk/react';
import { fetchLoadsFromApi, fetchSnapshots, type SnapshotInfo } from '@/lib/loadsRepository';
import { normalizeCityNames } from '@/lib/cityNames';
import { mergeBrokerAliases } from '@/lib/brokerNames';
import { getComparisonWindow, daysIn, type ComparisonMode, type ComparisonWindow, type DateRange } from '@/lib/comparison';
import {
  type Filters, type TimeframePreset, type ViewMode,
  getPresetRange, selectLoads, teamOf, ownerOf, dedupeLoads,
} from '@/lib/filters';
import { splitHistory } from '@/lib/history';
import { PAGE_IDS } from '@/auth/permissions';
import { requestedStartView, clearStartView } from '@/lib/startView';

export type { ComparisonMode, TimeframePreset, ViewMode, Filters };
export type DataSource = 'turvo' | 'csv' | 'none';

interface DataContextType {
  /** Loads from the Turvo API sync — the dataset (counts, data quality, cash flow, notifications). */
  rawLoads: Load[];
  /** What date ranges and comparisons read from: API loads + imported CSV history before the API starts. */
  periodLoads: Load[];
  /** Every load imported from a historical Turvo CSV (Settings → Historical data). */
  historyLoads: Load[];
  /** First date with API data (YYYY-MM-DD); imported history is only used before it. */
  apiStart: string;
  /** Current period, all filters applied. Every page uses this. */
  loads: ComputedLoad[];
  /** Comparison period, same filters. Empty when that window isn't fully synced. */
  prevLoads: ComputedLoad[];
  compWindow: ComparisonWindow;
  /**
   * Comparison for headline KPI totals. Same as prevLoads when the window is fully synced;
   * when it is only mostly synced (compWindow.partial) it holds the synced days and a scale
   * to apply to summed metrics. null = nothing to compare against.
   */
  kpiPrev: KpiPrev | null;
  dataQuality: DataQuality;
  filters: Filters;
  setFilters: React.Dispatch<React.SetStateAction<Filters>>;
  currentView: ViewType;
  setCurrentView: (v: ViewType) => void;
  importCSV: (text: string) => Promise<void>;
  importBusy: boolean;
  teams: string[];
  owners: string[];
  equipmentTypes: string[];
  comparisonMode: ComparisonMode;
  setComparisonMode: (m: ComparisonMode) => void;
  timeframePreset: TimeframePreset;
  setTimeframePreset: (p: TimeframePreset) => void;
  viewMode: ViewMode;
  setViewMode: (m: ViewMode) => void;
  dataSource: DataSource;
  dataLoading: boolean;
  dataError: string | null;
  lastSyncedAt: string | null;
  /** Loads the last sync could not read from Turvo (null = not reported by the sync server). */
  lastSyncFailedCount: number | null;
  /** null = live (latest sync). Otherwise the snapshot time being shown. */
  asOf: string | null;
  setAsOf: (iso: string | null) => void;
  snapshotAt: string | null;
  snapshots: SnapshotInfo[];
  refreshLoads: () => Promise<void>;
  resetFilters: () => void;
  filtersActive: boolean;
}

export interface KpiPrev {
  loads: ComputedLoad[];
  /** Multiply loads / revenue / profit by this (1 when fully synced). Never margin %. */
  scale: number;
  /** The full comparison window, e.g. 06/05–09/02 for Rolling 90 ending 12/01. */
  range: DateRange;
  /** Days actually synced, when fewer than the window length. */
  coveredDays: number | null;
  totalDays: number;
}

const DataContext = createContext<DataContextType | null>(null);

export function useData() {
  const ctx = useContext(DataContext);
  if (!ctx) throw new Error('useData must be used within DataProvider');
  return ctx;
}

const DEFAULT_PRESET: TimeframePreset = 'rolling30';
const makeDefaultFilters = (): Filters => ({
  dateRange: getPresetRange(DEFAULT_PRESET)!, // yesterday back 30 full days
  excludedTeams: [],
  owners: [],
  equipmentType: 'all',
  search: '',
  pickupRegion: 'all',
  deliveryRegion: 'all',
});

/** Page named in the link (?view=insights), if it's a real page. */
const viewFromUrl = (): ViewType => {
  try {
    const v = requestedStartView();
    return v && (PAGE_IDS as readonly string[]).includes(v) ? (v as ViewType) : 'dashboard';
  } catch {
    return 'dashboard';
  }
};

/** The people / group picked in the toolbar, kept per browser so a refresh doesn't reset it. */
const OWNERS_KEY = 'freightops.selectedOwners';
const readSavedOwners = (): string[] => {
  try {
    const v = JSON.parse(localStorage.getItem(OWNERS_KEY) ?? '[]');
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [];
  } catch {
    return [];
  }
};

export function DataProvider({ children }: { children: React.ReactNode }) {
  const { getToken } = useAuth();
    // Everything the server sends: API loads + imported CSV history. Split right below.
  const [allLoads, setRawLoads] = useState<Load[]>([]);
  const { synced: rawLoads, history: historyLoads, periodLoads, apiStart } = useMemo(() => splitHistory(allLoads), [allLoads]);
  const [dataSource, setDataSource] = useState<DataSource>('none');
  const [dataLoading, setDataLoading] = useState(true);
  const [dataError, setDataError] = useState<string | null>(null);
  const [lastSyncedAt, setLastSyncedAt] = useState<string | null>(null);
  const [lastSyncFailedCount, setLastSyncFailedCount] = useState<number | null>(null);
  const [asOf, setAsOf] = useState<string | null>(null);
  const [snapshotAt, setSnapshotAt] = useState<string | null>(null);
  const [snapshots, setSnapshots] = useState<SnapshotInfo[]>([]);
  // ?view=insights opens that page (the Monday email links here); the role check in Index.tsx still applies.
  const [currentView, setCurrentView] = useState<ViewType>(viewFromUrl);
  // Drop ?view= once it has opened the page, so a refresh or a later click isn't pulled back to it.
  useEffect(() => { clearStartView(); }, []);
  const [comparisonMode, setComparisonMode] = useState<ComparisonMode>('prior');
  const [timeframePreset, setTimeframePresetState] = useState<TimeframePreset>(DEFAULT_PRESET);
  const [viewMode, setViewMode] = useState<ViewMode>('booked');
  const [filters, setFilters] = useState<Filters>(() => ({ ...makeDefaultFilters(), owners: readSavedOwners() }));
  // Save the selection whenever it changes ("Whole team" / Clear filters saves an empty list).
  useEffect(() => {
    try { localStorage.setItem(OWNERS_KEY, JSON.stringify(filters.owners)); } catch { /* storage blocked */ }
  }, [filters.owners]);
  const importBusy = false;

  const refreshLoads = useCallback(async () => {
    setDataLoading(true);
    setDataError(null);
    try {
      const { loads: apiLoads, lastSyncedAt: synced, snapshotAt: snap, lastSyncFailedCount: failed } = await fetchLoadsFromApi(getToken, asOf);
      // One spelling per city ("The Bronx" / "Bronx"), so a lane is never split in two (RPT-19).
      setRawLoads(normalizeCityNames(mergeBrokerAliases(dedupeLoads(apiLoads))));
      setDataSource(apiLoads.length > 0 ? 'turvo' : 'none');
      setLastSyncedAt(synced);
      setLastSyncFailedCount(failed);
      setSnapshotAt(snap);
      if (apiLoads.length === 0) setDataError('No Turvo loads synced yet. Run a sync from Settings.');
    } catch (err) {
      setRawLoads([]);
      setSnapshotAt(null);
      setLastSyncFailedCount(null);
      setDataSource('none');
      setDataError(err instanceof Error ? err.message : 'Could not reach Turvo sync');
    } finally {
      setDataLoading(false);
    }
  }, [getToken, asOf]);

  useEffect(() => { void refreshLoads(); }, [refreshLoads]);
  useEffect(() => { void fetchSnapshots(getToken).then(setSnapshots); }, [getToken, lastSyncedAt]);

  const setTimeframePreset = useCallback((preset: TimeframePreset) => {
    setTimeframePresetState(preset);
    const range = getPresetRange(preset);
    if (range) setFilters(f => ({ ...f, dateRange: range }));
  }, []);

  const resetFilters = useCallback(() => {
    setFilters(makeDefaultFilters());
    setTimeframePresetState(DEFAULT_PRESET);
    setComparisonMode('prior');
    setViewMode('booked');
  }, []);

  const defaults = makeDefaultFilters();
  const filtersActive =
    filters.dateRange.start !== defaults.dateRange.start || filters.dateRange.end !== defaults.dateRange.end ||
    filters.excludedTeams.length > 0 || filters.owners.length > 0 || 
    filters.equipmentType !== 'all' || filters.search !== '' ||
    (filters.pickupRegion ?? 'all') !== 'all' || (filters.deliveryRegion ?? 'all') !== 'all' ||
    timeframePreset !== DEFAULT_PRESET || comparisonMode !== 'prior' || viewMode !== 'booked';

  const active = useMemo(() => rawLoads.filter(isActiveLoad), [rawLoads]);
  const teams = useMemo(() => [...new Set(active.map(teamOf))].sort(), [active]);
  const owners = useMemo(() => [...new Set(active.map(ownerOf))].sort((a, b) => a.localeCompare(b)), [active]);
  // Drop saved people who are no longer in the data (renamed or left), so a stale
  // selection doesn't quietly show 0 loads.
  useEffect(() => {
    if (owners.length === 0) return; // still loading
    setFilters(f => {
      const kept = f.owners.filter(o => owners.includes(o));
      return kept.length === f.owners.length ? f : { ...f, owners: kept };
    });
  }, [owners]);
  const equipmentTypes = useMemo(() => [...new Set(active.map(l => l.equipmentType).filter(Boolean) as string[])].sort(), [active]);

  const loads = useMemo(
    () => selectLoads(periodLoads, filters, filters.dateRange, viewMode),
    [periodLoads, filters, viewMode],
  );

  const compWindow = useMemo(
    () => getComparisonWindow(filters.dateRange, comparisonMode, periodLoads),
    [filters.dateRange, comparisonMode, periodLoads],
  );

  const prevLoads = useMemo(
    () => (compWindow.covered && compWindow.range ? selectLoads(periodLoads, filters, compWindow.range, viewMode) : []),
    [periodLoads, filters, compWindow, viewMode],
  );

  const kpiPrev = useMemo<KpiPrev | null>(() => {
    const { range, covered, partial } = compWindow;
    if (!range) return null;
    if (covered) return { loads: prevLoads, scale: 1, range, coveredDays: null, totalDays: daysIn(range) };
    if (!partial) return null;
    return {
      loads: selectLoads(periodLoads, filters, partial.range, viewMode),
      scale: partial.scale, range, coveredDays: partial.coveredDays, totalDays: partial.totalDays,
    };
  }, [compWindow, prevLoads, periodLoads, filters, viewMode]);

  const dataQuality = useMemo(() => computeDataQuality(rawLoads), [rawLoads]);

  const importCSV = useCallback(async (text: string) => {
    const parsed = parseCSV(text);
    if (parsed.length === 0) {
      setDataError('CSV parsed to 0 loads. Check that the headers match the Turvo export columns.');
      return;
    }
    setDataError(null);
    setRawLoads(normalizeCityNames(mergeBrokerAliases(parsed)));
    setDataSource('csv');
  }, []);

  return (
    <DataContext.Provider value={{
      rawLoads, periodLoads, historyLoads, apiStart, loads, prevLoads, compWindow, kpiPrev, dataQuality, filters, setFilters,
      currentView, setCurrentView, importCSV, importBusy, teams, owners, equipmentTypes,
      comparisonMode, setComparisonMode, timeframePreset, setTimeframePreset,
      viewMode, setViewMode, dataSource, dataLoading, dataError, lastSyncedAt, lastSyncFailedCount,
      asOf, setAsOf, snapshotAt, snapshots,
      refreshLoads, resetFilters, filtersActive,
    }}>
      {children}
    </DataContext.Provider>
  );
}
