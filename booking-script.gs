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
