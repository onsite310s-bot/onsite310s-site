// Called by the booking form the moment a customer taps "Pay by card" or "Pay by e-Transfer".
// Sends Nigel a Telegram message with everything he needs to get to the car.
// Uses the same TELEGRAM_BOT_TOKEN and TELEGRAM_CHAT_ID settings in Netlify as the other alerts.
// Phone numbers are plain text, which Telegram makes tappable.
// Open /.netlify/functions/booking-alert in a browser to check that Telegram is set up (sends nothing).
const esc = s => String(s ?? '').slice(0, 1500).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const digits = s => { const d = String(s || '').replace(/\D/g, ''); return d.length === 10 ? '1' + d : d; };

export default async (req) => {
  const { TELEGRAM_BOT_TOKEN: token, TELEGRAM_CHAT_ID: chat } = process.env;
  if (req.method === 'GET') return Response.json({ telegram: token && chat ? 'ready' : 'not set up' });
  if (req.method !== 'POST') return new Response('ok');
  if (!token || !chat) return new Response('Telegram not set up');

  let d = {};
  try { d = await req.json(); } catch (e) { return new Response('bad request', { status: 400 }); }
  if (d.company) return new Response('ok'); // hidden box only bots fill in
  if (!d.car || !d.location || !d.phone) return new Response('missing', { status: 400 });

  const car = String(d.car).trim();
  const isLink = /^https?:\/\/\S+$/i.test(car);
  const loc = String(d.location).trim();
  const maps = 'https://www.google.com/maps/dir/?api=1&destination=' + encodeURIComponent(loc);
  const cust = digits(d.phone);
  const ref = String(d.ref || '').replace(/[^A-Za-z0-9-]/g, '').slice(0, 24);
  const etr = d.pay === 'etransfer';

  const lines = [
    `🚗 <b>New booking</b>${ref ? ' · ' + esc(ref) : ''}`,
    '',
    isLink ? `🔗 <a href="${esc(car)}">Open the listing</a>` : `🚘 ${esc(car)}`,
    d.price ? `💲 Asking ${esc(d.price)}` : '',
    `📍 ${esc(loc)} · <a href="${esc(maps)}">Directions</a>`,
    `🏷 Seller: ${esc(d.seller)}${d.sellerPhone ? ` · ${esc(d.sellerPhone)}` : ''}`,
    '',
    `👤 ${esc(d.name)} · ${esc(d.phone)}${cust ? ` · <a href="https://wa.me/${cust}">WhatsApp</a>` : ''}`,
    d.email ? `✉️ ${esc(d.email)}` : '',
    d.when ? `📅 Best time: ${esc(d.when)}` : '',
    d.notes ? `📝 ${esc(d.notes)}` : '',
    d.files ? `📎 ${Number(d.files) || 1} file(s) in your email` : '',
    '',
    etr
      ? `💵 Paying by e-Transfer: watch for $169.50 with ${esc(ref) || 'their booking number'}.`
      : '💳 Paying by card now. A "Paid" alert follows when Stripe confirms.'
  ].filter((l, i, a) => l !== '' || (i > 0 && a[i - 1] !== ''));

  const r = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ chat_id: chat, text: lines.join('\n'), parse_mode: 'HTML', disable_web_page_preview: true })
  });
  if (r.ok) return new Response('ok');
  let why = '';
  try { why = (await r.json()).description || ''; } catch (e) {}
  return new Response('telegram error: ' + why, { status: 502 });
};
