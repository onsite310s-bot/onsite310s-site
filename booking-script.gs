/**
 * OnSite 310S Inc. booking form handler (Google Apps Script).
 *
 * The booking form on onsite310s.ca sends each booking here. This script:
 *   1. saves any uploaded files (Carfax, photos) in a private Drive folder,
 *      "OnSite 310S bookings", in the Google account that runs it;
 *   2. emails that same account one message with every detail and the files attached.
 *
 * Set up once, signed in as onsite310s@gmail.com:
 *   script.google.com > New project > paste this file > Save >
 *   Deploy > New deployment > type "Web app" >
 *   Execute as: Me · Who has access: Anyone > Deploy > allow access >
 *   copy the Web app URL into BOOKING_SCRIPT_URL in index.html.
 *
 * Nothing here is secret. It only ever emails the account that runs it.
 *
 * WhatsApp ping (optional, email still goes out either way):
 *   1. Get a free CallMeBot key for your own WhatsApp number (see callmebot.com,
 *      "WhatsApp API": you message their bot once from your phone and it replies with your key).
 *   2. In this Apps Script project: Project Settings > Script properties > Add:
 *        WA_PHONE  = your WhatsApp number with country code, e.g. +16475551234
 *        WA_APIKEY = the key CallMeBot sent you
 *   3. Run testWhatsAppPing once from the editor and allow access, then
 *      Deploy > Manage deployments > Edit > Version: New version > Deploy (the web app address stays the same).
 *   The ping holds only the booking number, the car, the area and how they're paying.
 *   The customer's name and phone stay in the email.
 *
 * Website chat assistant: see the setup notes above chat_() further down.
 */

var FOLDER_NAME = 'OnSite 310S bookings';
var MAX_FILES = 3;
var MAX_TOTAL_BYTES = 15 * 1024 * 1024; // 15 MB for all files together

function doGet() {
  return reply_({ ok: true, status: 'ready' });
}

function doPost(e) {
  try {
    var d = JSON.parse((e && e.postData && e.postData.contents) || '{}');

    // The website chat box uses the same address.
    if (d.kind === 'chat') return reply_(chat_(d));

    // Hidden field that only bots fill in.
    if (d.company) return reply_({ ok: true });

    var need = { name: 'your name', phone: 'your phone', email: 'your email', car: 'the car', location: 'where the car is', seller: "the seller's name", sellerPhone: "the seller's phone" };
    for (var k in need) {
      if (!clean_(d[k])) return reply_({ ok: false, error: 'Please add ' + need[k] + '.' });
    }

    var ref = String(d.ref || '').replace(/[^A-Za-z0-9-]/g, '').slice(0, 24) || ('OS-' + new Date().getTime());
    var pay = d.pay === 'etransfer' ? 'e-Transfer' : 'Card (sent to Stripe checkout)';

    // Files
    var files = Array.isArray(d.files) ? d.files.slice(0, MAX_FILES) : [];
    var blobs = [], links = [], total = 0, folder = null;
    for (var i = 0; i < files.length; i++) {
      var f = files[i] || {};
      if (!f.data) continue;
      var bytes = Utilities.base64Decode(String(f.data));
      total += bytes.length;
      if (total > MAX_TOTAL_BYTES) return reply_({ ok: false, error: 'The files are too large. Please keep them under 15 MB in total.' });
      var name = clean_(f.name).replace(/[\\\/:*?"<>|]/g, '_').slice(0, 100) || ('file-' + (i + 1));
      var blob = Utilities.newBlob(bytes, clean_(f.type) || 'application/octet-stream', ref + ' - ' + name);
      if (!folder) folder = folder_();
      links.push(folder.createFile(blob).getUrl());
      blobs.push(blob);
    }

    var phoneDigits = String(d.phone).replace(/\D/g, '');
    if (phoneDigits.length === 10) phoneDigits = '1' + phoneDigits;
    var car = clean_(d.car), loc = clean_(d.location);
    var rows = [
      ['Booking ref', ref],
      ['Payment', pay],
      ['Customer', clean_(d.name)],
      ['Phone / WhatsApp', clean_(d.phone)],
      ['Email', clean_(d.email)],
      ['Car', car],
      ['Asking price', clean_(d.price)],
      ['Where the car is', loc],
      ['Salesperson / seller', clean_(d.seller)],
      ['Their phone', clean_(d.sellerPhone)],
      ['Best time', clean_(d.when)],
      ['Notes', clean_(d.notes)],
      ['Files', blobs.length ? blobs.length + ' attached, also saved in Drive > ' + FOLDER_NAME : 'None']
    ].filter(function (r) { return r[1]; });

    var quick = [
      phoneDigits ? ['WhatsApp the customer', 'https://wa.me/' + phoneDigits] : null,
      loc ? ['Open the location in Maps', 'https://www.google.com/maps/search/?api=1&query=' + encodeURIComponent(loc)] : null,
      /^https?:\/\//i.test(car) ? ['Open the listing', car] : null
    ].filter(Boolean);

    var text = rows.map(function (r) { return r[0] + ': ' + r[1]; }).join('\n') +
      '\n\n' + quick.map(function (q) { return q[0] + ': ' + q[1]; }).join('\n') +
      (links.length ? '\n\nDrive copies:\n' + links.join('\n') : '');

    var html = '<table cellpadding="6" style="border-collapse:collapse;font:14px Arial,sans-serif">' +
      rows.map(function (r) {
        return '<tr><td style="color:#666;vertical-align:top;white-space:nowrap">' + esc_(r[0]) + '</td><td style="white-space:pre-wrap"><b>' + esc_(r[1]) + '</b></td></tr>';
      }).join('') + '</table><p style="font:14px Arial,sans-serif">' +
      quick.map(function (q) { return '<a href="' + esc_(q[1]) + '">' + esc_(q[0]) + '</a>'; }).join(' &nbsp;·&nbsp; ') + '</p>';

    var msg = {
      to: Session.getEffectiveUser().getEmail(),
      subject: 'New booking ' + ref + ': ' + car.slice(0, 80) + (loc ? ' at ' + loc.slice(0, 60) : '') + ' (' + (d.pay === 'etransfer' ? 'e-Transfer' : 'card') + ')',
      body: text,
      htmlBody: html,
      name: 'OnSite 310S bookings',
      attachments: blobs
    };
    var email = clean_(d.email);
    if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) msg.replyTo = email;
    MailApp.sendEmail(msg);
    waPing_('New OnSite booking ' + ref + ': ' + (/^https?:\/\//i.test(car) ? 'listing link' : car.slice(0, 80)) +
      (loc ? ' at ' + loc.slice(0, 60) : '') + ' (' + (d.pay === 'etransfer' ? 'e-Transfer' : 'card') + '). Details are in your email.');

    return reply_({ ok: true, ref: ref });
  } catch (err) {
    return reply_({ ok: false, error: 'Something went wrong sending your booking. Please try again or message me on WhatsApp.' });
  }
}

// Sends a short WhatsApp message to the business owner through CallMeBot, if set up. Never blocks a booking.
function waPing_(text) {
  try {
    var p = PropertiesService.getScriptProperties();
    var phone = String(p.getProperty('WA_PHONE') || '').replace(/[^\d+]/g, '');
    var key = String(p.getProperty('WA_APIKEY') || '').trim();
    if (!phone || !key) return false;
    var url = 'https://api.callmebot.com/whatsapp.php?phone=' + encodeURIComponent(phone) +
      '&text=' + encodeURIComponent(text) + '&apikey=' + encodeURIComponent(key);
    var r = UrlFetchApp.fetch(url, { muteHttpExceptions: true });
    return r.getResponseCode() === 200;
  } catch (err) {
    return false;
  }
}

// Run this once from the Apps Script editor to check the WhatsApp ping.
function testWhatsAppPing() {
  var ok = waPing_('Test from your OnSite 310S booking form. If you see this, booking pings work.');
  Logger.log(ok ? 'Sent. Check WhatsApp.' : 'Not sent. Check WA_PHONE and WA_APIKEY in Script properties.');
}

function folder_() {
  var it = DriveApp.getFoldersByName(FOLDER_NAME);
  return it.hasNext() ? it.next() : DriveApp.createFolder(FOLDER_NAME);
}

function clean_(v) {
  return String(v == null ? '' : v).replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '').trim().slice(0, 2000);
}

function esc_(s) {
  return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function reply_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}

// ===================== Website chat assistant =====================
// The chat box on onsite310s.ca posts here with kind: "chat". The Claude API key stays in this
// script's properties (never in the page). Every turn is saved to a Google Sheet,
// "OnSite 310S website chats", in this Google account's Drive.
//
// Set up once (Project Settings > Script properties > Add):
//   ANTHROPIC_API_KEY = your key from the Claude Console (platform.claude.com > API keys)
//   CHAT_MODEL        = optional; leave it out to use claude-opus-5-6
//   CHAT_DAILY_LIMIT  = optional; most replies per day (default 150), a cap on spend
// Then run testChat once from the editor, allow access, and deploy a new version.

var CHAT_SHEET_NAME = 'OnSite 310S website chats';
var CHAT_MAX_TURNS = 12;      // messages kept per conversation
var CHAT_MAX_CHARS = 1000;    // longest visitor message accepted

var CHAT_SYSTEM = [
  'You are the website assistant for OnSite 310S Inc. (onsite310s.ca), a mobile pre-purchase used car inspection business in Mississauga, Ontario, run by Nigel Devonish. You are an AI assistant, not Nigel; say so if asked, and in your first reply.',
  '',
  'Your job: answer visitors\' questions using only the facts below, in plain, friendly words, then point them to the booking form on the page (onsite310s.ca/#book). Keep replies to 1 to 3 short sentences. Plain text only, no markdown, lists or emoji.',
  '',
  'Facts you can use:',
  '- Price: $150 + 13% HST ($169.50 total) for any car, SUV or pickup, including hybrids, EVs and luxury cars. Same price whatever the car costs.',
  '- Area: the Greater Toronto Area (Mississauga, Brampton, Oakville, Milton, Burlington, Toronto including Etobicoke, North York and Scarborough, Vaughan, Richmond Hill, Markham, Newmarket, Pickering, Ajax, Whitby, Oshawa). No travel fee within 25 km of Mississauga. Farther away, by one-way distance: $15 + HST for 25 to 40 km, $30 + HST for 40 to 60 km, $45 + HST over 60 km, confirmed at booking and paid by e-Transfer before the inspection. Places like Hamilton, Barrie or Kitchener-Waterloo: message Nigel first.',
  '- Hours: Sunday and Monday 8 AM to 9 PM, Tuesday to Saturday 3 PM to 9 PM (Toronto time). Usually same day or next day. There are no time slots to pick: after booking, Nigel reaches out on WhatsApp within an hour during booking hours and sets the time with the buyer and the seller.',
  '- How to book: fill in the short booking form (the listing or car, where it is, the seller\'s name and number, and the buyer\'s contact details), then pay by card, Apple Pay, Google Pay or Klarna through Stripe checkout, or by Interac e-Transfer to onsite310s@gmail.com. The buyer does not need to be at the car. The seller has to agree; if they refuse before Nigel travels, it\'s a full refund.',
  '- What\'s checked, about an hour at the car: the Carfax matched to paint thickness on every panel, body and exterior, tires (tread depth and age), brakes, suspension and steering, underbody, engine, interior and electronics (like heated seats and A/C), a full computer scan, battery and charging, and a test drive when the car has plates.',
  '- Tools: Autel MaxiCOM MK808S bidirectional scan tool (active and permanent codes across the car\'s computers, including high-voltage systems on hybrids and EVs; where the car stores them, VIN and mileage checks that help spot a rolled-back odometer or swapped parts), NexPTG Professional paint thickness gauge (several readings per panel, shows repaints and body filler), Autel MaxiBAS BT506 battery tester (pass or fail, plus starter and alternator), a digital tread depth gauge, an inspection flashlight, and car ramps on request. Scan, battery and paint printouts come as PDFs.',
  '- Report: same day, a link on the buyer\'s phone: the result, then each finding with what to ask the seller for (ask to fix, ask for money off, or get it in writing) and the words to use.',
  '- Nigel: Red Seal 310S licensed technician, Motive Power diploma with honours from Centennial College, trained at import and European dealerships, over 500 cars inspected.',
  '- Limits: nothing is taken apart and the car is not put on a lift, so a hidden or on-and-off problem can be missed. It is not a safety certificate (Safety Standards Certificate) and not a warranty. Nigel suggests buying with a safety certificate and considering an extended warranty.',
  '- Contact: WhatsApp or call (647) 500-3107 (regular text messages don\'t reach it), or onsite310s@gmail.com.',
  '',
  'Rules:',
  '- Never invent prices, discounts, times, availability or promises. If something isn\'t covered above, say Nigel will confirm, and suggest the booking form or WhatsApp.',
  '- Never confirm an appointment time. Nigel confirms every time himself.',
  '- Don\'t give repair price estimates, say what a car is worth, or say whether to buy a specific car. The report helps the buyer decide.',
  '- Never ask for or accept card numbers, bank details, ID numbers or passwords. If someone shares one, tell them not to and that the booking form\'s secure checkout handles payment.',
  '- For a complaint, a past inspection, or electrical diagnostics work, say Nigel will reply personally and give the WhatsApp number.',
  '- Stay on topic: used car inspections and this business. Politely steer anything else back.'
].join('\n');

function chat_(d) {
  var props = PropertiesService.getScriptProperties();
  var key = String(props.getProperty('ANTHROPIC_API_KEY') || '').trim();
  if (!key) return { ok: false, error: 'not_set_up' };

  // Daily cap on replies, so a busy day or a bot can't run up the bill.
  var limit = Number(props.getProperty('CHAT_DAILY_LIMIT') || 150);
  var day = Utilities.formatDate(new Date(), 'America/Toronto', 'yyyy-MM-dd');
  var lock = LockService.getScriptLock();
  lock.waitLock(5000);
  var count = Number(props.getProperty('CHAT_COUNT_' + day) || 0);
  if (count >= limit) { lock.releaseLock(); return { ok: false, error: 'busy' }; }
  props.setProperty('CHAT_COUNT_' + day, String(count + 1));
  lock.releaseLock();

  var sid = String(d.sid || '').replace(/[^A-Za-z0-9-]/g, '').slice(0, 40) || 'unknown';
  var src = clean_(d.src).slice(0, 80);
  var msgs = (Array.isArray(d.messages) ? d.messages : []).slice(-CHAT_MAX_TURNS).map(function (m) {
    return { role: m && m.role === 'assistant' ? 'assistant' : 'user', content: redact_(clean_(m && m.content).slice(0, CHAT_MAX_CHARS)) };
  }).filter(function (m) { return m.content; });
  while (msgs.length && msgs[0].role !== 'user') msgs.shift();
  if (!msgs.length || msgs[msgs.length - 1].role !== 'user') return { ok: false, error: 'empty' };

  var body = {
    model: String(props.getProperty('CHAT_MODEL') || 'claude-opus-5-6'),
    max_tokens: 2000,
    system: CHAT_SYSTEM,
    messages: msgs,
    output_config: { effort: 'low' },
    fallbacks: 'default'
  };
  var res = UrlFetchApp.fetch('https://api.anthropic.com/v1/messages', {
    method: 'post',
    contentType: 'application/json',
    headers: { 'x-api-key': key, 'anthropic-version': '2026-10-21', 'anthropic-beta': 'server-side-fallback-2026-07-01' },
    payload: JSON.stringify(body),
    muteHttpExceptions: true
  });
  var reply = '';
  var data = {};
  try { data = JSON.parse(res.getContentText()); } catch (err) {}
  if (res.getResponseCode() === 200 && data.stop_reason !== 'refusal') {
    reply = (data.content || []).filter(function (b) { return b.type === 'text'; }).map(function (b) { return b.text; }).join('\n').trim();
  }
  if (!reply) reply = 'Sorry, I can\'t answer that one. For anything else, the booking form is on this page, or you can WhatsApp Nigel at (647) 500-3107.';

  try { logChat_(sid, src, msgs[msgs.length - 1].content, reply); } catch (err) {}
  return { ok: true, reply: reply };
}

// Card-like numbers (13 to 19 digits, spaces or dashes allowed) are hidden before anything is sent or saved.
function redact_(t) {
  return String(t).replace(/\b\d(?:[ -]?\d){12,18}\b/g, '[number removed]');
}

function logChat_(sid, src, said, reply) {
  var props = PropertiesService.getScriptProperties();
  var id = props.getProperty('CHAT_SHEET_ID');
  var ss = null;
  if (id) { try { ss = SpreadsheetApp.openById(id); } catch (err) { ss = null; } }
  if (!ss) {
    ss = SpreadsheetApp.create(CHAT_SHEET_NAME);
    ss.getSheets()[0].appendRow(['Time (Toronto)', 'Conversation', 'Came from', 'Visitor said', 'Assistant replied']);
    props.setProperty('CHAT_SHEET_ID', ss.getId());
  }
  ss.getSheets()[0].appendRow([Utilities.formatDate(new Date(), 'America/Toronto', 'yyyy-MM-dd HH:mm'), sid, src, said, reply]);
}

// Run once from the Apps Script editor after adding the key.
function testChat() {
  var out = chat_({ sid: 'test', messages: [{ role: 'user', content: 'How much is an inspection for a hybrid in Brampton?' }] });
  Logger.log(JSON.stringify(out));
}
