// ---------- JALALI / GREGORIAN DATE PICKER ----------
    (function () {
      'use strict';

      var GREGORIAN_MONTHS = ['ژانویه','فوریه','مارس','آوریل','مه','ژوئن','ژوئیه','اوت','سپتامبر','اکتبر','نوامبر','دسامبر'];
      var P = { input: null, mode: 'shamsi', cursorIso: '', popup: null, backdrop: null };

      function faNum(n) { return Number(n).toLocaleString('fa-IR'); }
      function pad2(n) { return String(n).padStart(2, '0'); }

      function calType() {
        try {
          return (state && state.settings && state.settings.calendarType === 'gregorian') ? 'gregorian' : 'shamsi';
        } catch (e) { return 'shamsi'; }
      }

      function gregorianLong(iso) {
        var d = new Date(iso + 'T12:00:00');
        return d.getDate() + ' ' + GREGORIAN_MONTHS[d.getMonth()] + ' ' + d.getFullYear();
      }

      function displayText(iso) {
        if (!iso) return '';
        if (calType() === 'gregorian') return gregorianLong(iso);
        return formatShamsiFromIso(iso);
      }

      function otherText(iso) {
        if (!iso) return '';
        return calType() === 'gregorian' ? formatShamsiFromIso(iso) : gregorianLong(iso);
      }

      function syncOne(input) {
        var disp = input._jdDisplay;
        if (!disp) return;
        var iso = input.value;
        if (!iso) {
          disp.innerHTML = '<span class="jd-ph">انتخاب تاریخ</span><span class="jd-cal">📅</span>';
          return;
        }
        disp.innerHTML = '<span>' + displayText(iso) + '</span>' +
          '<span class="jd-cal" title="' + otherText(iso) + '">📅</span>';
      }

      function enhance(input) {
        if (input.dataset.jdReady) return;
        input.dataset.jdReady = '1';

        var baseClasses = Array.prototype.slice.call(input.classList);
        var wrap = document.createElement('div');
        wrap.className = 'jd-wrap';
        input.parentNode.insertBefore(wrap, input);
        wrap.appendChild(input);
        input.style.display = 'none';

        var disp = document.createElement('div');
        disp.className = baseClasses.join(' ') + ' jd-display';
        disp.setAttribute('role', 'button');
        disp.setAttribute('tabindex', '0');
        disp.addEventListener('click', function () { openPicker(input); });
        disp.addEventListener('keydown', function (e) {
          if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); openPicker(input); }
        });
        wrap.appendChild(disp);
        input._jdDisplay = disp;

        /* every programmatic change of the native value (form fill, presets,
           state restore) keeps the visible field in sync */
        var desc = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(input), 'value');
        if (desc && desc.get && desc.set) {
          Object.defineProperty(input, 'value', {
            configurable: true,
            enumerable: true,
            get: function () { return desc.get.call(this); },
            set: function (v) { desc.set.call(this, v); syncOne(input); }
          });
        }

        syncOne(input);
      }

      function enhanceAll(root) {
        var scope = root || document;
        var list = scope.querySelectorAll('input[type="date"]');
        for (var i = 0; i < list.length; i++) enhance(list[i]);
      }

      window.jdSyncAll = function () {
        var list = document.querySelectorAll('input[type="date"]');
        for (var i = 0; i < list.length; i++) syncOne(list[i]);
      };
      window.jdEnhanceAll = function (root) { enhanceAll(root || document); };

      function ensurePopup() {
        if (P.popup) return;

        P.backdrop = document.createElement('div');
        P.backdrop.className = 'jd-backdrop';
        P.backdrop.style.display = 'none';
        P.backdrop.addEventListener('click', closePicker);
        document.body.appendChild(P.backdrop);

        P.popup = document.createElement('div');
        P.popup.className = 'jd-popup';
        P.popup.style.display = 'none';
        P.popup.innerHTML =
          '<div class="jd-tabs">' +
            '<div class="jd-tab" data-mode="shamsi">شمسی</div>' +
            '<div class="jd-tab" data-mode="gregorian">میلادی</div>' +
          '</div>' +
          '<div class="jd-head">' +
            '<button type="button" class="jd-nav" data-act="prev">ماه قبل</button>' +
            '<div class="jd-title"></div>' +
            '<button type="button" class="jd-nav" data-act="next">ماه بعد</button>' +
          '</div>' +
          '<div class="jd-week">' + JALALI_DAYS.map(function (d) { return '<div>' + d + '</div>'; }).join('') + '</div>' +
          '<div class="jd-grid"></div>' +
          '<div class="jd-info"></div>' +
          '<div class="jd-foot">' +
            '<button type="button" class="jd-nav" data-act="today">امروز</button>' +
            '<button type="button" class="jd-nav" data-act="clear">پاک کردن</button>' +
          '</div>';
        document.body.appendChild(P.popup);

        var tabs = P.popup.querySelectorAll('.jd-tab');
        for (var i = 0; i < tabs.length; i++) {
          tabs[i].addEventListener('click', function (e) { setMode(e.currentTarget.dataset.mode); });
        }
        var navs = P.popup.querySelectorAll('.jd-nav');
        for (var j = 0; j < navs.length; j++) {
          navs[j].addEventListener('click', function (e) {
            var act = e.currentTarget.dataset.act;
            if (act === 'prev') shift(-1);
            else if (act === 'next') shift(1);
            else if (act === 'today') selectDate(TODAY_ISO);
            else if (act === 'clear') { applyValue(''); closePicker(); }
          });
        }
      }

      function cursorForMode(mode, iso) {
        var parts = iso.split('-').map(Number);
        var y = parts[0], m = parts[1], d = parts[2];
        if (mode === 'shamsi') {
          var j = toJalali(y, m, d);
          var g = jalaliToGregorian(j[0], j[1], 1);
          return g[0] + '-' + pad2(g[1]) + '-' + pad2(g[2]);
        }
        return y + '-' + pad2(m) + '-01';
      }

      function openPicker(input) {
        ensurePopup();
        P.input = input;
        P.mode = calType();
        P.cursorIso = cursorForMode(P.mode, input.value || TODAY_ISO);
        setMode(P.mode, true);
        P.backdrop.style.display = 'block';
        P.popup.style.display = 'block';
        render();
      }

      function closePicker() {
        if (!P.popup) return;
        P.backdrop.style.display = 'none';
        P.popup.style.display = 'none';
        P.input = null;
      }

      function setMode(mode, silent) {
        P.mode = mode;
        var tabs = P.popup.querySelectorAll('.jd-tab');
        for (var i = 0; i < tabs.length; i++) {
          tabs[i].classList.toggle('active', tabs[i].dataset.mode === mode);
        }
        if (!silent) {
          if (P.input) P.cursorIso = cursorForMode(mode, P.input.value || TODAY_ISO);
          render();
        }
      }

      function shift(dir) {
        var parts = P.cursorIso.split('-').map(Number);
        var cy = parts[0], cm = parts[1];
        if (P.mode === 'shamsi') {
          var j = toJalali(cy, cm, parts[2]);
          var ny = j[0], nm = j[1] + dir;
          while (nm > 12) { nm -= 12; ny += 1; }
          while (nm < 1) { nm += 12; ny -= 1; }
          var g = jalaliToGregorian(ny, nm, 1);
          P.cursorIso = g[0] + '-' + pad2(g[1]) + '-' + pad2(g[2]);
        } else {
          var d = new Date(cy, cm - 1 + dir, 1);
          P.cursorIso = d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-01';
        }
        render();
      }

      function dayCell(iso, day, persianDigits) {
        var cls = 'jd-day';
        if (iso === TODAY_ISO) cls += ' today';
        if (P.input && P.input.value === iso) cls += ' sel';
        if (getHolidayForIso(iso)) cls += ' holiday';
        var label = persianDigits ? faNum(day) : String(day);
        var tip = getHolidayForIso(iso) ? ' title="' + getHolidayForIso(iso) + '"' : '';
        return '<div class="' + cls + '" data-iso="' + iso + '"' + tip + '>' + label + '</div>';
      }

      function render() {
        var grid = P.popup.querySelector('.jd-grid');
        var title = P.popup.querySelector('.jd-title');
        var parts = P.cursorIso.split('-').map(Number);
        var cy = parts[0], cm = parts[1], cd = parts[2];
        var html = '';

        if (P.mode === 'shamsi') {
          var j = toJalali(cy, cm, cd);
          var jy = j[0], jm = j[1];
          var monthLen = jm <= 6 ? 31 : (jm <= 11 ? 30 : 29);
          var first = jalaliToGregorian(jy, jm, 1);
          var firstWeekday = (new Date(first[0], first[1] - 1, first[2]).getDay() + 1) % 7;
          title.textContent = JALALI_MONTHS[jm - 1] + ' ' + faNum(jy);
          for (var i = 0; i < firstWeekday; i++) html += '<div class="jd-day empty"></div>';
          for (var d = 1; d <= monthLen; d++) {
            var g = jalaliToGregorian(jy, jm, d);
            html += dayCell(g[0] + '-' + pad2(g[1]) + '-' + pad2(g[2]), d, true);
          }
        } else {
          var len = new Date(cy, cm, 0).getDate();
          var fw = (new Date(cy, cm - 1, 1).getDay() + 1) % 7;
          title.textContent = GREGORIAN_MONTHS[cm - 1] + ' ' + faNum(cy);
          for (var k = 0; k < fw; k++) html += '<div class="jd-day empty"></div>';
          for (var dd = 1; dd <= len; dd++) {
            html += dayCell(cy + '-' + pad2(cm) + '-' + pad2(dd), dd, false);
          }
        }

        grid.innerHTML = html;

        var info = P.popup.querySelector('.jd-info');
        var selectedIso = P.input ? P.input.value : '';
        if (selectedIso) {
          info.textContent = formatShamsiFromIso(selectedIso) + '  ·  ' + gregorianLong(selectedIso);
        } else {
          info.textContent = 'تاریخی انتخاب نشده است';
        }

        var cells = grid.querySelectorAll('.jd-day[data-iso]');
        for (var c = 0; c < cells.length; c++) {
          cells[c].addEventListener('click', function (e) { selectDate(e.currentTarget.dataset.iso); });
        }
      }

      function selectDate(iso) {
        applyValue(iso);
        closePicker();
      }

      function applyValue(iso) {
        if (!P.input) return;
        P.input.value = iso;
        P.input.dispatchEvent(new Event('input', { bubbles: true }));
        P.input.dispatchEvent(new Event('change', { bubbles: true }));
      }

      /* native back button (Android) closes the picker / top modal first */
      window.__ruznegarOverlayOpen = function () {
        if (P.popup && P.popup.style.display !== 'none') return true;
        var open = document.querySelectorAll('.modal-backdrop.open');
        for (var i = 0; i < open.length; i++) {
          var id = open[i].id;
          if (id !== 'authScreen' && id !== 'pinOverlay') return true;
        }
        return false;
      };

      window.__ruznegarCloseOverlay = function () {
        if (P.popup && P.popup.style.display !== 'none') { closePicker(); return true; }
        if (window.__rzCloseDirtyForm && window.__rzCloseDirtyForm()) return true;
        var open = document.querySelectorAll('.modal-backdrop.open');
        for (var i = open.length - 1; i >= 0; i--) {
          var id = open[i].id;
          if (id === 'authScreen' || id === 'pinOverlay') continue;
          open[i].classList.remove('open');
          return true;
        }
        return false;
      };

      document.addEventListener('keydown', function (e) {
        if (e.key === 'Escape' && P.popup && P.popup.style.display !== 'none') closePicker();
      });

      if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', function () { enhanceAll(); });
      } else {
        enhanceAll();
      }
    })();
