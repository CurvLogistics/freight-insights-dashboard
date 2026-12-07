import { useRef, useState } from 'react';
import { Card, CardHeader, CardTitle, CardDescription, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Alert, AlertTitle, AlertDescription } from '@/components/ui/alert';
import { useData } from '@/context/DataContext';
import { useAuth } from '@clerk/react';
import { triggerSync, importHistoricalLoads, removeHistoricalLoads } from '@/lib/loadsRepository';
import { useRole } from '@/auth/useRole';
import UsersRolesCard from '@/components/UsersRolesCard';
import RolesPermissionsCard from '@/components/RolesPermissionsCard';
import { isActiveLoad } from '@/lib/computeLoads';
import { getDatasetBounds } from '@/lib/comparison';
import { Loader2, AlertTriangle, RefreshCw, Download, Database, History, Upload, Trash2 } from 'lucide-react';
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, AlertDialogTrigger,
} from '@/components/ui/alert-dialog';
import { formatUSDate, formatUSDateTime } from '@/lib/dates';
import { checkHistoryCsv, REQUIRED_HISTORY_COLUMNS } from '@/lib/historyImport';

const sourceLabels = {
  turvo: 'Turvo (daily API sync)',
  csv: 'CSV import (this browser only)',
  none: 'No data yet',
} as const;

/** Sync changes shared data, so only roles with sync.run see the buttons (the server checks it too). */
function TurvoSyncCard({ canSync }: { canSync: boolean }) {
  const { getToken } = useAuth();
  const { dataSource, dataLoading, dataError, rawLoads, lastSyncedAt, lastSyncFailedCount, refreshLoads } = useData();
  const [syncing, setSyncing] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const bounds = getDatasetBounds(rawLoads);

  const handleSync = async (days = 45) => {
    setSyncing(true);
    setMessage(null);
    try {
      await triggerSync(getToken, days);
      setMessage(`Sync of the last ${days} days started. It usually takes a few minutes${days > 45 ? ' (longer for 180 days)' : ''}. Click Refresh afterwards to load the new data.`);
    } catch (err) {
      setMessage(err instanceof Error ? err.message : 'Sync failed to start');
    } finally {
      setSyncing(false);
    }
  };

  return (
    <Card>
      <CardHeader>
        <div className="flex items-center justify-between gap-3">
          <div>
            <CardTitle className="text-lg flex items-center gap-2">
              <Database className="w-4 h-4" />
              Turvo Sync
            </CardTitle>
            <CardDescription>
              Shipments are pulled from Turvo twice a day, around 4 AM and 12 PM ET. Credentials are stored on the server, never in the browser.
            </CardDescription>
          </div>
          <div className="flex gap-2 shrink-0">
            {canSync && (
              <>
                <Button variant="outline" size="sm" onClick={() => void handleSync(180)} disabled={syncing} className="gap-1.5" title="Turvo's API maximum. Run once to backfill; the daily sync keeps it going.">
                  <History className="w-3.5 h-3.5" />
                  Backfill 180 days
                </Button>
                <Button size="sm" onClick={() => void handleSync()} disabled={syncing} className="gap-1.5">
                  {syncing ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Download className="w-3.5 h-3.5" />}
                  Sync now
                </Button>
              </>
            )}
            <Button variant="outline" size="sm" onClick={() => void refreshLoads()} disabled={dataLoading} className="gap-1.5">
              {dataLoading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <RefreshCw className="w-3.5 h-3.5" />}
              Refresh
            </Button>
          </div>
        </div>
      </CardHeader>
      <CardContent className="space-y-3 text-sm">
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div className="rounded-lg border p-3">
            <p className="text-xs text-muted-foreground">Active source</p>
            <p className="font-medium mt-0.5">{dataLoading ? 'Loading…' : sourceLabels[dataSource]}</p>
          </div>
          <div className="rounded-lg border p-3">
            <p className="text-xs text-muted-foreground">Loads synced</p>
            <p className="font-medium mt-0.5">{rawLoads.length.toLocaleString('en-US')}</p>
            <p className="text-[11px] text-muted-foreground">
              {rawLoads.filter(isActiveLoad).length.toLocaleString('en-US')} active · {rawLoads.filter(l => !isActiveLoad(l)).length.toLocaleString('en-US')} canceled/draft (excluded from metrics)
            </p>
            {bounds.min && <p className="text-[11px] text-muted-foreground">{formatUSDate(bounds.min)} – {formatUSDate(bounds.max)}</p>}
          </div>
          <div className="rounded-lg border p-3">
            <p className="text-xs text-muted-foreground">Last synced</p>
            <p className="font-medium mt-0.5">
              {lastSyncedAt ? formatUSDateTime(lastSyncedAt) : 'Never'}
            </p>
            {/* Lets QA confirm a clean sync without server logs (QA 20 Nov: couldn't verify 0 failed loads). */}
            {lastSyncFailedCount != null && (
              <p className={`text-[11px] ${lastSyncFailedCount > 0 ? 'text-warning' : 'text-muted-foreground'}`}>
                {lastSyncFailedCount === 0
                  ? 'All loads read from Turvo · 0 failed'
                  : `${lastSyncFailedCount.toLocaleString('en-US')} load${lastSyncFailedCount === 1 ? '' : 's'} failed to read from Turvo`}
              </p>
            )}
          </div>
        </div>
        {message && <p className="text-xs text-muted-foreground">{message}</p>}
        {dataError && (
          <Alert>
            <AlertTriangle className="h-4 w-4" />
            <AlertTitle>Using fallback data</AlertTitle>
            <AlertDescription className="text-xs">{dataError}</AlertDescription>
          </Alert>
        )}
      </CardContent>
    </Card>
  );
}

function HistoryImportCard() {
  const { getToken } = useAuth();
  const { periodLoads, historyLoads, apiStart, refreshLoads } = useData();
  const fileRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [warnings, setWarnings] = useState<string[]>([]);
  const { min } = getDatasetBounds(periodLoads);
  const historyRange = getDatasetBounds(historyLoads);

  const removeHistory = async () => {
    setBusy(true);
    setError(null);
    setWarnings([]);
    setMessage('Removing imported history…');
    try {
      const { removed } = await removeHistoricalLoads(getToken);
      setMessage(`Removed ${removed.toLocaleString('en-US')} imported loads. Loads synced from Turvo were not touched.`);
      await refreshLoads();
    } catch (err) {
      setMessage(null);
      setError(err instanceof Error ? err.message : 'Remove failed');
    } finally {
      setBusy(false);
    }
  };

  const handleFile = async (file: File) => {
    setBusy(true);
    setError(null);
    setWarnings([]);
    setMessage(`Reading ${file.name}…`);
    try {
      // Check the file before uploading anything: it needs IDs, dates and real revenue / cost.
      const check = checkHistoryCsv(await file.text());
      if (check.error) { setMessage(null); setError(check.error); return; }
      setWarnings(check.warnings);
      const { added, updated, skipped } = await importHistoricalLoads(getToken, check.loads, (d, t) => setMessage(`Uploading ${d.toLocaleString('en-US')} / ${t.toLocaleString('en-US')}…`));
      const n = (x: number) => x.toLocaleString('en-US');
      setMessage(`Added ${n(added)} historical loads${updated ? `, updated ${n(updated)} imported earlier` : ''} (${n(skipped)} already synced from Turvo were kept as-is).`);
      await refreshLoads();
    } catch (err) {
      setMessage(null);
      setError(err instanceof Error ? err.message : 'Import failed');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card>
      <CardHeader>
        <div className="flex items-center justify-between gap-3">
          <div>
            <CardTitle className="text-lg flex items-center gap-2">
              <History className="w-4 h-4" />
              Historical data (for year-over-year)
            </CardTitle>
            <CardDescription>
              Turvo’s API only returns the last 180 days, so “Same period last year” needs older loads imported once.
              Export shipments from Turvo (Reports → Shipments, CSV) going back at least 13 months and upload it here.
              It’s saved on the server for everyone; loads already synced from the API are never overwritten.
            </CardDescription>
          </div>
          <Button size="sm" variant="outline" disabled={busy} onClick={() => fileRef.current?.click()} className="gap-1.5 shrink-0">
            {busy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Upload className="w-3.5 h-3.5" />}
            Import Turvo CSV
          </Button>
          <input
            ref={fileRef}
            type="file"
            accept=".csv,text/csv"
            className="hidden"
            onChange={e => { const f = e.target.files?.[0]; e.target.value = ''; if (f) void handleFile(f); }}
          />
        </div>
      </CardHeader>
      <CardContent className="text-sm space-y-1">
        {historyLoads.length > 0 && (
          <div className="flex items-center justify-between gap-3 rounded-md border bg-muted/40 px-3 py-2 mb-2">
            <p className="text-xs">
              <span className="font-medium">Imported history: {historyLoads.length.toLocaleString('en-US')} loads</span>
              {historyRange.min && ` (${formatUSDate(historyRange.min)} – ${formatUSDate(historyRange.max)})`}.
              {apiStart && ` Only used for dates before ${formatUSDate(apiStart)}, when the Turvo API data starts; it’s not counted in the load totals or data quality.`}
            </p>
            <AlertDialog>
              <AlertDialogTrigger asChild>
                <Button size="sm" variant="outline" disabled={busy} className="gap-1.5 shrink-0 text-destructive">
                  <Trash2 className="w-3.5 h-3.5" /> Remove imported data
                </Button>
              </AlertDialogTrigger>
              <AlertDialogContent>
                <AlertDialogHeader>
                  <AlertDialogTitle>Remove imported history?</AlertDialogTitle>
                  <AlertDialogDescription>
                    This removes all {historyLoads.length.toLocaleString('en-US')} loads imported from a Turvo CSV, for everyone.
                    Loads synced from the Turvo API are not touched. Year-over-year and older date ranges will have no data
                    until you import a file again.
                  </AlertDialogDescription>
                </AlertDialogHeader>
                <AlertDialogFooter>
                  <AlertDialogCancel>Cancel</AlertDialogCancel>
                  <AlertDialogAction onClick={() => void removeHistory()} className="bg-destructive text-destructive-foreground hover:bg-destructive/90">
                    Remove
                  </AlertDialogAction>
                </AlertDialogFooter>
              </AlertDialogContent>
            </AlertDialog>
          </div>
        )}
        <p className="text-xs text-muted-foreground">
          Data currently starts {min ? formatUSDate(min) : '—'}.
          {' '}Year-over-year works for any range whose last-year dates are on or after that day.
        </p>
        <p className="text-xs text-muted-foreground">The export needs: {REQUIRED_HISTORY_COLUMNS}</p>
        {message && <p className="text-xs text-muted-foreground">{message}</p>}
        {error && (
          <Alert variant="destructive">
            <AlertTriangle className="h-4 w-4" />
            <AlertTitle>Can’t import this file</AlertTitle>
            <AlertDescription className="text-xs">{error}</AlertDescription>
          </Alert>
        )}
        {warnings.map(w => <p key={w} className="text-xs text-warning">{w}</p>)}
      </CardContent>
    </Card>
  );
}

/** Historical CSV import (needs data.import) — loads synced from the Turvo API always win over CSV rows with the same ID. */
const SHOW_CSV_IMPORT = true;

const SettingsView = () => {
  const { can } = useRole();
  return (
    <div className="p-6 space-y-6 max-w-4xl">
      <div>
        <h2 className="text-2xl font-bold">Settings</h2>
        <p className="text-sm text-muted-foreground">Manage integrations and data connections</p>
      </div>
      <TurvoSyncCard canSync={can('sync.run')} />
      {can('users.manage') && <UsersRolesCard />}
      {can('users.manage') && <RolesPermissionsCard />}
      {SHOW_CSV_IMPORT && can('data.import') && <HistoryImportCard />}
    </div>
  );
};

export default SettingsView;
