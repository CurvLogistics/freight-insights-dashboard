import type { VercelRequest, VercelResponse } from '@vercel/node';
import { sendEmail } from '../_lib/email.js';
import { mergeBrokerAliases } from '../../src/lib/brokerNames.js';
import { buildWeeklyReport } from '../../src/lib/weeklyReport.js';
import { renderWeeklyEmail, toSimpleHtml } from '../../src/lib/weeklyReportEmail.js';
import { timingSafeEqual } from 'node:crypto';
import { businessToday } from '../../src/lib/filters.js';

const DASHBOARD_URL = 'https://freight-insights-dashboard.vercel.app';

/**
 * Daniel's weekly scorecard. Vercel Cron calls this every Monday (vercel.json), after the Monday
 * Turvo sync, with Authorization: Bearer $CRON_SECRET. It reports on last Monday–Sunday.
 *
 * Env: WEEKLY_REPORT_TO (comma-separated recipients) + the provider settings in _lib/email.ts.
 * ?preview=1 returns the email as HTML instead of sending it (same secret required).
 *
 * Read-only access for the scheduled Claude task that sends it from Outlook: header
 * X-Report-Key: $REPORT_KEY. That key can only read the email (never send, never sync).
 * ?format=simple returns JSON { subject, week, html } with plain HTML (no styling).
 */

const same = (a: string, b: string) => a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));
export default async function handler(req: VercelRequest, res: VercelResponse) {
  const secret = process.env.CRON_SECRET;
  const reportKey = process.env.REPORT_KEY;
  const isCron = !!secret && same(String(req.headers.authorization ?? ''), `Bearer ${secret}`);
  const isReader = !!reportKey && same(String(req.headers['x-report-key'] ?? ''), reportKey);
  if (!isCron && !isReader) return res.status(401).json({ error: 'Unauthorized' });
  res.setHeader('Cache-Control', 'no-store');
  const base = process.env.TURVO_SYNC_URL;
  const token = process.env.LOADS_API_TOKEN;
  if (!base || !token) return res.status(500).json({ error: 'Missing TURVO_SYNC_URL or LOADS_API_TOKEN' });

  try {
    const r = await fetch(`${base.replace(/\/$/, '')}/loads`, { headers: { Authorization: `Bearer ${token}` } });
    if (!r.ok) return res.status(502).json({ error: `Railway /loads returned ${r.status}` });
    const data = (await r.json()) as { loads?: unknown[] };
    const loads = mergeBrokerAliases((data.loads ?? []) as Parameters<typeof mergeBrokerAliases>[0]);

    const today = businessToday();
    const report = buildWeeklyReport(loads as Parameters<typeof buildWeeklyReport>[0], today);
    const email = renderWeeklyEmail(report, process.env.DASHBOARD_URL || DASHBOARD_URL, today);

    if (req.query.format === 'simple') {
      return res.status(200).json({ subject: email.subject, week: report.week, loads: report.kpis.cur.loads, html: toSimpleHtml(email.html) });
    }
    if (req.query.preview || !isCron) {
      res.setHeader('Content-Type', 'text/html; charset=utf-8');
      return res.status(200).send(email.html);
    }

    const to = (process.env.WEEKLY_REPORT_TO ?? '').split(',').map(s => s.trim()).filter(Boolean);
    const result = await sendEmail({ to, ...email });
    return res.status(200).json({ week: report.week, loads: report.kpis.cur.loads, ...result });
  } catch (err) {
    return res.status(500).json({ error: err instanceof Error ? err.message : String(err) });
  }
}
