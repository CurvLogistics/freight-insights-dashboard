import type { PageId } from '@/auth/permissions';

import type { DelayFault, DelayFaultSource } from '@/lib/delayReasons';

export type OnTimeStatus = 'On Time' | 'Late' | 'Excluded' | 'Unknown';

/** Why a delivery appointment moved (set by the Turvo sync; Turvo stores no reason, so it is inferred). */
/** 'unknown' = the date moved but nothing says who moved it: scored, never excused. */
export type RescheduleReason = 'customer' | 'shipper_delay' | 'carrier' | 'unknown';

export interface Load {
  loadId: string;
  customerName?: string;
  /** Every customer billed on the load, with what each is billed (sync sends it only for 2+ customers). */
  customers?: { name: string; revenue: number }[];
  /** Main carrier: the one with the largest payable on the load (sync picks it). */
  carrierName?: string;
  /** Every carrier paid on the load, with its payable (sync sends it only for 2+ carriers). */
  carriers?: { name: string; cost: number }[];
  originCity?: string;
  originState?: string;
  destinationCity?: string;
  destinationState?: string;
  /** Pickup / delivery zip, once the Turvo sync sends them (used for regions, lib/regions.ts). */
  originZip?: string;
  destinationZip?: string;
  /** Stops from the Turvo sync (stop_fields): counts decide point-to-point vs multi-stop (lib/stops.ts). */
  pickupCount?: number;
  deliveryCount?: number;
  /** Every stop in order (first pickup … last delivery). */
  stops?: { seq: number; type: string | null; city?: string | null; state?: string | null; zip?: string | null }[];
  broker?: string;
  /** True when `broker` was worked out from customer + lane (imported history with no sales rep). */
  brokerEstimated?: boolean;
  team?: string;
  equipmentType?: string;
  shipmentStatus?: string;
  pickupDate?: string;
  deliveryDate?: string;
  scheduledPickupDate?: string;
  scheduledDeliveryDate?: string;
  revenue?: number;
  carrierCost?: number;
  readyToBillDate?: string;
  invoiceSentDate?: string;
  serviceReason?: string;

  // --- Service fields from the Turvo sync (turvo-mcp-server/service_status.py) ---
  /** Check-in at the (first) pickup: Turvo stop attributes.arrival. */
  pickupArrival?: string;
  /** Check-out at the (first) pickup: Turvo stop attributes.departed. */
  pickupDeparture?: string;
  /** Check-in at the (last) delivery: Turvo stop attributes.arrival. */
  deliveryArrival?: string;
  /** Check-out at the (last) delivery: Turvo stop attributes.departed. */
  deliveryDeparture?: string;
  originalPickupAppointment?: string;
  originalDeliveryAppointment?: string;
  /** Delivery date the customer asked for: Turvo plannedRequestedDate (sync: customerRequestedDelivery). */
  customerRequestedDelivery?: string;
  /** Pickup vs. its current appointment (customer pickup changes never count as late). */
  onTimePickup?: OnTimeStatus;
  /** Fair delivery result: original date, unless the customer/shipper caused the move. */
  onTimeDelivery?: OnTimeStatus;
  /** What Turvo Analytics shows: delivery vs. the current appointment. */
  onTimeDeliveryTurvo?: OnTimeStatus;
  /** Strict: delivery vs. the original appointment. */
  onTimeDeliveryOriginal?: OnTimeStatus;
  pickupRescheduled?: boolean;
  deliveryRescheduled?: boolean;
  rescheduleReason?: RescheduleReason;
  deliveryScoredAgainst?: 'original' | 'current';
  appointmentShiftHours?: number;
  hoursAtShipper?: number;
  /** Delivery check-in to check-out, in hours (set by the sync once it sends delivery check-out). */
  hoursAtReceiver?: number;
  minutesLate?: number;
  toReview?: boolean;
  serviceSource?: 'turvo' | 'csv';
    /** Structured delay reason from Turvo (ticket 14). The sync copies the field/task/comment text here. */
  delayReason?: string;

  // --- Finance fields from the Turvo sync (turvo-mcp-server/loads_sync.py) ---
  turvoId?: number;
  arInvoiceNumber?: string; arInvoiceDate?: string; arDueDate?: string; arInvoiceAmount?: number;
  arOpenBalance?: number; arPaid?: boolean; arLastPaymentDate?: string;
  apInvoiceNumber?: string; apInvoiceDate?: string; apDueDate?: string; apInvoiceAmount?: number;
  apOpenBalance?: number; apPaid?: boolean; apLastPaymentDate?: string;
  /** Carrier invoice total in Turvo, only when it differs from what we owe (carrier payable). Open AP uses the payable. */
  apSettlementAmount?: number;
  /** Carrier deductions/claims taken off the invoice (sync sends it with apSettlementAmount). */
  apDeductions?: number;
  // --- Carrier service fields from the Turvo sync (turvo-mcp-server/report_fields.py) ---
  /** Carriers put on this load and later removed (tender fall-off; Turvo has no tender accept/reject events). */
  fallOffCarriers?: string[];
  carrierOrderCount?: number;
  /** Tracking compliant once dispatched: Turvo is tracking and the last update was not manual. Unset = not scored. */
  trackingCompliant?: boolean;
  trackingMethod?: string;
  trackingSource?: string;
  trackingActive?: boolean;
  driverAppStatus?: string;
}


export interface ComputedLoad extends Load {
  grossProfit?: number;
  marginPercent?: number;
  lane: string;
  stateLane: string;
  onTimePickup: OnTimeStatus;
  onTimeDelivery: OnTimeStatus;
  simpleStatus: 'Booked' | 'Locked';
  /** On time in Turvo, but really late (carrier delay hidden by a moved date). */
  hiddenLate: boolean;
  onTimeDeliveryRaw: OnTimeStatus;
  excludedFromOnTime: boolean;
    /** Raw actuals: arrival vs. the original appointment, nothing excused. */
  onTimeDeliveryActual: OnTimeStatus;
  /** Who caused the delay/reschedule (null = on time and not rescheduled). */
  delayFault: DelayFault | null;
  /** 'turvo' = from the structured Turvo field; 'inferred' = guessed by the sync. */
  delayFaultSource: DelayFaultSource | null;
  /** Plain-English reason for delayFault, e.g. "7.5h at shipper (normal 2h); delivered 3.0h after the original appointment". */
  delayFaultWhy?: string;
}

export interface DataQuality {
  totalLoads: number;
  missingRevenue: number;
  missingCarrierCost: number;
  missingPickup: number;
  missingDelivery: number;
  missingCustomer: number;
  missingCarrier: number;
}

/** One per sidebar page; the list lives in src/auth/permissions.ts so each page has a permission. */
export type ViewType = PageId;

