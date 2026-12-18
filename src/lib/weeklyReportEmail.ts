/**
 * Turns a WeeklyReport into the Monday email: HTML (tables + inline styles only, so Outlook and
 * Gmail render it) and a plain-text version. Relative .js imports only: the API imports this file.
 */
import type { WeeklyReport, Note } from './weeklyReport.js';

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const usd = (n: number) => `$${Math.round(n).toLocaleString('en-US')}`;
const pctChange = (cur: number, prev: number) => (prev ? ((cur - prev) / prev) * 100 : null);
const signed = (n: number, digits = 1) => `${n >= 0 ? '+' : ''}${n.toFixed(digits)}`;

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const ymd = (d: string) => d.split('-').map(Number);
/** "November 30–December 6, 2026" */
function weekLabel(start: string, end: string) {
  const [y1, m1, d1] = ymd(start), [y2, m2, d2] = ymd(end);
  if (y1 !== y2) return `${MONTHS[m1 - 1]} ${d1}, ${y1}–${MONTHS[m2 - 1]} ${d2}, ${y2}`;
  return m1 === m2 ? `${MONTHS[m1 - 1]} ${d1}–${d2}, ${y2}` : `${MONTHS[m1 - 1]} ${d1}–${MONTHS[m2 - 1]} ${d2}, ${y2}`;
}
const shortDate = (d: string) => { const [, m, day] = ymd(d); return `${SHORT[m - 1]} ${day}`; };

// --- tiny HTML helpers -------------------------------------------------------------------------
const C = { ink: '#111827', muted: '#6b7280', line: '#e5e7eb', head: '#f3f4f6', up: '#047857', down: '#b91c1c', brand: '#1d4ed8', bar: '#93c5fd' };
const td = (v: string, align: 'left' | 'right' = 'left', extra = '') =>
  `<td style="padding:6px 8px;border-bottom:1px solid ${C.line};text-align:${align};${extra}">${v}</td>`;
const th = (v: string, align: 'left' | 'right' = 'left') =>
  `<th style="padding:6px 8px;background:${C.head};text-align:${align};font-weight:600;font-size:12px;color:${C.muted}">${v}</th>`;
const table = (heads: [string, 'left' | 'right'][], rows: string[][]) =>
  `<table role="presentation" cellpadding="0" cellspacing="0" style="width:100%;border-collapse:collapse;font-size:13px;margin:8px 0 4px">` +
  `<tr>${heads.map(([h, a]) => th(h, a)).join('')}</tr>` +
  rows.map(r => `<tr>${r.map((c, i) => td(c, heads[i][1])).join('')}</tr>`).join('') +
  `</table>`;
const h2 = (n: number, t: string) => `<h2 style="font-size:16px;margin:28px 0 4px;color:${C.ink}">${n}. ${esc(t)}</h2>`;
const p = (t: string, muted = false) => `<p style="margin:6px 0;font-size:13px;line-height:1.5;color:${muted ? C.muted : C.ink}">${t}</p>`;

/** Coloured % change. goodWhenUp=false for costs. */
function delta(n: number | null, goodWhenUp = true, unit = '%') {
  if (n == null || !isFinite(n)) return `<span style="color:${C.muted}">—</span>`;
  const good = goodWhenUp ? n > 0 : n < 0;
  const color = Math.abs(n) < 0.05 ? C.muted : good ? C.up : C.down;
  return `<span style="color:${color};font-weight:600">${signed(n, unit === ' pts' ? 2 : 1)}${unit}</span>`;
}

function notesList(notes: Note[], empty: string) {
  if (!notes.length) return p(empty, true);
  return `<ul style="margin:6px 0;padding-left:20px;font-size:13px;line-height:1.5">` +
    notes.map(n => `<li style="margin:3px 0"><b>${esc(n.title)}.</b> ${esc(n.detail)}</li>`).join('') + `</ul>`;
}

/** One-line horizontal bar for the trend table (email-safe: a coloured cell, no images). */
function bar(value: number, max: number) {
  const w = max ? Math.max(2, Math.round((value / max) * 160)) : 2;
  return `<span style="display:inline-block;height:10px;width:${w}px;background:${C.bar};border-radius:2px;vertical-align:middle"></span>`;
}

export interface WeeklyEmail { subject: string; html: string; text: string }

/**
 * The same email with only plain tags (no colours, inline styles or spans), for senders that strip
 * styling, e.g. the Outlook connector the scheduled Claude task uses. Tables get borders instead.
 */
export function toSimpleHtml(html: string): string {
  const start = html.indexOf('<!--content-->'), end = html.indexOf('<!--/content-->');
  let s = start >= 0 && end > start ? html.slice(start + '<!--content-->'.length, end) : html;
  s = s
    .replace(/<span[^>]*><\/span>/g, '')                       // trend bars
    .replace(/<\/?span[^>]*>/g, '')
    .replace(/\s(style|role|cellpadding|cellspacing|align)="[^"]*"/g, '')
    .replace(/<(th|td)>\s*<\/\1>/g, '')                          // the empty bar column
    .replace(/>\s+</g, '><')
    .replace(/<table>/g, '<table border="1" cellpadding="4">');
  return s;
}

/** `dashboardUrl` = site root, e.g. https://freight-insights-dashboard.vercel.app */
export function renderWeeklyEmail(r: WeeklyReport, dashboardUrl: string, preparedOn: string): WeeklyEmail {
  const link = `${dashboardUrl.replace(/\/$/, '')}/?view=insights`;
  const { cur, prev } = r.kpis;
  const range = weekLabel(r.week.start, r.week.end);
  const [py, pm, pd] = ymd(preparedOn);
  const subject = `Curv weekly scorecard: ${range}`;

  // --- Headline ---
  const tiles: [string, string, string][] = [
    ['Revenue', usd(cur.revenue), delta(pctChange(cur.revenue, prev.revenue))],
    ['Gross profit', usd(cur.profit), delta(pctChange(cur.profit, prev.profit))],
    ['GP margin', `${cur.margin.toFixed(2)}%`, delta(prev.finLoads ? cur.margin - prev.margin : null, true, ' pts')],
    ['Avg truck buy', usd(cur.avgCost), delta(prev.finLoads ? pctChange(cur.avgCost, prev.avgCost) : null, false)],
  ];
  const tileHtml = `<table role="presentation" cellpadding="0" cellspacing="0" style="width:100%;border-collapse:separate;border-spacing:6px 0;margin:10px 0"><tr>` +
    tiles.map(([label, val, d]) =>
      `<td style="width:25%;border:1px solid ${C.line};border-radius:6px;padding:10px;vertical-align:top">` +
      `<div style="font-size:11px;color:${C.muted};text-transform:uppercase;letter-spacing:.03em">${label}</div>` +
      `<div style="font-size:20px;font-weight:700;margin:4px 0">${val}</div><div style="font-size:12px">${d} WoW</div></td>`).join('') +
    `</tr></table>`;

  // --- 1. KPI table ---
  const kpiRows: [string, string, string, string][] = [
    ['Shipments', String(cur.loads), String(prev.loads), delta(pctChange(cur.loads, prev.loads))],
    ['Customer billing', usd(cur.revenue), usd(prev.revenue), delta(pctChange(cur.revenue, prev.revenue))],
    ['Carrier cost', usd(cur.cost), usd(prev.cost), delta(pctChange(cur.cost, prev.cost), false)],
    ['Gross profit', usd(cur.profit), usd(prev.profit), delta(pctChange(cur.profit, prev.profit))],
    ['GP margin', `${cur.margin.toFixed(2)}%`, `${prev.margin.toFixed(2)}%`, delta(prev.finLoads ? cur.margin - prev.margin : null, true, ' pts')],
    ['GP per shipment', usd(cur.gpPerLoad), usd(prev.gpPerLoad), delta(pctChange(cur.gpPerLoad, prev.gpPerLoad))],
    ['Average truck buy', usd(cur.avgCost), usd(prev.avgCost), delta(pctChange(cur.avgCost, prev.avgCost), false)],
    ['Loads missing a rate', String(cur.missingRate), String(prev.missingRate), '—'],
  ];
  const teamRows = r.teams.length > 1 ? table(
    [['Team', 'left'], ['Loads', 'right'], ['Prior', 'right'], ['Revenue', 'right'], ['GP', 'right'], ['Margin', 'right']],
    r.teams.map(t => [esc(t.name), String(t.loads), String(t.prevLoads), usd(t.revenue), usd(t.profit), `${t.margin.toFixed(1)}%`]),
  ) : '';

  // --- Trend ---
  const maxLoads = Math.max(...r.trend.map(t => t.loads), 1);
  const trendTable = table(
    [['Week of', 'left'], ['Shipments', 'left'], ['', 'right'], ['Avg truck buy', 'right'], ['GP margin', 'right']],
    r.trend.map(t => [shortDate(t.start), bar(t.loads, maxLoads), String(t.loads), t.avgBuy ? usd(t.avgBuy) : '—', t.loads ? `${t.margin.toFixed(1)}%` : '—']),
  );

  // --- 2. Customers ---
  const custTable = r.customers.length ? table(
    [['Customer', 'left'], ['Loads', 'right'], ['Prior', 'right'], ['Revenue', 'right'], ['GP', 'right'], ['Margin', 'right'], ['Avg buy', 'right'], ['vs prior', 'right']],
    r.customers.map(c => [esc(c.name), String(c.loads), String(c.prevLoads), usd(c.revenue), c.finLoads ? usd(c.profit) : '—',
      c.finLoads ? `${c.margin.toFixed(1)}%` : '—', c.avgBuy ? usd(c.avgBuy) : '—', c.prevAvgBuy && c.avgBuy ? delta(pctChange(c.avgBuy, c.prevAvgBuy), false) : '—']),
  ) : p('No shipments this week.', true);

  // --- 3. Lanes ---
  const laneTable = r.lanes.length ? table(
    [['Lane', 'left'], ['Loads', 'right'], ['Avg buy', 'right'], ['Prior avg', 'right'], ['Change', 'right'], ['Low–high', 'right']],
    r.lanes.map(l => [esc(l.lane), String(l.loads), usd(l.avgBuy), l.prevLoads ? `${usd(l.prevAvgBuy)} <span style="color:${C.muted}">(${l.prevLoads})</span>` : '—',
      l.prevLoads ? delta(pctChange(l.avgBuy, l.prevAvgBuy), false) : '—', `${usd(l.low)}–${usd(l.high)}`]),
  ) : p('No lane had 3 or more priced loads this week.', true);

  // --- 4. Mix ---
  const mixTable = (rows: typeof r.origins, label: string) => table(
    [[label, 'left'], ['Loads', 'right'], ['Prior', 'right'], ['Change', 'right']],
    rows.slice(0, 6).map(m => [esc(m.name), String(m.loads), String(m.prevLoads), m.prevLoads ? delta(pctChange(m.loads, m.prevLoads)) : 'New']),
  );

  // --- 5. Carriers ---
  const carrierTable = r.carriers.length ? table(
    [['Carrier', 'left'], ['Loads', 'right'], ['Spend', 'right'], ['Avg buy', 'right'], ['On-time delivery', 'right']],
    r.carriers.map(c => [esc(c.name), String(c.loads), usd(c.spend), c.avgBuy ? usd(c.avgBuy) : '—',
      c.onTimePct != null ? `${c.onTimePct.toFixed(0)}% <span style="color:${C.muted}">(${c.scored - c.late}/${c.scored})</span>` : '—']),
  ) : '';

  // --- 6. Service ---
  const s = r.service;
  const serviceTable = table(
    [['Service', 'left'], ['This week', 'right']],
    [
      ['On-time pickup', s.pickupPct != null ? `${s.pickupPct.toFixed(1)}% <span style="color:${C.muted}">(${s.pickupScored} scored)</span>` : '—'],
      ['On-time delivery (fair)', s.deliveryPct != null ? `${s.deliveryPct.toFixed(1)}% <span style="color:${C.muted}">(${s.deliveryScored} scored)</span>` : '—'],
      ['Prior week on-time delivery', s.prevDeliveryPct != null ? `${s.prevDeliveryPct.toFixed(1)}%` : '—'],
      ['Late — carrier', String(s.carrierLate)],
      ['Late — customer changed the date (excused)', String(s.customerLate)],
      ['Late — shipper loaded late (excused)', String(s.shipperLate)],
      ['No arrival time yet (not scored)', String(Math.max(0, s.notScored))],
    ],
  );
  const lateTable = s.lateLoads.length ? table(
    [['Load', 'left'], ['Customer / carrier', 'left'], ['Lane', 'left'], ['Hours late', 'right']],
    s.lateLoads.map(l => [esc(l.loadId), `${esc(l.customer)} / ${esc(l.carrier)}`, esc(l.lane), l.hoursLate != null ? l.hoursLate.toFixed(1) : '—']),
  ) : '';

  const dq = r.dataQuality;
  const button = `<a href="${esc(link)}" style="display:inline-block;background:${C.brand};color:#fff;text-decoration:none;font-weight:600;font-size:14px;padding:10px 18px;border-radius:6px">Open the Insights page</a>`;

  const html = `<!DOCTYPE html><html><head><meta charset="utf-8"><title>${esc(subject)}</title></head>
<body style="margin:0;background:#f9fafb;font-family:Segoe UI,Arial,Helvetica,sans-serif;color:${C.ink}">
<table role="presentation" cellpadding="0" cellspacing="0" style="width:100%;background:#f9fafb"><tr><td align="center" style="padding:20px 10px">
<table role="presentation" cellpadding="0" cellspacing="0" style="width:100%;max-width:760px;background:#fff;border:1px solid ${C.line};border-radius:8px"><tr><td style="padding:24px">
<!--content--><div style="font-size:12px;color:${C.muted};letter-spacing:.05em;text-transform:uppercase">Curv Logistics — Weekly Executive Scorecard</div>
<h1 style="font-size:22px;margin:4px 0 2px">${esc(range)}</h1>
<div style="font-size:12px;color:${C.muted}">Prepared ${DAYS[new Date(Date.UTC(py, pm - 1, pd)).getUTCDay()]}, ${MONTHS[pm - 1]} ${pd} from Turvo · compared with ${esc(weekLabel(r.prior.start, r.prior.end))}</div>
${tileHtml}
<div style="margin:14px 0">${button}</div>

<h2 style="font-size:16px;margin:22px 0 4px">Needs attention</h2>
${notesList(r.attention, 'Nothing crossed a warning threshold this week.')}
<h2 style="font-size:16px;margin:18px 0 4px">Positive momentum</h2>
${notesList(r.positives, 'No notable improvements this week.')}

${h2(1, 'Executive performance')}
${table([['KPI', 'left'], [shortDate(r.week.start) + '–' + shortDate(r.week.end), 'right'], ['Prior week', 'right'], ['Change', 'right']], kpiRows)}
${p('Profit, margin and averages use only loads with both a customer rate and a carrier cost, as on the dashboard. Rates can still change until the loads are billed.', true)}
${teamRows}
<h3 style="font-size:14px;margin:18px 0 2px">Five-week trend</h3>
${trendTable}
${p(`Volume vs the four weeks before: ${delta(r.volumeVs4wk)} · Average buy vs the four weeks before: ${delta(r.buyVs4wk, false)}`)}

${h2(2, 'Customer performance')}
${custTable}

${h2(3, 'Comparable lane pricing')}
${laneTable}
${p('State to state, loads with a final carrier cost, lanes with 3+ loads this week. Stop counts, equipment and urgency still vary.', true)}

${h2(4, 'Freight mix')}
<table role="presentation" cellpadding="0" cellspacing="0" style="width:100%"><tr>
<td style="width:50%;vertical-align:top;padding-right:6px">${mixTable(r.origins, 'Origin')}</td>
<td style="width:50%;vertical-align:top;padding-left:6px">${mixTable(r.destinations, 'Destination')}</td></tr></table>

${h2(5, 'Carrier performance')}
${carrierTable}
${p(`${r.carrierCount} carriers used. Top-5 carrier share of spend: ${r.top5Share.cur.toFixed(1)}% (prior week ${r.top5Share.prev.toFixed(1)}%). Small samples: not permanent carrier grades.`, true)}

${h2(6, 'Service')}
${serviceTable}
${lateTable ? `<h3 style="font-size:14px;margin:14px 0 2px">Late deliveries (most hours late first)</h3>${lateTable}` : ''}

${h2(7, 'Data quality')}
${p(`${dq.ratePending} ${dq.ratePending === 1 ? 'load' : 'loads'} waiting for a customer rate · ${dq.uncovered} loads without a carrier cost · ${dq.noCarrier} loads without a carrier · ${dq.badDates.length} loads with a delivery date to check${dq.badDates.length ? ` (${esc(dq.badDates.join(', '))})` : ''}.`)}
${p('Not in this email (not in Turvo): claims and deductions, CRM / sales activity, passing summaries and temperature readings.', true)}

<div style="margin:22px 0 4px">${button}</div>
<div style="font-size:11px;color:${C.muted};margin-top:10px">Sent automatically every Monday by the Curv reporting dashboard.</div><!--/content-->
</td></tr></table></td></tr></table></body></html>`;

  const text = [
    `CURV LOGISTICS — WEEKLY EXECUTIVE SCORECARD`,
    range,
    ``,
    `Shipments ${cur.loads} (prior ${prev.loads}) · Revenue ${usd(cur.revenue)} · GP ${usd(cur.profit)} · Margin ${cur.margin.toFixed(2)}% · Avg buy ${usd(cur.avgCost)}`,
    ``,
    `NEEDS ATTENTION`,
    ...(r.attention.length ? r.attention.map(n => `- ${n.title}. ${n.detail}`) : ['- Nothing crossed a warning threshold.']),
    ``,
    `POSITIVE MOMENTUM`,
    ...(r.positives.length ? r.positives.map(n => `- ${n.title}. ${n.detail}`) : ['- No notable improvements.']),
    ``,
    `Open the dashboard: ${link}`,
  ].join('\n');

  return { subject, html, text };
}
