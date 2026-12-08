import type { VercelRequest, VercelResponse } from '@vercel/node';
import { requireUser, AuthError } from './_lib/auth.js';
import { filterLoadsForUser } from './_lib/permissions.js';
import { mergeBrokerAliases } from '../src/lib/brokerNames.js';

export default async function handler(req: VercelRequest, res: VercelResponse) {
  const base = process.env.TURVO_SYNC_URL;
  const token = process.env.LOADS_API_TOKEN;
  if (!base || !token) {
    return res.status(500).json({ error: 'Missing TURVO_SYNC_URL or LOADS_API_TOKEN on the server' });
  }
  try {
    const user = await requireUser(req);
    const root = base.replace(/\/$/, '');
    const auth = { Authorization: `Bearer ${token}` };
    res.setHeader('Cache-Control', 'no-store');

    // List of saved snapshots for the "As of" picker (no load data, so no permission filter needed).
    if (req.query.list === 'snapshots') {
      const s = await fetch(`${root}/loads/snapshots`, { headers: auth });
      res.setHeader('Content-Type', 'application/json');
      return res.status(s.status).send(await s.text());
    }

    // ?asOf=<ISO time> = the latest snapshot saved at or before that time; otherwise live data.
    const asOf = typeof req.query.asOf === 'string' && req.query.asOf ? req.query.asOf : null;
    const r = await fetch(`${root}/loads${asOf ? `?asOf=${encodeURIComponent(asOf)}` : ''}`, { headers: auth });
    if (!r.ok) {
      res.setHeader('Content-Type', 'application/json');
      return res.status(r.status).send(await r.text());
    }
    const data = await r.json();
    // Only loads this user may see leave the server; the dashboard computes every KPI from these.
    // Merge duplicate agent names first (Junior → Ernie Villagrana) so permissions see one person.
    const loads = filterLoadsForUser(mergeBrokerAliases(data.loads ?? []), user);
    // Admin / management get the sync server's response as is. A Broker gets only their loads and
    // the sync time: nothing else (company totals, counts or anything added later) is passed through.
    if (user.canSeeAll) return res.status(200).json({ ...data, loads });
    return res.status(200).json({ loads, lastSyncedAt: data.lastSyncedAt ?? null, snapshotAt: data.snapshotAt ?? null });
  } catch (err) {
    if (err instanceof AuthError) return res.status(err.status).json({ error: err.message });
    return res.status(502).json({ error: `Could not reach Railway: ${err instanceof Error ? err.message : String(err)}` });
  }
}
