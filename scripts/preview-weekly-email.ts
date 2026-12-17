/**
 * Builds Daniel's Monday email from live Turvo data and saves it as an HTML file (nothing is sent).
 *
 *   npm run email:preview                 last full Mon–Sun week
 *   npm run email:preview -- 2026-12-07   the week before that Monday
 *
 * Reads TURVO_SYNC_URL and LOADS_API_TOKEN from .env.local (or .env).
 */
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { mergeBrokerAliases } from '../src/lib/brokerNames.js';
import { buildWeeklyReport } from '../src/lib/weeklyReport.js';
import { renderWeeklyEmail } from '../src/lib/weeklyReportEmail.js';
import { businessToday } from '../src/lib/filters.js';

for (const file of ['.env.local', '.env']) {
  if (!existsSync(file)) continue;
  for (const line of readFileSync(file, 'utf8').split('\n')) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/);
    if (m && !process.env[m[1]]) process.env[m[1]] = m[2].replace(/^["']|["']$/g, '');
  }
}

const base = process.env.TURVO_SYNC_URL, token = process.env.LOADS_API_TOKEN;
if (!base || !token) throw new Error('Set TURVO_SYNC_URL and LOADS_API_TOKEN in .env.local');

const today = process.argv[2] || businessToday();
const r = await fetch(`${base.replace(/\/$/, '')}/loads`, { headers: { Authorization: `Bearer ${token}` } });
if (!r.ok) throw new Error(`/loads returned ${r.status}`);
const data = (await r.json()) as { loads?: Parameters<typeof mergeBrokerAliases>[0] };

const report = buildWeeklyReport(mergeBrokerAliases(data.loads ?? []) as Parameters<typeof buildWeeklyReport>[0], today);
const email = renderWeeklyEmail(report, 'http://localhost:8080', today);
const out = resolve('weekly-email-preview.html');
writeFileSync(out, email.html);
console.log(`${email.subject}\n${report.kpis.cur.loads} shipments, ${report.attention.length} attention notes, ${report.positives.length} positives\nSaved: ${out}`);
