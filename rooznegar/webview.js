/* WebView (Android app shell) enhancements.
 * Runs only when html[data-shell="webview"]; browser mode ignores this file.
 * Visual / native-shell behaviour only: no feature, data or theme rules change.
 *  - back button safety (hooks live in datepicker.js, extended below)
 *  - status bar / navigation bar colour follows the active theme
 *  - keyboard: keep the focused field above the keyboard
 *  - PIN lock when the app returns from background
 *  - restore last screen and scroll position
 *  - short vibration on save / delete actions
 *  - bottom-sheet modals that close with a swipe down
 *  - smoother motion (no staggered animations, instant taps)
 */
(function () {
  'use strict';
  var root = document.documentElement;
  if (!root || root.getAttribute('data-shell') !== 'webview') return;
  var Native = window.RuznegarNative || null;

  function safe(fn) {
    try { return fn(); } catch (e) { return undefined; }
  }

  /* ---------- 1. Back button ---------- */
  /* datepicker.js exposes __ruznegarOverlayOpen / __ruznegarCloseOverlay.
     The native shell calls them on hardware back: overlay first, then history
     (which returns to the home tab), and only then "press again to exit". */
  var originalClose = window.__ruznegarCloseOverlay;
  window.__ruznegarCloseOverlay = function () {
    closeDraggedSheet();
    if (typeof originalClose === 'function') return originalClose.apply(this, arguments);
    return false;
  };

  /* ---------- 2. Status bar colour follows the theme ---------- */
  function normalizeColor(value) {
    var probe = document.createElement('span');
    probe.style.color = value;
    probe.style.display = 'none';
    document.body.appendChild(probe);
    var computed = getComputedStyle(probe).color || '';
    document.body.removeChild(probe);
    var m = computed.match(/rgba?\(\s*(\d+)[,\s]+(\d+)[,\s]+(\d+)/);
    if (!m) return '';
    function hex(n) { var h = Number(n).toString(16); return h.length < 2 ? '0' + h : h; }
    return '#' + hex(m[1]) + hex(m[2]) + hex(m[3]);
  }
  function luminance(hex) {
    if (!hex || hex.length < 7) return 1;
    var r = parseInt(hex.slice(1, 3), 16) / 255;
    var g = parseInt(hex.slice(3, 5), 16) / 255;
    var b = parseInt(hex.slice(5, 7), 16) / 255;
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  }
  var lastBarsKey = '';
  function syncSystemBars() {
    if (!Native || typeof Native.setSystemBars !== 'function') return;
    var cs = getComputedStyle(root);
    var status = normalizeColor(cs.getPropertyValue('--primary') || '#4f46e5') || '#4f46e5';
    var nav = normalizeColor(cs.getPropertyValue('--sidebar') || cs.getPropertyValue('--surface') || '#ffffff') || '#ffffff';
    var bg = normalizeColor(cs.getPropertyValue('--bg') || '#f5f6fb') || '#f5f6fb';
    var lightIcons = luminance(bg) > 0.55;
    var key = status + '|' + nav + '|' + (lightIcons ? '1' : '0');
    if (key === lastBarsKey) return;
    lastBarsKey = key;
    safe(function () { Native.setSystemBars(status, nav, lightIcons); });
  }
  function scheduleBarsSync() {
    if (scheduleBarsSync._t) return;
    scheduleBarsSync._t = setTimeout(function () { scheduleBarsSync._t = 0; syncSystemBars(); }, 120);
  }
  if (typeof MutationObserver === 'function') {
    var mo = new MutationObserver(scheduleBarsSync);
    mo.observe(root, { attributes: true, attributeFilter: ['style', 'data-theme', 'data-mode'] });
    if (document.body) mo.observe(document.body, { attributes: true, attributeFilter: ['class'] });
  }
  syncSystemBars();
  window.addEventListener('pageshow', scheduleBarsSync);

  /* ---------- 3. Keep the focused field above the keyboard ---------- */
  function scrollFieldIntoView(el) {
    if (!el || !el.scrollIntoView) return;
    var vv = window.visualViewport;
    var visibleBottom = vv ? (vv.offsetTop + vv.height) : window.innerHeight;
    var r = el.getBoundingClientRect();
    if (r.bottom > visibleBottom - 16 || r.top < 8) {
      safe(function () { el.scrollIntoView({ block: 'center', behavior: 'smooth' }); });
    }
  }
  function isField(el) {
    return !!(el && /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName));
  }
  function onViewportChange() {
    if (isField(document.activeElement)) {
      setTimeout(function () { scrollFieldIntoView(document.activeElement); }, 140);
    }
  }
  if (window.visualViewport) {
    window.visualViewport.addEventListener('resize', onViewportChange);
  }
  window.addEventListener('resize', onViewportChange);
  document.addEventListener('focusin', function (e) {
    if (isField(e.target)) setTimeout(function () { scrollFieldIntoView(e.target); }, 320);
  });

  /* ---------- 4. PIN lock when returning from background ---------- */
  function pinIsSet() {
    return safe(function () {
      var sess = JSON.parse(localStorage.getItem('ruznegar_session_v1') || 'null');
      if (!sess || !sess.username) return false;
      var raw = localStorage.getItem('ruznegar_data_' + sess.username);
      if (!raw) return false;
      var env = JSON.parse(raw);
      var st = env && (env.data ? env.data.settings : (env.settings || null));
      return !!(st && st.pinEnabled && st.pinHash);
    }) === true;
  }
  function isOpen(id) {
    var el = document.getElementById(id);
    return !!(el && el.classList.contains('open'));
  }
  function lockApp() {
    if (isOpen('pinOverlay') || isOpen('authScreen')) return;
    if (typeof window.__rzSetupPinLock === 'function') safe(window.__rzSetupPinLock);
    var overlay = document.getElementById('pinOverlay');
    if (!overlay) return;
    overlay.classList.add('open');
    var err = document.getElementById('pinError');
    if (err) err.classList.add('hidden');
    var input = document.getElementById('pinUnlockInput');
    if (input) {
      input.value = '';
      setTimeout(function () { safe(function () { input.focus(); }); }, 220);
    }
  }
  var hiddenAt = 0;
  document.addEventListener('visibilitychange', function () {
    if (document.hidden) {
      hiddenAt = Date.now();
      saveScroll(activeTab());
    } else {
      var away = hiddenAt ? Date.now() - hiddenAt : 0;
      hiddenAt = 0;
      if (away > 1500 && pinIsSet()) lockApp();
      scheduleBarsSync();
      restoreScroll(activeTab());
    }
  });

  /* ---------- 5. Remember the last screen and scroll position ---------- */
  var SCROLL_KEY = 'ruznegar_wv_scroll_v1';
  function activeTab() {
    var btn = document.querySelector('.nav-item.active');
    return (btn && btn.dataset && btn.dataset.tab) || 'home';
  }
  function readScrollMap() {
    return safe(function () {
      var m = JSON.parse(localStorage.getItem(SCROLL_KEY) || '{}');
      return (m && typeof m === 'object') ? m : {};
    }) || {};
  }
  function saveScroll(tab) {
    if (!tab) return;
    var map = readScrollMap();
    map[tab] = { y: Math.max(0, Math.round(window.scrollY || 0)), at: Date.now() };
    safe(function () { localStorage.setItem(SCROLL_KEY, JSON.stringify(map)); });
  }
  function restoreScroll(tab) {
    if (!tab) return;
    var entry = readScrollMap()[tab];
    if (!entry || typeof entry.y !== 'number') return;
    if (Date.now() - (entry.at || 0) > 12 * 60 * 60 * 1000) return;
    setTimeout(function () {
      if (activeTab() !== tab) return;
      safe(function () { window.scrollTo(0, entry.y); });
    }, 80);
  }
  var scrollTimer = 0;
  window.addEventListener('scroll', function () {
    if (scrollTimer) return;
    scrollTimer = setTimeout(function () { scrollTimer = 0; saveScroll(activeTab()); }, 250);
  }, { passive: true });
  window.addEventListener('pagehide', function () { saveScroll(activeTab()); });
  var originalSwitchTab = window.switchTab;
  if (typeof originalSwitchTab === 'function') {
    window.switchTab = function (tab) {
      saveScroll(activeTab());
      var result = originalSwitchTab.apply(this, arguments);
      setTimeout(function () { restoreScroll(tab); }, 40);
      return result;
    };
  }
  setTimeout(function () { restoreScroll(activeTab()); }, 120);

  /* ---------- 6. Collapsible bottom navigation ---------- */
  var navHidden = false;
  var lastNavY = 0;
  function setNavHidden(hide) {
    if (hide === navHidden) return;
    navHidden = hide;
    var nav = document.querySelector('.bottom-nav');
    if (nav) nav.classList.toggle('rz-nav-hidden', hide);
    if (document.body) document.body.classList.toggle('rz-nav-hidden', hide);
  }
  window.addEventListener('scroll', function () {
    var y = window.scrollY || 0;
    if (drag || isOpen('pinOverlay') || isOpen('authScreen')) { setNavHidden(false); return; }
    if (y < 40) setNavHidden(false);
    else if (y > lastNavY + 8) setNavHidden(true);
    else if (y < lastNavY - 8) setNavHidden(false);
    lastNavY = y;
  }, { passive: true });

  /* ---------- 7. Short vibration on save / delete ---------- */
  function vibrate(ms) {
    if (safe(function () { if (navigator.vibrate) { navigator.vibrate(ms); return true; } return false; })) return;
    if (Native && typeof Native.haptic === 'function') safe(function () { Native.haptic(ms); });
  }
  window.__rzHaptic = vibrate;
  document.addEventListener('click', function (e) {
    var el = e.target && e.target.closest ? e.target.closest('button') : null;
    if (!el || el.disabled) return;
    var id = el.id || '';
    var text = (el.textContent || '').trim();
    if (id === 'fabAddBtn' || id === 'qcSubmitBtn' || /^save/i.test(id) || /SaveBtn$/.test(id)) {
      vibrate(14);
    } else if (/delete|remove|delBtn/i.test(id) || text === 'حذف' || text === 'بازگردانی' || text === 'لغو') {
      vibrate(22);
    } else if (el.classList.contains('nav-item')) {
      vibrate(8);
    }
  }, true);

  /* ---------- 8 + 9. Bottom sheets close with a swipe down ---------- */
  var drag = null;
  function closeButtonOf(box) {
    var b = box.querySelector('#closeQuickCaptureBtn, #closeTaskModalBtn, #closeProjectModalBtn, #closeEventModalBtn, #closeNotifModalBtn, #closeSearchModalBtn, #closeDashLayoutBtn, #closeGuideBookBtn, #closeInstallmentModalBtn, #closeNoteModalBtn, #closeGoalModalBtn');
    if (!b) b = box.querySelector('.modal-close, [data-close-modal]');
    return b || null;
  }
  function closeModalBox(box) {
    var backdrop = box.closest('.modal-backdrop');
    if (!backdrop) return;
    if (backdrop.id === 'authScreen' || backdrop.id === 'pinOverlay') return;
    var btn = closeButtonOf(box);
    if (btn) { btn.click(); return; }
    backdrop.classList.remove('open');
  }
  function closeDraggedSheet() {
    if (drag && drag.box) {
      drag.box.classList.remove('rz-dragging');
      drag.box.style.transform = '';
    }
    drag = null;
  }
  function sheetBox(target) {
    if (!target || !target.closest) return null;
    var box = target.closest('.modal-backdrop.open .modal-box');
    if (!box) return null;
    var bd = box.closest('.modal-backdrop');
    if (bd && (bd.id === 'authScreen' || bd.id === 'pinOverlay')) return null;
    return box;
  }
  document.addEventListener('touchstart', function (e) {
    if (e.touches.length !== 1) { drag = null; return; }
    var box = sheetBox(e.target);
    if (!box) { drag = null; return; }
    var y = e.touches[0].clientY;
    var top = box.getBoundingClientRect().top;
    if (y - top > 96) { drag = null; return; }
    drag = { box: box, startY: y, dy: 0, active: false };
  }, { passive: true });
  document.addEventListener('touchmove', function (e) {
    if (!drag || e.touches.length !== 1) return;
    var dy = e.touches[0].clientY - drag.startY;
    if (!drag.active) {
      if (dy > 12) { drag.active = true; drag.box.classList.add('rz-dragging'); }
      else if (dy < -8) { drag = null; return; }
      else return;
    }
    if (dy < 0) dy = 0;
    drag.dy = dy;
    drag.box.style.transform = 'translateY(' + dy + 'px)';
  }, { passive: true });
  function endDrag() {
    if (!drag) return;
    var d = drag;
    drag = null;
    if (!d.active) return;
    d.box.classList.remove('rz-dragging');
    d.box.style.transform = '';
    if (d.dy > 90) closeModalBox(d.box);
  }
  document.addEventListener('touchend', endDrag, { passive: true });
  document.addEventListener('touchcancel', endDrag, { passive: true });

  /* Make sure a dragged sheet never stays shifted after the modal closes. */
  if (typeof MutationObserver === 'function') {
    document.addEventListener('click', function () { setTimeout(closeDraggedSheet, 0); }, false);
  }
})();
