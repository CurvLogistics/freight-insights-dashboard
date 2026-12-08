import type { VercelRequest, VercelResponse } from '@vercel/node';
import { requireUser, requirePermission, AuthError } from './_lib/auth.js';
import { isOwnLoad } from './_lib/permissions.js';
import { mergeBrokerAliases } from '../src/lib/brokerNames.js';
import { buildLaneMarket, type MarketLoadInput } from '../src/lib/laneMarket.js';
import { toBusinessDate } from '../src/lib/dates.js';

const ALLOWED_DAYS = [30, 90, 180, 365];

/**
 * Company lane rates for Lane Intelligence: carrier cost per lane across every load, anonymized
 * (see src/lib/laneMarket.ts). Reads all company loads on the server but returns only lane, equipment,
 * load count and rounded cost figures: no revenue, profit, margin, names or load IDs.
 * ?days=30|90|180|365 (default 90), ending today.
 */
export default async function handler(req: VercelRequest, res: VercelResponse) {
  const base = process.env.TURVO_SYNC_URL;
  const token = process.env.LOADS_API_TOKEN;
  if (!base || !token) {
    return res.status(500).json({ error: 'Missing TURVO_SYNC_URL or LOADS_API_TOKEN on the server' });
  }
  try {
    if (req.method !== 'GET') return res.status(405).json({ error: 'Use GET' });
    const user = await requireUser(req);
    requirePermission(user, 'lanes.market');
    requirePermission(user, 'page.lanes');
    res.setHeader('Cache-Control', 'no-store');

    const asked = Number(req.query.days);
    const days = ALLOWED_DAYS.includes(asked) ? asked : 90;
    const end = toBusinessDate(new Date().toISOString());
    const startDate = new Date(`${end}T12:00:00Z`);
    startDate.setUTCDate(startDate.getUTCDate() - (days - 1));
    const start = startDate.toISOString().slice(0, 10);

    const r = await fetch(`${base.replace(/\/$/, '')}/loads`, { headers: { Authorization: `Bearer ${token}` } });
    if (!r.ok) return res.status(r.status).json({ error: `Sync server error ${r.status}` });
    const data = await r.json();
    const loads = mergeBrokerAliases((data.loads ?? []) as (MarketLoadInput & { broker?: string })[]);
    // Admin / management have no "own" loads to protect against; for a Broker their loads don't count toward the minimum.
    const result = buildLaneMarket(loads, start, end, l => !user.canSeeAll && isOwnLoad(l as { broker?: string }, user));
    return res.status(200).json({ ...result, days });
  } catch (err) {
    if (err instanceof AuthError) return res.status(err.status).json({ error: err.message });
    return res.status(502).json({ error: `Could not reach Railway: ${err instanceof Error ? err.message : String(err)}` });
  }
}
