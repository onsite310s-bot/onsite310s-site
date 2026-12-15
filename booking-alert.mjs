// Called by the booking form the moment a customer taps "Pay by card" or "Pay by e-Transfer".
// Sends Nigel a Telegram message with everything he needs to get to the car:
// one-tap WhatsApp to the seller and the customer (with a ready-made message), directions,
// and a "Label: value" box that copies with one tap for "Paste booking" in the report app.
// Uses the TELEGRAM_BOT_TOKEN and TELEGRAM_CHAT_ID settings in Netlify.
// Open /.netlify/functions/booking-alert in a browser to check that Telegram is set up (sends nothing).
const clip = (s, n = 600) => String(s ?? '').replace(/[\u0000-\u001f\u007f]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, n);
const esc = s => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const waNum = s => { const d = String(s || '').replace(/\D/g, ''); return d.length === 10 ? '1' + d : (d.length === 11 && d[0] === '1' ? d : ''); };
const wa = (num, text) => `https://wa.me/${num}?text=${encodeURIComponent(text)}`;

export default async (req) => {
  const { TELEGRAM_BOT_TOKEN: token, TELEGRAM_CHAT_ID: chat } = process.env;
  if (req.method === 'GET') return Response.json({ telegram: token && chat ? 'ready' : 'not set up' });
  if (req.method !== 'POST') return new Response('ok');
  if (!token || !chat) return new Response('Telegram not set up');

  let raw = {};
  try { raw = await req.json(); } catch (e) { return new Response('bad request', { status: 400 }); }
  if (raw.company) return new Response('ok'); // hidden box only bots fill in
  const d = {};
  ['ref', 'pay', 'name', 'phone', 'email', 'car', 'price', 'location', 'sellerType', 'seller', 'sellerPhone', 'when', 'notes'].forEach(k => d[k] = clip(raw[k], k === 'notes' || k === 'car' ? 500 : 200));
  if (!d.car || !d.location || !d.phone) return new Response('missing', { status: 400 });
  d.ref = d.ref.replace(/[^A-Za-z0-9-]/g, '').slice(0, 24);
  const files = Math.min(3, Math.max(0, Number(raw.files) || 0));
  const etr = d.pay === 'etransfer';
  const sellerType = /private/i.test(d.sellerType) ? 'Private' : /dealer/i.test(d.sellerType) ? 'Dealer' : '';

  const link = (d.car.match(/https?:\/\/\S+/i) || [''])[0];
  const carName = link ? (d.car.replace(link, '').trim() || 'car') : d.car;
  const first = d.name.split(' ')[0] || 'there';
  const cust = waNum(d.phone), sell = waNum(d.sellerPhone);
  const maps = 'https://www.google.com/maps/dir/?api=1&destination=' + encodeURIComponent(d.location);

  const toSeller = `Hi ${d.seller || 'there'}, this is Nigel from OnSite 310S. ${d.name || 'A buyer'} booked a pre-purchase inspection on the ${link ? 'car in this listing: ' + link : carName}${d.location ? ' at ' + d.location : ''}. When can I come by today or tomorrow?`;
  const toCust = `Hi ${first}, it's Nigel from OnSite 310S. Got your booking${d.ref ? ' (' + d.ref + ')' : ''} for the ${link ? 'car you sent' : carName}. I'm contacting the seller now and will confirm the time with you here.`;

  const box = [
    ['Booking ref', d.ref],
    ['Payment', etr ? 'e-Transfer' : 'Card'],
    ['Customer', d.name],
    ['Phone / WhatsApp', d.phone],
    ['Email', d.email],
    ['Car', d.car],
    ['Asking price', d.price],
    ['Where the car is', d.location],
    ['Seller type', sellerType],
    ['Salesperson / seller', d.seller],
    ['Their phone', d.sellerPhone],
    ['Best time', d.when],
    ['Notes', d.notes]
  ].filter(r => r[1]).map(r => `${r[0]}: ${r[1]}`).join('\n');

  const lines = [
    `🚗 <b>New booking</b>${d.ref ? ' · ' + esc(d.ref) : ''}`,
    etr ? `💵 Paying by e-Transfer. Watch for $169.50 with ${esc(d.ref) || 'their booking number'}.` : '💳 Paying by card now. A "Paid" alert follows.',
    '',
    `🚘 ${link ? `<a href="${esc(link)}">${esc(carName === 'car' ? 'Open the listing' : carName + ' · listing')}</a>` : esc(carName)}${d.price ? ' · ' + esc(d.price) : ''}`,
    `📍 ${esc(d.location)}${sellerType ? ' (' + sellerType.toLowerCase() + ')' : ''} · <a href="${esc(maps)}">Directions</a>`,
    `🏷 ${esc(d.seller)} · ${esc(d.sellerPhone)}${sell ? ` · <a href="${esc(wa(sell, toSeller))}">WhatsApp the seller</a>` : ''}`,
    `👤 ${esc(d.name)} · ${esc(d.phone)}${cust ? ` · <a href="${esc(wa(cust, toCust))}">WhatsApp ${esc(first)}</a>` : ''}`,
    d.when ? `📅 Best time: ${esc(d.when)}` : '',
    d.notes ? `📝 ${esc(d.notes)}` : '',
    files ? `📎 ${files} file${files > 1 ? 's' : ''} (Carfax/photos) in your email` : '',
    '',
    `<pre>${esc(box)}</pre>`,
    'It\'s also in the report app under New bookings. Or tap the box to copy it and use "Paste booking".'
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
