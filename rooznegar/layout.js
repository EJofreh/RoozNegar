/* Layout mode switch: Android WebView (native bridge present) vs normal browser.
 * Sets html[data-shell="webview" | "web"] before the page renders.
 * Visual only; no feature, data or theme logic here.
 */
(function () {
  var ua = (typeof navigator !== 'undefined' && navigator.userAgent) || '';
  var inWebView = !!(window.RuznegarNative || /; wv\)/.test(ua) || /RuznegarApp/i.test(ua));
  document.documentElement.setAttribute('data-shell', inWebView ? 'webview' : 'web');
})();
