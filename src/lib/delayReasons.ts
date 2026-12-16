import type { Load, OnTimeStatus } from '@/types/loads';
import { hoursAtShipperOf, LONG_WAIT_HOURS } from '@/lib/dwell';

/** Who caused a delivery delay / reschedule. 'unknown' = moved with no reason we can trust. */
export type DelayFault = 'customer' | 'shipper' | 'carrier' | 'unknown';
export type DelayFaultSource = 'turvo' | 'inferred';

export const DELAY_FAULT_LABEL: Record<DelayFault, string> = {
  customer: 'Customer / receiver',
  shipper: 'Shipper (product not ready)',
  carrier: 'Carrier',
  unknown: 'Unconfirmed — needs review',
};

/**
 * Turns the structured delay reason from Turvo (ticket 14) into a fault.
 * Accepts a code ("CUSTOMER", "SHIPPER", "CARRIER") or free text in the agreed
 * comment format, e.g. "RDD / delivery appointment / product availability".
 * Returns null when the text doesn't say whose fault it was.
 */
export function parseDelayReason(text?: string | null): DelayFault | null {
  const t = (text || '').toLowerCase();
  if (!t.trim()) return null;
  if (/\b(carrier|breakdown|broke down|driver|truck|equipment failure|hos|hours of service|missed (pickup|delivery)|late truck|accident)\b/.test(t)) return 'carrier';
  if (/\b(shipper|product (availability|not ready)|not ready|loading delay|load(ing)? late|short ?ship|product availability)\b/.test(t)) return 'shipper';
  if (/\b(customer|receiver|consignee|rdd|requested delivery|delivery appointment|appointment (change|moved|reschedul)|reschedul|closed|refused)\b/.test(t)) return 'customer';
  return null;
}

const hoursBetween = (from?: string, to?: string): number | null => {
  if (!from || !to) return null;
  const h = (Date.parse(to) - Date.parse(from)) / 3_600_000;
  return Number.isFinite(h) ? h : null;
};

const fmtH = (h: number) => (h >= 24 ? `${(h / 24).toFixed(1)}d` : `${h.toFixed(1)}h`);

type FaultFields = Pick<Load, 'delayReason' | 'deliveryRescheduled' | 'rescheduleReason' | 'onTimeDeliveryTurvo'
  | 'onTimePickup' | 'pickupRescheduled' | 'originalPickupAppointment' | 'scheduledPickupDate'
  | 'originalDeliveryAppointment' | 'deliveryArrival' | 'hoursAtShipper' | 'pickupArrival' | 'pickupDeparture'>;

/**
 * A delivery late vs. the original appointment, explained by the customer or the shipper even
 * though the delivery date never moved (Adrian: slow loading makes carriers look late).
 * Only when the carrier was on time at pickup, and only when the lost time covers the lateness:
 * - customer: the pickup appointment was pushed later (by at least as much as the delivery was late)
 * - shipper:  the truck sat at the shipper longer than a normal load (LONG_WAIT_HOURS), and the
 *             extra hours cover the lateness
 * When both add up only together, the bigger one gets the fault.
 */
function explainedLate(load: FaultFields): { fault: 'customer' | 'shipper'; why: string } | null {
  if (load.onTimePickup !== 'On Time') return null;
  const lateH = hoursBetween(load.originalDeliveryAppointment, load.deliveryArrival);
  if (lateH == null || lateH <= 0) return null;
  const pickupShift = load.pickupRescheduled
    ? Math.max(0, hoursBetween(load.originalPickupAppointment, load.scheduledPickupDate) ?? 0) : 0;
  const atShipper = hoursAtShipperOf(load);
  const extraLoading = Math.max(0, (atShipper ?? 0) - LONG_WAIT_HOURS);
  if (pickupShift + extraLoading < lateH) return null;
  return pickupShift >= extraLoading
    ? { fault: 'customer', why: `Pickup moved ${fmtH(pickupShift)} later; delivered ${fmtH(lateH)} after the original appointment` }
    : { fault: 'shipper', why: `${fmtH(atShipper!)} at shipper (normal ${LONG_WAIT_HOURS}h); delivered ${fmtH(lateH)} after the original appointment` };
}

/**
 * Delay fault for one load. Priority:
 * 1. late even against the revised appointment → carrier (no reschedule excuses that)
 * 2. the structured reason entered in Turvo (ticket 14)
 * 3. the sync found the customer's requested date or a shipper hold behind a delivery move
 * 4. late vs. the original appointment, explained by a moved pickup or slow loading (explainedLate)
 * 5. the sync's other move reasons ('carrier', 'unknown')
 * 6. a late delivery with nothing explaining it is the carrier's
 */
export function getDelayFault(
  load: FaultFields,
  rawDelivery: OnTimeStatus,
): { fault: DelayFault | null; source: DelayFaultSource | null; why?: string } {
  // A missed revised date is the carrier's, whatever moved the date (same rule as isExcludedReschedule)
  if (load.deliveryRescheduled && load.onTimeDeliveryTurvo === 'Late') {
    return { fault: 'carrier', source: 'inferred', why: 'Late even against the moved delivery appointment' };
  }
  const explicit = parseDelayReason(load.delayReason);
  if (explicit) return { fault: explicit, source: 'turvo', why: `Entered in Turvo: ${load.delayReason}` };
  if (load.deliveryRescheduled && (load.rescheduleReason === 'customer' || load.rescheduleReason === 'shipper_delay')) {
    return load.rescheduleReason === 'customer'
      ? { fault: 'customer', source: 'inferred', why: "Delivery moved to the customer's requested date" }
      : { fault: 'shipper', source: 'inferred', why: 'Held at the shipper, delivery pushed later' };
  }
  if (rawDelivery === 'Late') {
    const explained = explainedLate(load);
    if (explained) return { ...explained, source: 'inferred' };
  }
  if (load.deliveryRescheduled && load.rescheduleReason) {
    const fault: DelayFault = load.rescheduleReason === 'shipper_delay' ? 'shipper' : load.rescheduleReason;
    return { fault, source: 'inferred', why: fault === 'unknown' ? 'Load moved, nobody recorded why' : 'Only the delivery date moved' };
  }
  if (rawDelivery === 'Late') {
    return { fault: 'carrier', source: 'inferred', why: load.onTimePickup === 'Late' ? 'Late at pickup and at delivery' : 'Late with no customer or shipper delay to explain it' };
  }
  return { fault: null, source: null };
}

/** Who asked for the date change. Only Turvo evidence counts as confirmed. */
export function requestedBy(l: Pick<Load, 'deliveryRescheduled' | 'rescheduleReason' | 'delayReason'>): string {
  if (!l.deliveryRescheduled) return '—';
  if (l.rescheduleReason === 'customer') return 'Customer (matches requested date)';
  const explicit = parseDelayReason(l.delayReason);
  if (explicit) return `${DELAY_FAULT_LABEL[explicit]} (entered in Turvo)`;
  return 'Not recorded in Turvo';
}

export interface OtdSummary {
  /** Raw actuals: arrival vs. the ORIGINAL appointment, nothing excused. */
  rawScored: number; rawOnTime: number; rawPct: number | null;
  /** "True" on-time: shipper/customer-caused delays removed. */
  trueScored: number; trueOnTime: number; truePct: number | null;
  excludedCustomer: number; excludedShipper: number;
  /** Late deliveries scored against the carrier. */
  carrierLate: number;
}

type OtdLoad = {
  onTimeDelivery: OnTimeStatus;
  onTimeDeliveryActual: OnTimeStatus;
  excludedFromOnTime: boolean;
  delayFault: DelayFault | null;
};

export function summarizeOtd(loads: OtdLoad[]): OtdSummary {
  const s: OtdSummary = {
    rawScored: 0, rawOnTime: 0, rawPct: null, trueScored: 0, trueOnTime: 0, truePct: null,
    excludedCustomer: 0, excludedShipper: 0, carrierLate: 0,
  };
  loads.forEach(l => {
    if (l.onTimeDeliveryActual === 'On Time' || l.onTimeDeliveryActual === 'Late') {
      s.rawScored++;
      if (l.onTimeDeliveryActual === 'On Time') s.rawOnTime++;
    }
    if (l.onTimeDelivery === 'On Time' || l.onTimeDelivery === 'Late') {
      s.trueScored++;
      if (l.onTimeDelivery === 'On Time') s.trueOnTime++;
      else s.carrierLate++;
    }
    if (l.excludedFromOnTime) {
      if (l.delayFault === 'shipper') s.excludedShipper++;
      else if (l.delayFault === 'customer') s.excludedCustomer++;
    }
  });
  s.rawPct = s.rawScored ? (s.rawOnTime / s.rawScored) * 100 : null;
  s.truePct = s.trueScored ? (s.trueOnTime / s.trueScored) * 100 : null;
  return s;
}

/**
 * Which delivery result a page scores on-time with (Katzman report, item 4).
 * - 'fair': the default — customer/shipper-caused reschedules are excluded.
 * - 'original': arrival vs. the ORIGINAL appointment, nothing excused (raw actuals).
 */
export type OtdBasis = 'fair' | 'original';
export const OTD_BASIS_LABEL: Record<OtdBasis, string> = {
  fair: 'Fair (customer/shipper moves excused)',
  original: 'Original appointment (nothing excused)',
};
export function deliveryStatus(
  l: { onTimeDelivery: OnTimeStatus; onTimeDeliveryActual: OnTimeStatus },
  basis: OtdBasis,
): OnTimeStatus {
  return basis === 'original' ? l.onTimeDeliveryActual : l.onTimeDelivery;
}