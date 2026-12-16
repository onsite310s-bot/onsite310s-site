// Lets the report app and the report server send Nigel a Telegram message
// (for example "Report sent to Jo" or "Jo opened the report").
// Callers prove who they are with the report server PIN (X-PIN header), which is checked
// against the report server itself, so no extra secret is stored here.
const WORKER = 'https://reports.onsite310s.workers.dev';
const CORS = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Methods': 'POST, OPTIONS', 'Access-Control-Allow-Headers': 'Content-Type, X-PIN', 'Access-Control-Max-Age': '86400' };
const out = (o, status = 200) => new Response(JSON.stringify(o), { status, headers: { ...CORS, 'Content-Type': 'application/json' } });

export default async (req) => {
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS });
  if (req.method !== 'POST') return out({ ok: true });
  const { TELEGRAM_BOT_TOKEN: token, TELEGRAM_CHAT_ID: chat } = process.env;
  if (!token || !chat) return out({ error: 'Telegram not set up' }, 503);

  const pin = req.headers.get('x-pin') || '';
  if (!pin || pin.length > 64) return out({ error: 'Wrong PIN.' }, 401);
  let text = '';
  try { text = String((await req.json()).text || ''); } catch (e) { return out({ error: 'Bad request.' }, 400); }
  text = text.replace(/[\u0000-\u0009\u000b-\u001f\u007f]+/g, ' ').trim().slice(0, 1500);
  if (!text) return out({ error: 'Nothing to send.' }, 400);

  const check = await fetch(WORKER + '/api/check', { headers: { 'X-PIN': pin } }).catch(() => null);
  if (!check || !check.ok) return out({ error: check && check.status === 429 ? 'Too many wrong PINs. Try again in an hour.' : 'Wrong PIN.' }, check && check.status === 429 ? 429 : 401);

  const r = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ chat_id: chat, text, disable_web_page_preview: true })
  });
  return r.ok ? out({ ok: true }) : out({ error: 'Telegram refused the message.' }, 502);
};
