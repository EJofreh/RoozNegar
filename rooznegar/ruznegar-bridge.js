/* Ruznegar native bridge (Android shell)
 * Intercepts blob/data downloads produced by the web app (PDF, CSV, ICS, JSON)
 * and hands them to the native layer so they are stored in the device Downloads
 * folder instead of silently failing inside the WebView.
 */
(function () {
  'use strict';
  if (window.__ruznegarBridgeInstalled) { return; }
  window.__ruznegarBridgeInstalled = true;

  var CHUNK_SIZE = 256 * 1024;
  var blobRegistry = new Map();

  var nativeCreate = URL.createObjectURL ? URL.createObjectURL.bind(URL) : null;
  var nativeRevoke = URL.revokeObjectURL ? URL.revokeObjectURL.bind(URL) : null;

  if (nativeCreate) {
    URL.createObjectURL = function (obj) {
      var url = nativeCreate(obj);
      try { blobRegistry.set(url, obj); } catch (e) { /* ignore */ }
      return url;
    };
  }
  if (nativeRevoke) {
    URL.revokeObjectURL = function (url) {
      try { nativeRevoke(url); } catch (e) { /* ignore */ }
      /* the Blob reference is kept on purpose: the web app revokes the URL
         immediately after clicking, so we must read the Blob object itself. */
    };
  }

  function nativeAvailable() {
    return !!(window.RuznegarNative && window.RuznegarNative.saveBegin);
  }

  function blobToBase64(blob) {
    return new Promise(function (resolve, reject) {
      var reader = new FileReader();
      reader.onload = function () {
        var result = reader.result || '';
        var comma = result.indexOf(',');
        resolve(comma >= 0 ? result.slice(comma + 1) : '');
      };
      reader.onerror = function () { reject(reader.error || new Error('read error')); };
      reader.readAsDataURL(blob);
    });
  }

  function sendBlob(blob, filename) {
    if (!blob || !nativeAvailable()) { return false; }
    blobToBase64(blob).then(function (base64) {
      var parts = Math.ceil(base64.length / CHUNK_SIZE) || 1;
      window.RuznegarNative.saveBegin(filename, parts);
      for (var i = 0; i < base64.length; i += CHUNK_SIZE) {
        window.RuznegarNative.saveChunk(base64.substr(i, CHUNK_SIZE));
      }
      window.RuznegarNative.saveEnd();
    }).catch(function () {
      if (window.RuznegarNative.toast) {
        window.RuznegarNative.toast('ذخیره فایل ناموفق بود');
      }
    });
    return true;
  }

  function handleAnchor(anchor, href) {
    var name = anchor.getAttribute('download') || 'ruznegar-file.bin';
    if (href.indexOf('blob:') === 0) {
      var known = blobRegistry.get(href);
      if (known) {
        return sendBlob(known, name);
      }
      fetch(href).then(function (res) { return res.blob(); })
        .then(function (blob) { sendBlob(blob, name); })
        .catch(function () { /* nothing else we can do */ });
      return true;
    }
    if (href.indexOf('data:') === 0) {
      fetch(href).then(function (res) { return res.blob(); })
        .then(function (blob) { sendBlob(blob, name); })
        .catch(function () { /* ignore */ });
      return true;
    }
    return false;
  }

  /* html2pdf / FileSaver dispatch a synthetic MouseEvent('click') instead of
   * calling anchor.click(), so both paths have to be intercepted. */
  var nativeDispatch = EventTarget.prototype.dispatchEvent;
  EventTarget.prototype.dispatchEvent = function (event) {
    try {
      if (event && event.type === 'click' && this instanceof HTMLAnchorElement) {
        var href = this.href || '';
        if (this.hasAttribute('download') && handleAnchor(this, href)) {
          if (typeof event.preventDefault === 'function') { event.preventDefault(); }
          return true;
        }
      }
    } catch (e) { /* fall through to the default behaviour */ }
    return nativeDispatch.apply(this, arguments);
  };

  var nativeAnchorClick = HTMLAnchorElement.prototype.click;
  HTMLAnchorElement.prototype.click = function () {
    try {
      var href = this.href || '';
      if (this.hasAttribute('download') && handleAnchor(this, href)) {
        return;
      }
    } catch (e) { /* fall through */ }
    return nativeAnchorClick.apply(this, arguments);
  };
})();
