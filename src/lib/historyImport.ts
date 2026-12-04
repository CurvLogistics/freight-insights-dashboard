import type { Load } from '@/types/loads';
import { parseCSV, normalizeCsvHeader } from '@/lib/computeLoads';

/** What the Settings → Historical data import needs from a Turvo export, in plain words. */
export const REQUIRED_HISTORY_COLUMNS =
  'Load / Shipment ID (the CL-number), a pickup or delivery date, customer revenue and carrier cost. ' +
  'Customer, carrier, broker, origin, destination, equipment and status are recommended.';

export interface HistoryImportCheck {
  /** Loads ready to upload (have an ID and a date). Empty when error is set. */
  loads: Load[];
  /** Rows dropped because they have no pickup or delivery date. */
  skippedNoDate: number;
  /** Rows dropped because they have no load ID. */
  skippedNoId: number;
  /** Plain-English reason the file can't be imported, or null. */
  error: string | null;
  /** Non-blocking notes (e.g. some rows skipped, no broker column). */
  warnings: string[];
}

/**
 * Turvo fills "Account owner" with its automation user on most loads. That isn't a person, so those
 * loads are imported with no broker (they show as "Unassigned") instead of as an agent called TurvoBot.
 */
const NOT_A_PERSON = new Set(['turvobot', 'turvo bot', 'turvo']);
const isNotAPerson = (name?: string) => !!name && NOT_A_PERSON.has(name.trim().toLowerCase());

const hasDate = (l: Load) => !!(l.scheduledPickupDate || l.pickupDate || l.deliveryDate || l.scheduledDeliveryDate);

/**
 * Parses a Turvo CSV export for the historical import and checks it's usable before anything is
 * uploaded: every load needs an ID and a date (otherwise it can't be placed in any period) and the
 * file needs real revenue / carrier cost (an export with $0 everywhere would make last year look empty).
 */
export function checkHistoryCsv(text: string): HistoryImportCheck {
  const firstLine = text.replace(/^\uFEFF/, '').split(/\r?\n/, 1)[0] ?? '';
  const columns = firstLine.split(',').map(c => c.replace(/"/g, '').trim()).filter(Boolean);
  const found = `This file has: ${columns.join(', ') || 'no header row'}.`;
  const fail = (msg: string): HistoryImportCheck =>
    ({ loads: [], skippedNoDate: 0, skippedNoId: 0, error: `${msg} ${found} Needed: ${REQUIRED_HISTORY_COLUMNS}`, warnings: [] });

  let botOwners = 0;
  const parsed = parseCSV(text).map(l => {
    if (!isNotAPerson(l.broker)) return l;
    botOwners++;
    return { ...l, broker: undefined };
  });
  if (parsed.length === 0) return fail('The file has no rows.');

  const withId = parsed.filter(l => !l.loadId.startsWith('AUTO-'));
  if (withId.length === 0) return fail('No Load / Shipment ID column found.');

  const dated = withId.filter(hasDate);
  if (dated.length === 0) {
    return fail(`None of the ${withId.length.toLocaleString('en-US')} loads has a pickup or delivery date, so they can't be placed in any period.`);
  }

  const hasMoney = dated.some(l => (l.revenue ?? 0) !== 0 || (l.carrierCost ?? 0) !== 0);
  if (!hasMoney) {
    return fail('Revenue and carrier cost are missing or $0 on every load — please re-export with the customer revenue and carrier cost totals.');
  }

  const header = new Set(columns.map(normalizeCsvHeader));
  const warnings: string[] = [];
  const skippedNoId = parsed.length - withId.length;
  const skippedNoDate = withId.length - dated.length;
  if (skippedNoId) warnings.push(`${skippedNoId.toLocaleString('en-US')} rows have no load ID and were skipped.`);
  if (skippedNoDate) warnings.push(`${skippedNoDate.toLocaleString('en-US')} loads have no pickup or delivery date and were skipped.`);
  if (botOwners) {
    warnings.push(`${botOwners.toLocaleString('en-US')} loads list TurvoBot as account owner, so they show as Unassigned in people filters and Productivity.`);
  }
  if (!['broker', 'operator', 'account_owner'].some(h => header.has(h))) {
    warnings.push('No broker column, so these loads show as Unassigned in people filters and Productivity.');
  }
  if (!['customer', 'customer_name', 'primary_customer'].some(h => header.has(h))) {
    warnings.push('No customer column, so these loads have no customer.');
  }
  return { loads: dated, skippedNoDate, skippedNoId, error: null, warnings };
}