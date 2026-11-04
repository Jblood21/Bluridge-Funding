(function () {
  var ID = 'G-TQDEQSGJ9T';
  try {
    // Skip Google Analytics for visitors who send a privacy signal, or whose time zone suggests they are in Europe.
    var tz = '';
    try { tz = Intl.DateTimeFormat().resolvedOptions().timeZone || ''; } catch (e) {}
    if (navigator.globalPrivacyControl === true || navigator.doNotTrack === '1' || window.doNotTrack === '1' || /^Europe\//.test(tz)) return;
    window.dataLayer = window.dataLayer || [];
    window.gtag = function () { window.dataLayer.push(arguments); };
    window.gtag('js', new Date());
    window.gtag('config', ID);
    // Load the Google script after the first scroll, click, key press or touch, or after 3 seconds.
    // Events fired before then wait in the queue, so nothing is lost.
    var loaded = false;
    var load = function () {
      if (loaded) return; loaded = true;
      var s = document.createElement('script');
      s.async = true;
      s.src = 'https://www.googletagmanager.com/gtag/js?id=' + ID;
      document.head.appendChild(s);
    };
    ['scroll', 'click', 'keydown', 'touchstart', 'pointermove'].forEach(function (ev) { window.addEventListener(ev, load, { once: true, passive: true }); });
    setTimeout(load, 3000);
  } catch (e) {}
})();
