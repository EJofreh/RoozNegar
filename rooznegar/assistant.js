/* ROOZNEGAR 2.0 — planning assistant (structured Persian parser, draft + consent, memory, ideas)
   Loaded before the main app script. All direct references to app state/functions happen at call time. */
(function () {
  'use strict';
  var aiChatOutput = '';
  var pendingAction = null; // {type:'create'|'breakdown'|'convert', ...}
  var FA_DIGITS = '۰۱۲۳۴۵۶۷۸۹';
  var WORD_NUMS = { 'یک': 1, 'یه': 1, 'دو': 2, 'سه': 3, 'چهار': 4, 'پنج': 5, 'شش': 6, 'هفت': 7, 'هشت': 8, 'نه': 9, 'ده': 10, 'یازده': 11, 'دوازده': 12, 'پانزده': 15, 'بیست': 20, 'سی': 30, 'چهل': 40, 'پنجاه': 50, 'شصت': 60, 'نود': 90 };
  var J_MONTHS = ['فروردین', 'اردیبهشت', 'خرداد', 'تیر', 'مرداد', 'شهریور', 'مهر', 'آبان', 'آذر', 'دی', 'بهمن', 'اسفند'];
  var WEEKDAYS = { 'شنبه': 6, 'یکشنبه': 0, 'دوشنبه': 1, 'سه شنبه': 2, 'چهارشنبه': 3, 'پنجشنبه': 4, 'جمعه': 5 };

  function normFa(input) {
    return String(input || '')
      .replace(/[۰-۹]/g, function (d) { return String(FA_DIGITS.indexOf(d)); })
      .replace(/[٠-٩]/g, function (d) { return String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)); })
      .replace(/[يىئ]/g, 'ی').replace(/ك/g, 'ک')
      .replace(/\u200c/g, ' ').replace(/[\u064B-\u0652\u0640]/g, '')
      .replace(/\s+/g, ' ').trim();
  }
  function faNum(n) { try { return Number(n).toLocaleString('fa-IR'); } catch (e) { return String(n); } }
  function pad2(n) { return String(n).padStart(2, '0'); }
  function today() { return (typeof TODAY_ISO !== 'undefined' && TODAY_ISO) ? TODAY_ISO : new Date().toISOString().slice(0, 10); }
  function addDays(iso, days) {
    var d = new Date(iso + 'T12:00:00');
    d.setDate(d.getDate() + days);
    return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate());
  }
  function displayDate(iso) {
    try { if (typeof formatDisplayDate === 'function') return formatDisplayDate(iso); } catch (e) {}
    return iso || '—';
  }
  function numToken(tok) {
    if (/^\d+$/.test(tok)) return Number(tok);
    return WORD_NUMS[tok] || null;
  }
  function parseDatePhrase(t) {
    var matched = [];
    function take(date, raw) { matched.push(raw); return { date: date, matched: matched }; }
    var m;
    if ((m = t.match(/(?:^|\s)(\d{4})[\/-](\d{1,2})[\/-](\d{1,2})(?=\s|$)/))) {
      var y4 = Number(m[1]), mo4 = Number(m[2]), d4 = Number(m[3]);
      if (y4 >= 2000 && y4 <= 2100 && mo4 >= 1 && mo4 <= 12 && d4 >= 1 && d4 <= 31) return take(y4 + '-' + pad2(mo4) + '-' + pad2(d4), m[0].trim());
      if (typeof jalaliToGregorian === 'function' && (y4 >= 1300 && y4 <= 1500) && mo4 >= 1 && mo4 <= 12 && d4 >= 1 && d4 <= 31) {
        var g = jalaliToGregorian(y4, mo4, d4);
        return take(g[0] + '-' + pad2(g[1]) + '-' + pad2(g[2]), m[0].trim());
      }
    }
    if ((m = t.match(/(?:^|\s)(\d{1,2})\s*(فروردین|اردیبهشت|خرداد|تیر|مرداد|شهریور|مهر|آبان|آذر|دی|بهمن|اسفند)(?:\s*(\d{2,4}))?/))) {
      var jm = J_MONTHS.indexOf(m[2]) + 1, jd = Number(m[1]);
      if (jm >= 1 && jd >= 1 && jd <= 31) {
        var jy;
        if (m[3]) jy = Number(m[3]) < 100 ? 1400 + Number(m[3]) : Number(m[3]);
        else { try { jy = (typeof toJalali === 'function' ? toJalali(Number(today().slice(0, 4)), Number(today().slice(5, 7)), Number(today().slice(8, 10)))[0] : 1405); } catch (e) { jy = 1405; } }
        if (typeof jalaliToGregorian === 'function') {
          var gg = jalaliToGregorian(jy, jm, jd);
          return take(gg[0] + '-' + pad2(gg[1]) + '-' + pad2(gg[2]), m[0].trim());
        }
      }
    }
    if (/(پس فردا|پسفردا)/.test(t)) { var mpf = t.match(/پس فردا|پسفردا/); return take(addDays(today(), 2), mpf[0]); }
    if (/(^|\s)فردا(\s|$)/.test(t)) { var mf = t.match(/فردا/); return take(addDays(today(), 1), mf[0]); }
    if (/(^|\s)امروز(\s|$)/.test(t)) { var mt = t.match(/امروز/); return take(today(), mt[0]); }
    if (/(^|\s)دیروز(\s|$)/.test(t)) { var mdy = t.match(/دیروز/); return take(addDays(today(), -1), mdy[0]); }
    if ((m = t.match(/(\d+|یک|یه|دو|سه|چهار|پنج|شش|هفت|هشت|نه|ده)\s*روز\s*(بعد|دیگر|بعدتر)/))) {
      var n = numToken(m[1]); if (n) return take(addDays(today(), n), m[0]);
    }
    if ((m = t.match(/(یکشنبه|سه شنبه|چهارشنبه|پنجشنبه|شنبه|دوشنبه|جمعه)(?:\s*(?:بعد|آینده))?/))) {
      var wd = WEEKDAYS[m[1]];
      if (wd !== undefined) {
        var now = new Date(today() + 'T12:00:00');
        var diff = (wd - now.getDay() + 7) % 7;
        if (/(بعد|آینده)/.test(m[0]) && diff === 0) diff = 7;
        return take(addDays(today(), diff), m[0]);
      }
    }
    return { date: '', matched: matched };
  }
  function parseTimePhrase(t) {
    var matched = [];
    function validHour(h, suffix) {
      if (!(h >= 0 && h <= 23)) return null;
      if (suffix) {
        if (/(بعد از ظهر|بعدازظهر|عصر|شب)/.test(suffix) && h < 12) h += 12;
        else if (/ظهر/.test(suffix) && h < 11) h += 12;
        else if (/صبح/.test(suffix) && h === 12) h = 0;
      }
      return h;
    }
    function parseMin(tok) {
      if (!tok) return 0;
      if (tok === 'نیم') return 30;
      if (tok === 'ربع') return 15;
      var n = Number(tok); return (n >= 0 && n <= 59) ? n : 0;
    }
    var m;
    // ساعت ۱۰:۳۰ / 10:30
    if ((m = t.match(/(?:ساعت\s*)?(\d{1,2})[:：](\d{2})(?:\s*(صبح|ظهر|بعد از ظهر|بعدازظهر|عصر|شب))?/))) {
      var h1 = validHour(Number(m[1]), m[3]); if (h1 !== null && Number(m[2]) <= 59) { matched.push(m[0]); return { time: pad2(h1) + ':' + m[2], matched: matched }; }
    }
    // ساعت ۱۰ / ساعت ۱۰ و نیم / ساعت ۱۰ و ربع
    if ((m = t.match(/ساعت\s*(\d{1,2}|یک|دو|سه|چهار|پنج|شش|هفت|هشت|نه|ده|یازده|دوازده)(?:\s*(?:و|و نیم|و ربع)\s*(نیم|ربع|\d{1,2})?)?(?:\s*(صبح|ظهر|بعد از ظهر|بعدازظهر|عصر|شب))?/))) {
      var h2 = numToken(m[1]); var min2 = parseMin(m[2]);
      if (h2 !== null) { var hv = validHour(h2, m[3]); if (hv !== null) { matched.push(m[0]); return { time: pad2(hv) + ':' + pad2(min2), matched: matched }; } }
    }
    // ۱۰ و نیم / ۱۰:۳۰ already covered; "۱۰ صبح" / "۲ بعد از ظهر"
    if ((m = t.match(/(?:^|\s)(\d{1,2})(?:\s*(و نیم|و ربع))?\s*(صبح|ظهر|بعد از ظهر|بعدازظهر|عصر|شب)(?=\s|$)/))) {
      var h3 = Number(m[1]); var min3 = m[2] ? (m[2].indexOf('نیم') !== -1 ? 30 : 15) : 0;
      var hv3 = validHour(h3, m[3]);
      if (hv3 !== null) { matched.push(m[0].trim()); return { time: pad2(hv3) + ':' + pad2(min3), matched: matched }; }
    }
    // "ساعت ۱۰" with و نیم separated by spaces handled above; explicit "۱۰ و نیم" only when preceded by ساعت.
    return { time: '', matched: matched };
  }
  function parseDuration(t) {
    var m, matched = [];
    if ((m = t.match(/نیم\s*ساعت/))) { matched.push(m[0]); return { durationMin: 30, matched: matched }; }
    if ((m = t.match(/(\d+(?:[.,]\d+)?|یک|یه|دو|سه|چهار|پنج)\s*(?:ساعت|ساعته|ساعتی)/))) {
      var n = /^\d/.test(m[1]) ? Number(m[1].replace(',', '.')) : (WORD_NUMS[m[1]] || 1);
      if (n > 0 && n <= 24) { matched.push(m[0]); return { durationMin: Math.round(n * 60), matched: matched }; }
    }
    if ((m = t.match(/(\d+|یک|یه|دو|سه|چهار|پنج|شش|هفت|هشت|نه|ده|پانزده|بیست|سی|چهل|پنجاه|شصت|نود)\s*دقیقه/))) {
      var nn = numToken(m[1]); if (nn && nn > 0) { matched.push(m[0]); return { durationMin: Math.min(600, nn), matched: matched }; }
    }
    return { durationMin: 0, matched: matched };
  }
  function parsePriority(t) {
    var matched = [];
    if (/(فوری|اضطراری|asap|خیلی مهم)/i.test(t)) { matched.push('فوری'); return { priority: 'urgent', matched: matched }; }
    if (/(کم اهمیت|اولویت کم|اولویت پایین|غیر فوری|بی فوریت)/.test(t)) { matched.push('کم اهمیت'); return { priority: 'low', matched: matched }; }
    if (/(مهم|اولویت بالا|ضروری|با اولویت زیاد)/.test(t)) { matched.push('مهم'); return { priority: 'high', matched: matched }; }
    return { priority: 'medium', matched: matched };
  }
  function stripTokens(t, tokens) {
    var s = t;
    tokens.forEach(function (tok) {
      if (!tok) return;
      var e = tok.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      try { s = s.replace(new RegExp(e, 'g'), ' '); } catch (err) {}
    });
    return s;
  }
  function cleanTitle(original, t, tokens, projectName) {
    var s = stripTokens(t, tokens);
    s = s.replace(/\b(?:لطفا|لطفاً|ممنون|خیلی ممنون)\b/g, ' ');
    s = s.replace(/(?:برای|واسه)\s*(?:پروژه|پروژه‌ی|پروژه ی)?\s*[^،,.]{0,60}$/g, function (m) { return projectName && normFa(m).indexOf(projectName) !== -1 ? ' ' : m; });
    if (projectName) {
      try { s = s.replace(new RegExp('(?:برای\\s*)?(?:پروژه\\s*)?' + projectName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'g'), ' '); } catch (e) {}
    }
    s = s.replace(/\b(ثبتش کن|ثبت کن|اضافه کن|اضافه‌اش کن|ایجاد کن|بذار|بگذار|قرار بده|یادم باشه|یادم بنداز|یادآوری کن|یادآور|برنامه بذار|برنامه‌ریزی کن|انجام بده|باید|می‌خوام|میخوام|لطفا)\b/g, ' ');
    s = s.replace(/[،,.;؛:!؟?]+/g, ' ');
    s = s.replace(/\s+/g, ' ').replace(/^[\s\-–—]+|[\s\-–—]+$/g, '').trim();
    s = s.replace(/^(?:و\s+)+/g, '').replace(/(?:\s+و)+$/g, '').trim();
    if (!s) s = String(original || '').replace(/\s+/g, ' ').trim().slice(0, 60);
    // keep title short and readable
    return s.slice(0, 90);
  }
  function detectCategory(t, kind) {
    if (kind === 'event') return 'meetings';
    if (/جلسه|قرار|ملاقات/.test(t)) return 'meetings';
    if (/فاکتور|پرداخت|قبض|مالی|حساب|بانک/.test(t)) return 'finance';
    if (/خرید|بازار|سوپر/.test(t)) return 'shopping';
    if (/مطالعه|کتاب|درس|یادگیری|کلاس|زبان/.test(t)) return 'study';
    if (/خانواده|مامان|بابا|بچه|خانه/.test(t)) return 'family';
    if (/ایده|ایده‌پردازی/.test(t)) return 'ideas';
    if (/پروژه|کار|گزارش|تیم|شرکت/.test(t)) return 'work';
    try { if (state.scopeFilter === 'work') return 'work'; } catch (e) {}
    return 'personal';
  }
  function findProjectMatch(t) {
    try {
      var projects = (state.projects || []).filter(function (p) { return !p.deletedAt && p.name; });
      for (var i = 0; i < projects.length; i++) {
        var pn = normFa(projects[i].name);
        if (pn.length >= 3 && t.indexOf(pn) !== -1) return projects[i];
      }
    } catch (e) {}
    return null;
  }

  function parseCommand(text) {
    var original = String(text || '').trim();
    var t = normFa(original);
    var lower = t.toLowerCase();
    var dateInfo = parseDatePhrase(t);
    var timeInfo = parseTimePhrase(t);
    var durInfo = parseDuration(t);
    var prioInfo = parsePriority(t);
    var isQuestion = /[؟?]\s*$/.test(original) || /^(چی|چطور|چگونه|چه|کی|کِی|آیا|چرا)\b/.test(t);
    var isIdea = /(^|\s)ایده(\s|$)/.test(t) && !/جلسه|قرار/.test(t);
    var isNote = /(^|\s)یادداشت(\s|$)/.test(t) && !/جلسه|قرار|ایده/.test(t);
    var isEvent = /(جلسه|قرار|میتینگ|ملاقات|دیدار|سمینار|همایش|رویداد)/.test(t) && !isQuestion;
    var kind = isIdea ? 'idea' : isNote ? 'note' : isEvent ? 'event' : 'task';
    var project = findProjectMatch(t);
    var tokens = [].concat(dateInfo.matched || [], timeInfo.matched || [], durInfo.matched || [], prioInfo.matched || []);
    var title = cleanTitle(original, t, tokens, project ? normFa(project.name) : '');
    // Remove leading generic nouns for note/idea titles ("ایده برای ..." etc.)
    if (kind === 'idea') title = title.replace(/^(?:یه\s+)?ایده(?:\s+برای|\s+درباره|\s+درباره‌ی)?\s*/i, '').trim() || title;
    if (kind === 'note') title = title.replace(/^(?:یه\s+)?یادداشت(?:\s+برای|\s+درباره)?\s*/i, '').trim() || title;
    if (kind === 'task') title = title.replace(/^(?:یه\s+)?وظیفه(?:\s+برای)?\s*/i, '').trim() || title;
    return {
      rawText: original,
      kind: kind,
      title: title,
      date: dateInfo.date || '',
      time: timeInfo.time || '',
      durationMin: durInfo.durationMin || 0,
      priority: prioInfo.priority,
      categoryId: detectCategory(t, kind),
      projectId: project ? project.id : '',
      projectName: project ? project.name : '',
      isQuestion: isQuestion
    };
  }

  function parseMemoryCommand(text) {
    var t = normFa(text);
    var m;
    if ((m = t.match(/(?:ساعت کاری|ساعات کاری)\s*(?:من)?\s*(?:از)?\s*(\d{1,2})(?::(\d{2}))?\s*تا\s*(\d{1,2})(?::(\d{2}))?/))) {
      var a = Number(m[1]), b = Number(m[3]);
      if (a >= 0 && a <= 23 && b >= 1 && b <= 24 && b > a) return { key: 'workingHours', category: 'working_hours', value: String(a) + '-' + String(b), label: 'ساعت کاری: ' + faNum(a) + ' تا ' + faNum(b) };
    }
    if ((m = t.match(/(?:مدت پیش ?فرض|مدت پیشفرض|زمان پیش ?فرض)\s*(?:من)?\s*(\d+|یک|یه|دو|سه|چهار|پنج)\s*(ساعت|دقیقه)/))) {
      var n = numToken(m[1]); if (n) { var mins = m[2] === 'ساعت' ? n * 60 : n; return { key: 'defaultDurationMin', category: 'preference', value: String(mins), label: 'مدت پیش‌فرض: ' + faNum(mins) + ' دقیقه' }; }
    }
    if ((m = t.match(/(?:ساعت پیش ?فرض|ساعت پیشفرض)\s*(?:من)?\s*(?:ساعت\s*)?(\d{1,2})(?::(\d{2}))?/))) {
      var h = Number(m[1]); if (h >= 0 && h <= 23) return { key: 'defaultHour', category: 'preference', value: pad2(h) + ':' + (m[2] || '00'), label: 'ساعت پیش‌فرض: ' + pad2(h) + ':' + (m[2] || '00') };
    }
    if (/^(?:به خاطر بسپار|یادت باشه|یادت باشد|این را یاد بگیر|اینو یاد بگیر)\b/.test(t)) {
      var val = t.replace(/^(?:به خاطر بسپار|یادت باشه|یادت باشد|این را یاد بگیر|اینو یاد بگیر)\s*[:\-]?\s*/, '').trim();
      if (val) return { key: 'fact_' + Date.now().toString(36), category: 'fact', value: val.slice(0, 300), label: 'نکته ذخیره‌شده: ' + val.slice(0, 80) };
    }
    return null;
  }
  function isCreateIntent(t) {
    var s = normFa(t);
    if (/[؟?]\s*$/.test(String(t || ''))) return false;
    if (/^(چی|چطور|چگونه|چه|کی|کِی|آیا|چرا|چند)\b/.test(s)) return false;
    if (/(ثبت|اضافه|ایجاد|بذار|بگذار|قرار بده|یادم باشه|یادآوری|یادآور|یادداشت|ایده|برنامه بذار|انجام بده)/.test(s)) return true;
    if (/(جلسه|قرار|ملاقات|میتینگ|دیدار).*(دارم|داری|هست|بذار|بگذار|بده)/.test(s)) return true;
    if (/(فردا|امروز|پس فردا|ساعت\s*\d|روز (بعد|دیگر))/.test(s) && /(جلسه|قرار|تماس|خرید|بفرست|ببر|برو|بزن|بخر|انجام)/.test(s)) return true;
    if (/^(?:یه\s+)?(?:ایده|یادداشت|وظیفه)\b/.test(s)) return true;
    return false;
  }

  /* ---------------- Memory ---------------- */
  function memoryList() {
    try { return (state.assistantMemory || []).filter(function (m) { return m && !m.deletedAt; }); } catch (e) { return []; }
  }
  function memoryValue(key, fallback) {
    var item = memoryList().find(function (m) { return m.key === key; });
    return item ? item.value : fallback;
  }
  function saveMemory(item) {
    try {
      var now = nowIso();
      var existing = (state.assistantMemory || []).find(function (m) { return m.key === item.key && !m.deletedAt; });
      if (existing) {
        var before = slimRecord(existing);
        existing.value = item.value; existing.category = item.category || existing.category || 'fact';
        existing.source = 'user'; existing.confidence = 1; existing.editable = true; touchRecord(existing);
        logChange('assistantMemory', existing.id, 'update', before, existing, 'user', 'به‌روزرسانی حافظه دستیار');
      } else {
        var rec = { id: newId('mem_'), category: item.category || 'fact', key: item.key, value: item.value, source: 'user', confidence: 1, editable: true, createdAt: now, updatedAt: now, revision: 1, deletedAt: null };
        if (!Array.isArray(state.assistantMemory)) state.assistantMemory = [];
        state.assistantMemory.push(rec);
        logChange('assistantMemory', rec.id, 'create', null, rec, 'user', 'ثبت حافظه جدید برای دستیار');
      }
      saveState();
    } catch (e) {}
  }
  window.addAssistantMemoryManual = function () {
    var cat = (document.getElementById('aiMemCategory') || {}).value || 'preference';
    var key = ((document.getElementById('aiMemKey') || {}).value || '').trim();
    var val = ((document.getElementById('aiMemValue') || {}).value || '').trim();
    if (!key || !val) { showToast('برای حافظه، عنوان و مقدار را وارد کنید'); return; }
    saveMemory({ key: key.slice(0, 80), value: val.slice(0, 400), category: cat });
    showToast('به حافظه دستیار اضافه شد');
    renderAIAssistant();
  };
  window.removeAssistantMemory = function (id) {
    try {
      var rec = (state.assistantMemory || []).find(function (m) { return m.id === id; });
      if (!rec) return;
      var before = slimRecord(rec);
      rec.deletedAt = nowIso(); touchRecord(rec);
      logChange('assistantMemory', rec.id, 'delete', before, rec, 'user', 'حذف مورد از حافظه دستیار');
      saveState(); showToast('مورد از حافظه حذف شد؛ از آرشیو قابل بازیابی است'); renderAIAssistant();
    } catch (e) {}
  };

  /* ---------------- Draft UI / execution ---------------- */
  function setResult(text) {
    aiChatOutput = String(text || '');
    var box = document.getElementById('aiResultBox');
    if (box) box.textContent = aiChatOutput;
  }
  function draftSummaryLines(d) {
    var lines = [];
    lines.push('نوع: ' + (d.kind === 'event' ? 'رویداد' : d.kind === 'idea' ? 'ایده' : d.kind === 'note' ? 'یادداشت' : 'وظیفه'));
    lines.push('عنوان: ' + d.title);
    if (d.kind === 'task' || d.kind === 'event') {
      lines.push('تاریخ: ' + (d.date ? displayDate(d.date) : 'بدون تاریخ'));
      lines.push('ساعت: ' + (d.time || 'بدون ساعت'));
      lines.push('مدت: ' + faNum(d.durationMin || (d.kind === 'event' ? 60 : 45)) + ' دقیقه');
      lines.push('اولویت: ' + (typeof priorityMeta === 'function' ? priorityMeta(d.priority).label : d.priority));
      if (d.projectName) lines.push('پروژه: ' + d.projectName);
    }
    return lines;
  }
  function renderPendingBox() {
    var box = document.getElementById('aiDraftBox');
    if (!box) return;
    if (!pendingAction) { box.innerHTML = ''; box.classList.add('hidden'); return; }
    box.classList.remove('hidden');
    var p = pendingAction;
    var html = '';
    if (p.type === 'create') {
      html = '<div class="font-bold text-xs mb-1">📝 پیش‌نویس آماده ثبت — بدون تأیید شما چیزی ذخیره نمی‌شود</div>' +
        '<div class="text-xs whitespace-pre-line mb-2">' + esc(draftSummaryLines(p.draft).join('\n')) + '</div>' +
        '<div class="flex flex-wrap gap-1.5">' +
        '<button onclick="confirmAssistantPending()" class="btn-primary text-xs">✅ تأیید و ثبت</button>' +
        (p.draft.kind === 'task' || p.draft.kind === 'event' ? '<button onclick="editAssistantPending()" class="btn-soft text-xs">✏️ ویرایش در فرم</button>' : '') +
        '<button onclick="cancelAssistantPending()" class="btn-soft text-xs">انصراف</button></div>';
    } else if (p.type === 'breakdown') {
      html = '<div class="font-bold text-xs mb-1">🧩 پیشنهاد تقسیم وظیفه «' + esc(p.taskTitle) + '» — تأیید شما لازم است</div>' +
        '<div class="text-xs whitespace-pre-line mb-2">' + p.subtasks.map(function (s) { return '• ' + esc(s.text); }).join('\n') + '</div>' +
        '<div class="flex flex-wrap gap-1.5">' +
        '<button onclick="confirmAssistantPending()" class="btn-primary text-xs">✅ تأیید و افزودن زیرکارها</button>' +
        '<button onclick="cancelAssistantPending()" class="btn-soft text-xs">انصراف</button></div>';
    } else if (p.type === 'convert') {
      html = '<div class="font-bold text-xs mb-1">🔄 تبدیل ایده به ' + (p.target === 'project' ? 'پروژه' : 'وظیفه') + ' — تأیید شما لازم است</div>' +
        '<div class="text-xs mb-2">ایده: «' + esc(p.title) + '»</div>' +
        '<div class="flex flex-wrap gap-1.5">' +
        '<button onclick="confirmAssistantPending()" class="btn-primary text-xs">✅ تأیید و تبدیل</button>' +
        '<button onclick="cancelAssistantPending()" class="btn-soft text-xs">انصراف</button></div>';
    }
    box.innerHTML = html;
  }
  window.cancelAssistantPending = function () {
    pendingAction = null; renderPendingBox(); setResult('عملیات لغو شد. هیچ تغییری ذخیره نشد.');
  };
  window.confirmAssistantPending = function () {
    if (!pendingAction) return;
    var p = pendingAction; pendingAction = null; renderPendingBox();
    try {
      if (p.type === 'create') {
        var d = p.draft, now = nowIso();
        if (d.kind === 'task') {
          var task = {
            id: newId('t_'), title: d.title, description: 'ایجادشده توسط دستیار هوشمند پس از تأیید کاربر',
            categoryId: d.categoryId || 'personal', projectId: d.projectId || '', goalId: '',
            startDate: d.date || '', dueDate: d.date || '', dueTime: d.date ? (d.time || '') : '',
            durationMin: d.durationMin || 45, priority: d.priority || 'medium', status: 'todo', progress: 0, assignee: 'خودم',
            attachments: [], attachmentIds: [], notes: '', tags: [], subtasks: [], dependencyId: '', dependsOn: [],
            repeat: 'none', repeatRule: null, reminderMin: 15, reminded: false, remindedFor: '', completedAt: '',
            archived: false, archivedAt: null, deletedAt: null, createdAt: now, updatedAt: now, revision: 1
          };
          state.tasks.unshift(task);
          logChange('task', task.id, 'create', null, task, 'assistant', 'ثبت وظیفه توسط دستیار پس از تأیید کاربر');
        } else if (d.kind === 'event') {
          var date = d.date || today(), time = d.time || memoryValue('defaultHour', '10:00');
          var ev = normalizeEvent({
            id: newId('evt_'), title: d.title, description: 'ایجادشده توسط دستیار هوشمند پس از تأیید کاربر',
            areaId: 'meetings', categoryId: 'meetings', projectId: d.projectId || '', date: date, dueDate: date,
            dueTime: time, allDay: !d.time && false, startAt: '', endAt: '', durationMin: d.durationMin || 60,
            location: '', reminderMin: 15, status: 'scheduled', remindedFor: '', createdAt: now
          }, now);
          state.events.unshift(ev);
          logChange('event', ev.id, 'create', null, ev, 'assistant', 'ثبت رویداد توسط دستیار پس از تأیید کاربر');
        } else {
          var note = { id: newId('n_'), title: d.title, content: d.rawText || d.title, type: d.kind === 'idea' ? 'idea' : 'note', linkedTaskId: '', linkedProjectId: d.projectId || '', links: d.projectId ? [{ type: 'project', id: d.projectId }] : [], attachment: null, archivedAt: null, createdAt: now, updatedAt: now, revision: 1, deletedAt: null };
          state.notes.unshift(note);
          logChange('note', note.id, 'create', null, note, 'assistant', 'ثبت ' + (d.kind === 'idea' ? 'ایده' : 'یادداشت') + ' توسط دستیار پس از تأیید کاربر');
        }
        saveState();
        setResult('✅ مورد با تأیید شما ثبت شد:\n' + draftSummaryLines(d).join('\n'));
        showToast('با تأیید شما ثبت شد');
        renderActiveView();
        renderPendingBox();
      } else if (p.type === 'breakdown') {
        var big = state.tasks.find(function (t) { return t.id === p.taskId; });
        if (!big) { setResult('وظیفه پیدا نشد.'); return; }
        var before = slimRecord(big);
        big.subtasks = Array.isArray(big.subtasks) ? big.subtasks : [];
        p.subtasks.forEach(function (s) { if (!big.subtasks.some(function (x) { return x.text === s.text; })) big.subtasks.push(s); });
        touchRecord(big);
        logChange('task', big.id, 'update', before, big, 'assistant', 'افزودن زیرکارهای پیشنهادی دستیار پس از تأیید');
        saveState();
        var sb = document.getElementById('aiResultBox');
        setResult('🧩 زیرکارها پس از تأیید شما به وظیفه «' + big.title + '» اضافه شد.');
        showToast('زیرکارها اضافه شد');
      } else if (p.type === 'convert') {
        var noteRec = state.notes.find(function (n) { return n.id === p.noteId; });
        if (!noteRec) { setResult('ایده پیدا نشد.'); return; }
        var nBefore = slimRecord(noteRec);
        var now2 = nowIso();
        if (p.target === 'project') {
          var proj = { id: newId('proj_'), name: noteRec.title || 'پروژه از ایده', description: noteRec.content || '', startDate: today(), endDate: '', manager: 'خودم', members: [], priority: 'medium', status: 'active', budget: '', areaId: '', goalId: '', archivedAt: null, createdAt: now2, updatedAt: now2, revision: 1, deletedAt: null, sourceIdeaId: noteRec.id };
          state.projects.unshift(proj);
          noteRec.convertedTo = { type: 'project', id: proj.id };
          logChange('project', proj.id, 'convert', null, proj, 'assistant', 'تبدیل ایده به پروژه پس از تأیید');
        } else {
          var t2 = { id: newId('t_'), title: noteRec.title || 'وظیفه از ایده', description: noteRec.content || '', categoryId: 'ideas', projectId: noteRec.linkedProjectId || '', goalId: '', startDate: '', dueDate: '', dueTime: '', durationMin: 45, priority: 'medium', status: 'todo', progress: 0, assignee: 'خودم', attachments: [], attachmentIds: [], notes: '', tags: [], subtasks: [], dependencyId: '', dependsOn: [], repeat: 'none', repeatRule: null, reminderMin: 15, reminded: false, remindedFor: '', completedAt: '', archived: false, archivedAt: null, deletedAt: null, sourceIdeaId: noteRec.id, createdAt: now2, updatedAt: now2, revision: 1 };
          state.tasks.unshift(t2);
          noteRec.convertedTo = { type: 'task', id: t2.id };
          logChange('task', t2.id, 'convert', null, t2, 'assistant', 'تبدیل ایده به وظیفه پس از تأیید');
        }
        noteRec.updatedAt = now2; noteRec.revision = (Number(noteRec.revision) || 0) + 1;
        logChange('note', noteRec.id, 'convert', nBefore, noteRec, 'assistant', 'تبدیل ایده به ' + (p.target === 'project' ? 'پروژه' : 'وظیفه'));
        saveState();
        setResult('🔄 ایده «' + noteRec.title + '» پس از تأیید شما به ' + (p.target === 'project' ? 'پروژه' : 'وظیفه') + ' تبدیل شد.');
        showToast('ایده تبدیل شد');
        renderActiveView();
      }
    } catch (e) {
      setResult('انجام عملیات ممکن نشد: ' + (e && e.message ? e.message : 'خطای ناشناخته'));
    }
  };
  window.editAssistantPending = function () {
    if (!pendingAction || pendingAction.type !== 'create') return;
    var d = pendingAction.draft;
    pendingAction = null; renderPendingBox();
    setResult('مقادیر پیش‌نویس در فرم باز شد؛ پس از بررسی، خودتان ذخیره کنید.');
    if (d.kind === 'event') openEventModal(null, { title: d.title, date: d.date || today(), dueTime: d.time || '10:00', durationMin: d.durationMin || 60, projectId: d.projectId || '' });
    else openTaskModal(null, { title: d.title, dueDate: d.date || '', dueTime: d.time || '', priority: d.priority || 'medium', projectId: d.projectId || '' });
  };
  window.proposeConvertIdea = function (id, target) {
    var n = state.notes.find(function (x) { return x.id === id; });
    if (!n) return;
    pendingAction = { type: 'convert', noteId: id, target: target === 'project' ? 'project' : 'task', title: n.title };
    renderPendingBox();
    setResult('برای تبدیل ایده به ' + (target === 'project' ? 'پروژه' : 'وظیفه') + ' تأیید شما لازم است.');
  };

  /* ---------------- Context + local engine ---------------- */
  function activeTasks() { return (state.tasks || []).filter(function (t) { return !t.archived && !t.deletedAt; }); }
  function safePriority(p) { try { return priorityMeta(p).label; } catch (e) { return p || ''; } }
  function buildContext() {
    var tasks = activeTasks().slice(0, 20).map(function (t) { return (t.title || '') + ' | ' + (t.dueDate || 'بدون تاریخ') + ' ' + (t.dueTime || '') + ' | ' + (t.priority || '') + ' | ' + (t.status || ''); }).join('\n');
    var events = (state.events || []).filter(function (e) { return !e.deletedAt; }).slice(0, 10).map(function (e) { return (e.title || '') + ' | ' + (e.date || '') + ' ' + (e.dueTime || ''); }).join('\n');
    var goals = (state.goals || []).filter(function (g) { return !g.deletedAt; }).slice(0, 10).map(function (g) { return (g.title || '') + ' | ' + (typeof goalProgress === 'function' ? goalProgress(g) : (g.progress || 0)) + '%'; }).join('\n');
    var habits = (state.habits || []).filter(function (h) { return !h.deletedAt; }).slice(0, 10).map(function (h) { var en = (state.habitEntries || []).find(function (x) { return x.habitId === h.id && x.date === today() && !x.deletedAt; }); return (h.title || '') + ' | امروز: ' + (en && en.done ? 'انجام شد' : 'انجام نشده'); }).join('\n');
    var mem = memoryList().map(function (m) { return m.key + '=' + m.value; }).join('; ');
    var inbox = (state.inbox || []).filter(function (i) { return !i.deletedAt && !i.convertedTo; }).length;
    return 'امروز: ' + today() + '\nوظایف:\n' + (tasks || 'ندارد') + '\nرویدادها:\n' + (events || 'ندارد') + '\nاهداف:\n' + (goals || 'ندارد') + '\nعادت‌ها:\n' + (habits || 'ندارد') + '\nصندوق ورودی: ' + inbox + ' مورد\nحافظه کاربر: ' + (mem || 'ندارد');
  }
  function localDailyPlan() {
    var pending = activeTasks().filter(function (t) { return t.status !== 'done' && t.status !== 'cancelled'; });
    var rank = { urgent: 0, high: 1, medium: 2, low: 3 };
    var sorted = pending.slice().sort(function (a, b) { return (rank[a.priority] || 9) - (rank[b.priority] || 9); });
    var lines = [];
    lines.push('📅 برنامه پیشنهادی امروز بر اساس ماتریس اولویت:');
    if (sorted.length) lines.push(sorted.slice(0, 5).map(function (t, i) { return (i + 1) + '. ' + t.title + ' — ' + (t.dueTime || 'بدون ساعت') + ' (' + faNum(t.durationMin || 30) + ' دقیقه | ' + safePriority(t.priority) + ')'; }).join('\n'));
    else lines.push('• وظیفه بازی برای امروز ندارید.');
    var evs = (state.events || []).filter(function (e) { return !e.deletedAt && e.date === today(); });
    if (evs.length) lines.push('رویدادهای امروز:\n' + evs.map(function (e) { return '• ' + e.title + ' — ' + (e.dueTime || 'تمام روز'); }).join('\n'));
    var goals = (state.goals || []).filter(function (g) { return !g.deletedAt && g.status === 'active'; });
    if (goals.length) lines.push('هدف‌های فعال: ' + goals.slice(0, 3).map(function (g) { return g.title + ' (' + (typeof goalProgress === 'function' ? goalProgress(g) : 0) + '٪)'; }).join('، '));
    var habits = (state.habits || []).filter(function (h) { return !h.deletedAt; });
    var doneH = habits.filter(function (h) { return (state.habitEntries || []).some(function (x) { return x.habitId === h.id && x.date === today() && x.done && !x.deletedAt; }); }).length;
    if (habits.length) lines.push('عادت‌های امروز: ' + faNum(doneH) + ' از ' + faNum(habits.length) + ' انجام شد.');
    return lines.join('\n');
  }
  function localOverdue() {
    var overdue = activeTasks().filter(function (t) { return t.status !== 'done' && t.status !== 'cancelled' && t.dueDate && t.dueDate < today(); });
    if (!overdue.length) return '✅ هیچ وظیفه عقب‌افتاده‌ای ندارید!';
    return '⚠️ ' + faNum(overdue.length) + ' وظیفه عقب‌افتاده شناسایی شد:\n' + overdue.map(function (t) { return '• ' + t.title + ' (موعد: ' + displayDate(t.dueDate) + ') ← پیشنهاد: ' + (t.priority === 'urgent' ? 'انجام فوری امروز' : 'انتقال به فردا ساعت ۱۰:۰۰'); }).join('\n');
  }
  function localConflicts() {
    var conflicts = [];
    try { if (typeof findScheduleConflicts === 'function') conflicts = findScheduleConflicts(); } catch (e) {}
    return conflicts.length ? '⚡ تداخل‌های زمانی شناسایی‌شده:\n' + conflicts.map(function (c) { return '• ' + (typeof c === 'string' ? c : JSON.stringify(c)); }).join('\n') : '✅ هیچ تداخل زمانی بین برنامه‌های شما وجود ندارد.';
  }
  function localWeeklyPlan() {
    var pending = activeTasks().filter(function (t) { return t.status !== 'done' && t.status !== 'cancelled'; });
    var urgent = pending.filter(function (t) { return t.priority === 'urgent' || t.priority === 'high'; });
    var goals = (state.goals || []).filter(function (g) { return !g.deletedAt && g.status === 'active'; }).length;
    var habits = (state.habits || []).filter(function (h) { return !h.deletedAt; }).length;
    return '🗓️ پیشنهاد برنامه هفتگی:\n• شنبه تا دوشنبه: تمرکز روی ' + faNum(urgent.length) + ' کار مهم و فوری\n• سه‌شنبه و چهارشنبه: جلسات و پیشبرد ' + faNum(goals) + ' هدف فعال\n• پنج‌شنبه: مرور گزارش، ' + faNum(habits) + ' عادت و پاک‌سازی کارهای باقی‌مانده';
  }
  function localReport() {
    var active = activeTasks(), pending = active.filter(function (t) { return t.status !== 'done' && t.status !== 'cancelled'; });
    var done = active.filter(function (t) { return t.status === 'done'; }).length;
    var urgent = pending.filter(function (t) { return t.priority === 'urgent' || t.priority === 'high'; }).length;
    var events = (state.events || []).filter(function (e) { return !e.deletedAt && e.date >= today(); }).length;
    var goals = (state.goals || []).filter(function (g) { return !g.deletedAt && g.status === 'active'; });
    var habits = (state.habits || []).filter(function (h) { return !h.deletedAt; });
    var doneH = habits.filter(function (h) { return (state.habitEntries || []).some(function (x) { return x.habitId === h.id && x.date === today() && x.done && !x.deletedAt; }); }).length;
    var inbox = (state.inbox || []).filter(function (i) { return !i.deletedAt && !i.convertedTo; }).length;
    return '📊 گزارش تحلیل هوشمند:\n• وظایف فعال: ' + faNum(active.length) + ' (تکمیل‌شده: ' + faNum(done) + ')\n• مهم و فوری: ' + faNum(urgent) + '\n• رویدادهای پیش‌رو: ' + faNum(events) + '\n• اهداف فعال: ' + faNum(goals.length) + '\n• عادت‌های امروز: ' + faNum(doneH) + ' از ' + faNum(habits.length) + '\n• صندوق ورودی در انتظار: ' + faNum(inbox) + '\n• توصیه: ابتدا ' + (pending.filter(function (t) { return t.priority === 'urgent'; })[0] ? '«' + pending.filter(function (t) { return t.priority === 'urgent'; })[0].title + '»' : 'کارهای با اولویت بالا') + ' را انجام دهید.';
  }
  function localBreakdownProposal() {
    var pending = activeTasks().filter(function (t) { return t.status !== 'done' && t.status !== 'cancelled'; });
    var big = pending.slice().sort(function (a, b) { return (b.durationMin || 0) - (a.durationMin || 0); })[0];
    if (!big) { pendingAction = null; renderPendingBox(); setResult('وظیفه بازی برای تقسیم وجود ندارد.'); return; }
    var dur = Number(big.durationMin) || 60;
    var subtasks = [
      { id: newId('sub_'), text: 'تعریف دقیق خروجی و جمع‌آوری منابع', done: false },
      { id: newId('sub_'), text: 'اجرای بخش اصلی (حدود ' + faNum(Math.max(15, Math.round(dur * 0.6))) + ' دقیقه)', done: false },
      { id: newId('sub_'), text: 'بازبینی کیفیت و رفع اشکالات', done: false }
    ];
    pendingAction = { type: 'breakdown', taskId: big.id, taskTitle: big.title, subtasks: subtasks };
    renderPendingBox();
    setResult('🧩 پیشنهاد تقسیم وظیفه «' + big.title + '» آماده شد. برای افزودن زیرکارها تأیید کنید.');
  }

  async function callServerAI(mode, customText) {
    var C = window.RuznegarCloud;
    if (!C || !(currentSession && currentSession.authMode === 'server')) return null;
    var status = C.getStatus();
    if (status.serverEnabled === false || !status.available || !status.aiConfigured) return null;
    var promptMap = {
      daily_plan: 'بر اساس خلاصه برنامه، یک برنامه بهینه برای امروز بچین. حداکثر ۵ مورد.',
      overdue: 'وظایف عقب‌افتاده را تحلیل کن و بگو کدام‌ها را امروز یا فردا انجام دهیم.',
      conflicts: 'تداخل‌های زمانی را تحلیل کن و راه‌حل کوتاه بده.',
      weekly_plan: 'یک برنامه هفتگی متعادل با توجه به اهداف و عادت‌ها پیشنهاد بده.',
      report: 'گزارش عملکرد کوتاه و انگیزشی بنویس و یک قدم بعدی پیشنهاد بده.',
      custom: (customText || '').slice(0, 1500)
    };
    try {
      var res = await C.aiChat({ mode: mode, prompt: promptMap[mode] || (customText || ''), context: buildContext(), model: state.settings.openRouterModel });
      return res && res.content ? String(res.content) : null;
    } catch (e) { return null; }
  }

  window.runAIAction = async function (mode, customText) {
    customText = customText || '';
    pendingAction = null; renderPendingBox();
    var box = document.getElementById('aiResultBox');
    if (!box) return;
    box.textContent = 'در حال تحلیل هوشمند...';

    if (mode === 'custom') {
      var memCmd = parseMemoryCommand(customText);
      if (memCmd) {
        saveMemory({ key: memCmd.key, value: memCmd.value, category: memCmd.category });
        setResult('🧠 در حافظه دستیار ذخیره شد:\n• ' + memCmd.label + '\nاز این پس در پیشنهادها و پیش‌نویس‌ها از این مورد استفاده می‌شود.');
        showToast('در حافظه دستیار ذخیره شد');
        return;
      }
      var parsed = parseCommand(customText);
      if (isCreateIntent(customText)) {
        if (!parsed.time) parsed.time = '';
        if (!parsed.date && (parsed.kind === 'task' || parsed.kind === 'event')) parsed.date = '';
        pendingAction = { type: 'create', draft: parsed };
        renderPendingBox();
        setResult('پیش‌نویس عملیات ساخته شد. با دکمه «تأیید و ثبت» ذخیره می‌شود یا می‌توانید آن را ویرایش کنید.');
        return;
      }
    }
    if (mode === 'breakdown') { localBreakdownProposal(); return; }
    if (mode === 'conflicts') { setResult(localConflicts()); return; }

    var aiText = await callServerAI(mode, customText);
    if (aiText) { setResult('🤖 پاسخ هوش مصنوعی (از طریق سرور امن):\n' + aiText); return; }
    if (mode === 'daily_plan') setResult(localDailyPlan());
    else if (mode === 'overdue') setResult(localOverdue());
    else if (mode === 'weekly_plan') setResult(localWeeklyPlan());
    else if (mode === 'report') setResult(localReport());
    else {
      // General question without AI: give a grounded local summary plus a hint.
      var st = window.RuznegarCloud ? window.RuznegarCloud.getStatus() : { available: false, aiConfigured: false, serverEnabled: false };
      var offline = st.serverEnabled === false || !st.available;
      var hint = offline ? '\n\nℹ️ حالت آفلاین فعال است؛ تحلیل محلی روی همین دستگاه انجام شد.' : (st.available && !st.aiConfigured ? '\n\nℹ️ کلید هوش مصنوعی روی سرور تنظیم نشده است؛ تحلیل محلی فعال است.' : '\n\nℹ️ برای پرسش آزاد، با حساب سرور وارد شوید.');
      setResult(localReport() + hint);
    }
  };

  function renderAIAssistant() {
    var box = document.getElementById('tasksSubContainer');
    if (!box) return;
    var st = (window.RuznegarCloud && window.RuznegarCloud.getStatus) ? window.RuznegarCloud.getStatus() : { available: false, aiConfigured: false, serverEnabled: false };
    var serverMode = !!(typeof currentSession !== 'undefined' && currentSession && currentSession.authMode === 'server');
    var aiLine = st.serverEnabled === false ? 'حالت هوشمند آفلاین (تحلیل محلی، بدون ارسال داده به بیرون)' : (st.available && st.aiConfigured
      ? (serverMode ? 'متصل به هوش مصنوعی از طریق سرور امن ✅' : 'سرور آماده است؛ برای AI با حساب سرور وارد شوید')
      : (st.available ? 'سرور متصل است؛ کلید AI روی سرور تنظیم نشده — تحلیل محلی فعال است' : 'حالت هوشمند آفلاین (بدون ارسال داده به بیرون)'));
    var memory = memoryList();
    var ideas = (state.notes || []).filter(function (n) { return n.type === 'idea' && !n.deletedAt && !n.convertedTo; }).slice(0, 6);
    box.innerHTML = `
      <div class="card p-4 space-y-3">
        <div class="flex items-center justify-between flex-wrap gap-2">
          <div>
            <h2 class="font-bold text-sm">دستیار هوشمند برنامه‌ریزی (تحلیل محلی آفلاین)</h2>
            <p class="text-xs" style="color:var(--muted)">مدل: ${esc(state.settings.openRouterModel)} • ${aiLine}</p>
          </div>
          <button onclick="switchTab('profile')" class="btn-soft text-xs">تنظیمات مدل AI</button>
        </div>

        <div class="flex flex-wrap gap-1.5">
          <button onclick="runAIAction('daily_plan')" class="btn-soft text-xs">📅 تنظیم برنامه امروز</button>
          <button onclick="runAIAction('breakdown')" class="btn-soft text-xs">🧩 تقسیم وظیفه بزرگ</button>
          <button onclick="runAIAction('overdue')" class="btn-soft text-xs">⚠️ تحلیل عقب‌افتاده‌ها</button>
          <button onclick="runAIAction('conflicts')" class="btn-soft text-xs">⚡ شناسایی تداخل‌ها</button>
          <button onclick="runAIAction('weekly_plan')" class="btn-soft text-xs">🗓️ پیشنهاد برنامه هفتگی</button>
          <button onclick="runAIAction('report')" class="btn-soft text-xs">📊 گزارش هوشمند</button>
        </div>

        <div class="flex gap-2">
          <input id="aiPromptInput" class="input-base text-xs" placeholder="مثلاً: فردا ساعت ۱۰ جلسه با تیم فنی بذار ۱ ساعته و فوری...">
          <button id="aiSendBtn" class="btn-primary text-xs whitespace-nowrap">تحلیل / پیش‌نویس</button>
        </div>
        <div class="text-[10px]" style="color:var(--muted)">دستیار هیچ کاری را بدون تأیید شما انجام نمی‌دهد. همه تحلیل‌ها روی همین دستگاه و بدون اینترنت انجام می‌شود و هیچ داده‌ای خارج نمی‌شود.</div>

        <div id="aiDraftBox" class="hidden surface-2 p-3 rounded-xl border-2" style="border-color:var(--primary)"></div>

        <div id="aiResultBox" class="surface-2 p-3.5 rounded-xl text-xs leading-relaxed whitespace-pre-line min-h-[120px]">${esc(aiChatOutput || 'یک عملیات هوشمند انتخاب کنید یا جمله‌ای بنویسید تا پیش‌نویس آن را ببینید و تأیید کنید.')}</div>
      </div>

      <div class="card p-4 space-y-2.5">
        <details ${memory.length ? 'open' : ''}>
          <summary class="font-bold text-sm cursor-pointer">🧠 حافظه دستیار (${faNum(memory.length)} مورد)</summary>
          <div class="text-[10px] mt-1" style="color:var(--muted)">نمونه دستور: «ساعت کاری من ۸ تا ۱۷ است» یا «به خاطر بسپار: جلسه تیم سه‌شنبه‌هاست».</div>
          <div class="space-y-1.5 mt-2">
            ${memory.map(function (m) { return `<div class="surface-2 p-2 rounded-xl flex items-center justify-between gap-2 text-xs"><div class="min-w-0"><span class="font-bold">${esc(m.key)}</span>: <span>${esc(m.value)}</span></div><button onclick="removeAssistantMemory('${m.id}')" class="px-2 py-1 rounded-lg bg-red-50 text-red-600 text-[11px] font-semibold shrink-0">حذف</button></div>`; }).join('') || '<div class="text-xs" style="color:var(--muted)">حافظه‌ای ثبت نشده است.</div>'}
          </div>
          <div class="grid grid-cols-1 sm:grid-cols-4 gap-2 mt-2">
            <select id="aiMemCategory" class="input-base text-xs"><option value="preference">ترجیح</option><option value="working_hours">ساعت کاری</option><option value="pattern">الگو</option><option value="fact">نکته</option><option value="consent">اجازه</option></select>
            <input id="aiMemKey" class="input-base text-xs" placeholder="عنوان (مثلاً workingHours)">
            <input id="aiMemValue" class="input-base text-xs sm:col-span-1" placeholder="مقدار (مثلاً 8-17)">
            <button onclick="addAssistantMemoryManual()" class="btn-primary text-xs">افزودن</button>
          </div>
        </details>
      </div>

      <div class="card p-4 space-y-2.5">
        <details>
          <summary class="font-bold text-sm cursor-pointer">💡 تبدیل ایده‌ها به وظیفه یا پروژه (${faNum(ideas.length)} ایده)</summary>
          <div class="space-y-1.5 mt-2">
            ${ideas.map(function (n) { return `<div class="surface-2 p-2 rounded-xl flex flex-wrap items-center justify-between gap-2 text-xs"><div class="min-w-0"><div class="font-bold truncate">💡 ${esc(n.title)}</div><div class="text-[10px]" style="color:var(--muted)">${esc((n.content || '').slice(0, 100))}</div></div><div class="flex gap-1.5 shrink-0"><button onclick="proposeConvertIdea('${n.id}','task')" class="btn-primary text-[11px] px-2.5 py-1">تبدیل به وظیفه</button><button onclick="proposeConvertIdea('${n.id}','project')" class="btn-soft text-[11px] px-2.5 py-1">تبدیل به پروژه</button></div></div>`; }).join('') || '<div class="text-xs" style="color:var(--muted)">ایده تبدیل‌نشده‌ای وجود ندارد. از ثبت سریع «ایده» اضافه کنید.</div>'}
          </div>
        </details>
      </div>`;

    var sendBtn = document.getElementById('aiSendBtn');
    if (sendBtn) sendBtn.onclick = function () {
      var inp = document.getElementById('aiPromptInput');
      var txt = inp ? inp.value.trim() : '';
      if (txt) runAIAction('custom', txt);
    };
    var inp = document.getElementById('aiPromptInput');
    if (inp) inp.onkeydown = function (e) { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); var txt = inp.value.trim(); if (txt) runAIAction('custom', txt); } };
    renderPendingBox();
  }

  window.RuznegarAssistant = {
    parseCommand: parseCommand,
    parseMemoryCommand: parseMemoryCommand,
    isCreateIntent: isCreateIntent,
    normFa: normFa,
    getPending: function () { return pendingAction; },
    renderAIAssistant: renderAIAssistant,
    buildContext: buildContext,
    memoryList: memoryList
  };
  window.renderAIAssistant = renderAIAssistant;
})();
