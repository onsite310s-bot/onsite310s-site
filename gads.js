/* Google Ads booking count for onsite310s.ca.
 * Nothing loads until both values below are filled in.
 * From Google Ads: Goals > Conversions > New conversion action > Website > set it up manually,
 * then "Use Google tag" > "Install the tag yourself". The event snippet shows
 * send_to: 'AW-123456789/AbCdEfGhIj'. The part before the slash is GADS_ID, the part after is GADS_LABEL.
 * A booking is counted once per booking number: on the "You're booked" page after card checkout,
 * and when the e-Transfer instructions appear after the form.
 */
(function () {
  var GADS_ID = '';    // e.g. 'AW-123456789'
  var GADS_LABEL = ''; // e.g. 'AbCdEfGhIj'
  var VALUE = 150, CURRENCY = 'CAD';

  window.osConversion = function () {};
  if (!/^AW-\d+$/.test(GADS_ID) || !/^[\w-]+$/.test(GADS_LABEL)) return;

  window.dataLayer = window.dataLayer || [];
  window.gtag = function () { dataLayer.push(arguments); };
  gtag('js', new Date());
  gtag('config', GADS_ID);
  var s = document.createElement('script');
  s.async = true;
  s.src = 'https://www.googletagmanager.com/gtag/js?id=' + encodeURIComponent(GADS_ID);
  document.head.appendChild(s);

  window.osConversion = function (ref) {
    ref = String(ref || '');
    if (!/^OS-[0-9A-Z-]+$/.test(ref)) return;
    try { if (localStorage.getItem('os_counted_' + ref)) return; localStorage.setItem('os_counted_' + ref, '1'); } catch (e) {}
    gtag('event', 'conversion', { send_to: GADS_ID + '/' + GADS_LABEL, value: VALUE, currency: CURRENCY, transaction_id: ref });
  };
})();
