/**
 * Sends an email through whichever provider is configured (Vercel env vars):
 *
 *   EMAIL_PROVIDER=graph   Microsoft 365. Needs an Azure app registration with the Mail.Send
 *                          application permission: MS_TENANT_ID, MS_CLIENT_ID, MS_CLIENT_SECRET,
 *                          and EMAIL_FROM = the mailbox it sends as (e.g. reports@curvlogistics.com).
 *   EMAIL_PROVIDER=resend  Resend: RESEND_API_KEY, EMAIL_FROM (domain verified in Resend).
 *   (not set)              Nothing is sent; the caller gets { sent: false } and can show a preview.
 */
export interface EmailMessage { to: string[]; subject: string; html: string; text: string }
export type SendResult = { sent: true; provider: string } | { sent: false; reason: string };

function need(name: string): string {
  const v = process.env[name];
  if (!v) throw new Error(`${name} is not set on the server`);
  return v;
}

async function sendGraph(m: EmailMessage): Promise<void> {
  const tenant = need('MS_TENANT_ID');
  const tokenRes = await fetch(`https://login.microsoftonline.com/${encodeURIComponent(tenant)}/oauth2/v2.0/token`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      client_id: need('MS_CLIENT_ID'),
      client_secret: need('MS_CLIENT_SECRET'),
      scope: 'https://graph.microsoft.com/.default',
      grant_type: 'client_credentials',
    }),
  });
  if (!tokenRes.ok) throw new Error(`Microsoft login failed (${tokenRes.status}): ${await tokenRes.text()}`);
  const { access_token } = (await tokenRes.json()) as { access_token: string };

  const from = need('EMAIL_FROM');
  const r = await fetch(`https://graph.microsoft.com/v1.0/users/${encodeURIComponent(from)}/sendMail`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${access_token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      message: {
        subject: m.subject,
        body: { contentType: 'HTML', content: m.html },
        toRecipients: m.to.map(address => ({ emailAddress: { address } })),
      },
      saveToSentItems: true,
    }),
  });
  if (!r.ok) throw new Error(`Microsoft sendMail failed (${r.status}): ${await r.text()}`);
}

async function sendResend(m: EmailMessage): Promise<void> {
  const r = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { Authorization: `Bearer ${need('RESEND_API_KEY')}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ from: need('EMAIL_FROM'), to: m.to, subject: m.subject, html: m.html, text: m.text }),
  });
  if (!r.ok) throw new Error(`Resend failed (${r.status}): ${await r.text()}`);
}

export async function sendEmail(m: EmailMessage): Promise<SendResult> {
  const provider = (process.env.EMAIL_PROVIDER ?? '').trim().toLowerCase();
  if (!m.to.length) return { sent: false, reason: 'No recipients (set WEEKLY_REPORT_TO)' };
  if (provider === 'graph') { await sendGraph(m); return { sent: true, provider }; }
  if (provider === 'resend') { await sendResend(m); return { sent: true, provider }; }
  return { sent: false, reason: 'EMAIL_PROVIDER is not set (graph or resend)' };
}
