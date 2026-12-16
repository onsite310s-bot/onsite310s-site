// Stripe calls this when a card checkout is paid (webhook already set up in Stripe:
// checkout.session.completed and checkout.session.async_payment_succeeded).
// Sends Nigel a "Paid" Telegram message, matched to the booking number from the form.
// STRIPE_WEBHOOK_SECRET (whsec_..., Stripe > Developers > Webhooks) in Netlify lets it confirm the
// message really came from Stripe. If that check fails, the alert still comes, with a warning.
import { createHmac, timingSafeEqual } from 'node:crypto';

const esc = s => String(s ?? '').slice(0, 300).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

function verified(body, header, secret) {
  const parts = Object.fromEntries(String(header || '').split(',').map(p => p.split('=')).filter(p => p.length === 2 && p[0] !== 'v1').map(p => [p[0], p[1]]));
  const sigs = String(header || '').split(',').filter(p => p.startsWith('v1=')).map(p => p.slice(3));
  const t = Number(parts.t);
  if (!t || !sigs.length || Math.abs(Date.now() / 1000 - t) > 600) return false;
  const want = createHmac('sha256', secret).update(`${t}.${body}`).digest('hex');
  return sigs.some(s => s.length === want.length && timingSafeEqual(Buffer.from(s), Buffer.from(want)));
}

export default async (req) => {
  if (req.method !== 'POST') return new Response('ok');
  const { TELEGRAM_BOT_TOKEN: token, TELEGRAM_CHAT_ID: chat, STRIPE_WEBHOOK_SECRET: secret } = process.env;
  const body = await req.text();
  // If the check fails (for example the saved secret is out of date), still alert, but say so.
  const checked = secret ? verified(body, req.headers.get('stripe-signature'), secret) : null;

  let ev = {};
  try { ev = JSON.parse(body); } catch (e) { return new Response('bad request', { status: 400 }); }
  const s = (ev.data && ev.data.object) || {};
  const paid = (ev.type === 'checkout.session.completed' && s.payment_status === 'paid') || ev.type === 'checkout.session.async_payment_succeeded';
  if (!paid) return new Response('ok');

  const c = s.customer_details || {};
  const amt = typeof s.amount_total === 'number' ? '$' + (s.amount_total / 100).toFixed(2) : '';
  const text = [
    `✅ <b>Paid ${esc(amt)}</b>${s.client_reference_id ? ' · ' + esc(s.client_reference_id) : ''}`,
    c.name ? `👤 ${esc(c.name)}` : '',
    c.email ? `✉️ ${esc(c.email)}` : '',
    s.client_reference_id ? 'Car details are in the booking alert above.' : 'Paid without the booking form. Message them for the car details.',
    checked === true ? '' : '⚠️ Couldn\'t confirm this came from Stripe. Check the Stripe app before you go.'
  ].filter(Boolean).join('\n');

  // Mark the booking paid in the report app's bookings list. The report server checks with Stripe itself.
  if (s.client_reference_id && s.id) {
    await fetch('https://reports.onsite310s.workers.dev/booking-paid', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ref: s.client_reference_id, session: s.id }) }).catch(() => {});
  }
  if (!token || !chat) return new Response('ok');
  await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ chat_id: chat, text, parse_mode: 'HTML', disable_web_page_preview: true })
  });
  return new Response('ok');
};
