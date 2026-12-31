/*
 * ROOZNEGAR — Advanced Multi-Theme Engine
 * ------------------------------------------------------------------
 * Vanilla JS engine (no dependencies, no eval) that manages every
 * visual token of the app through CSS variables on <html>.
 *
 * Public API (window.RuznegarTheme):
 *   THEMES, CATEGORIES, FONT_STACKS, COLOR_FIELDS, STATUS_FIELDS
 *   parseColor, toRgb, pickOnColor, mix
 *   defaultConfig, normalizeConfig, getAllThemes, getTheme, resolveTheme
 *   applyTheme, applyBootCache, selectTheme
 *   sanitizeTheme, exportConfig, importConfig
 *   createCustomTheme, removeCustomTheme, newCustomId
 *   effectiveMode, themeLabel, optionLabels
 *
 * The engine never stores secrets. Theme settings live inside
 * state.settings.themeConfig and are synced with the rest of the
 * user state; a tiny validated cache (ruznegar_theme_cache_v1) is
 * kept only to paint the right theme on the next launch before the
 * main script runs (no flash of the wrong theme).
 */
(function (global) {
  'use strict';

  var CACHE_KEY = 'ruznegar_theme_cache_v1';
  var CONFIG_VERSION = 1;
  var MAX_CUSTOM_THEMES = 40;
  var MAX_IMPORT_BYTES = 300000;

  var FONT_STACKS = {
    Vazirmatn: "'Vazirmatn', Tahoma, sans-serif",
    Sahel: "'Sahel', 'Vazirmatn', Tahoma, sans-serif",
    Shabnam: "'Shabnam', 'Vazirmatn', Tahoma, sans-serif",
    Samim: "'Samim', 'Vazirmatn', Tahoma, sans-serif",
    Tahoma: 'Tahoma, sans-serif',
    System: 'system-ui, sans-serif'
  };
  var FONT_LABELS = {
    Vazirmatn: 'وزیرمتن (فارسی مدرن)',
    Sahel: 'ساحل (فارسی نرم)',
    Shabnam: 'شبنم (فارسی خوانا)',
    Samim: 'صمیم (فارسی کلاسیک)',
    Tahoma: 'تاهوما',
    System: 'فونت سیستم'
  };

  var COLOR_FIELDS = [
    { key: 'primary', label: 'رنگ اصلی (Primary)' },
    { key: 'secondary', label: 'رنگ مکمل (Secondary)' },
    { key: 'accent', label: 'رنگ تأکیدی (Accent)' },
    { key: 'bg', label: 'پس‌زمینه' },
    { key: 'surface', label: 'رنگ کارت‌ها' },
    { key: 'surface2', label: 'کارت‌های فرعی' },
    { key: 'text', label: 'متن اصلی' },
    { key: 'muted', label: 'متن فرعی' },
    { key: 'border', label: 'خطوط و Border' },
    { key: 'button', label: 'رنگ دکمه‌ها' },
    { key: 'sidebar', label: 'رنگ منو' },
    { key: 'sidebarText', label: 'متن منو' }
  ];
  var STATUS_FIELDS = [
    { key: 'todo', label: 'انجام‌نشده' },
    { key: 'inProgress', label: 'در حال انجام' },
    { key: 'paused', label: 'متوقف‌شده' },
    { key: 'done', label: 'تکمیل‌شده' },
    { key: 'cancelled', label: 'لغوشده' },
    { key: 'overdue', label: 'عقب‌افتاده' }
  ];
  var COLOR_KEYS = COLOR_FIELDS.map(function (f) { return f.key; });
  var STATUS_KEYS = STATUS_FIELDS.map(function (f) { return f.key; });
  var CARD_STYLES = ['elevated', 'flat', 'outlined', 'glass'];
  var BUTTON_STYLES = ['rounded', 'pill', 'sharp'];
  var SIDEBAR_STYLES = ['solid', 'translucent', 'floating', 'minimal'];
  var GLASS_LEVELS = ['off', 'low', 'medium', 'high'];
  var GLASS_PRESETS = { low: { blur: 10, saturate: 130, alphaShift: 0.10 }, medium: { blur: 18, saturate: 160, alphaShift: 0 }, high: { blur: 28, saturate: 190, alphaShift: -0.10 } };
  var DENSITIES = ['compact', 'comfortable', 'spacious'];
  var ANIMATIONS = ['none', 'subtle', 'normal', 'rich'];
  var MODES = ['light', 'dark', 'system'];
  var CATEGORY_LABELS = { light: 'روشن', dark: 'تاریک', special: 'ویژه' };

  /* ------------------------------------------------------------------ */
  /* Color helpers                                                       */
  /* ------------------------------------------------------------------ */

  function clamp(n, min, max) { n = Number(n); if (!isFinite(n)) n = min; return Math.min(max, Math.max(min, n)); }

  function normalizeHex(value) {
    if (typeof value !== 'string') return null;
    var v = value.trim().replace(/^#/, '');
    if (/^[0-9a-fA-F]{3}$/.test(v)) v = v[0] + v[0] + v[1] + v[1] + v[2] + v[2];
    if (!/^[0-9a-fA-F]{6}$/.test(v)) return null;
    return '#' + v.toLowerCase();
  }

  function parseColor(value) {
    if (typeof value !== 'string') return null;
    var s = value.trim();
    var hex = normalizeHex(s);
    if (hex) return hex;
    var m = /^rgba?\(\s*(\d{1,3})\s*[, ]\s*(\d{1,3})\s*[, ]\s*(\d{1,3})(?:\s*[,/]\s*(0|1|0?\.\d+))?\s*\)$/i.exec(s);
    if (m) {
      var r = parseInt(m[1], 10), g = parseInt(m[2], 10), b = parseInt(m[3], 10);
      if (r > 255 || g > 255 || b > 255) return null;
      return '#' + [r, g, b].map(function (n) { return n.toString(16).padStart(2, '0'); }).join('');
    }
    return null;
  }

  function hexToRgb(hex) {
    var h = normalizeHex(hex);
    if (!h) return null;
    var n = parseInt(h.slice(1), 16);
    return { r: (n >> 16) & 255, g: (n >> 8) & 255, b: n & 255 };
  }

  function toRgb(value) {
    var rgb = hexToRgb(value);
    return rgb ? 'rgb(' + rgb.r + ', ' + rgb.g + ', ' + rgb.b + ')' : '';
  }

  function rgba(hex, alpha) {
    var rgb = hexToRgb(hex);
    if (!rgb) return 'rgba(0,0,0,0)';
    return 'rgba(' + rgb.r + ',' + rgb.g + ',' + rgb.b + ',' + (Math.round(clamp(alpha, 0, 1) * 1000) / 1000) + ')';
  }

  /** Mix color a toward color b. weightB = 0 → a, weightB = 1 → b. */
  function mix(a, b, weightB) {
    var x = hexToRgb(a), y = hexToRgb(b);
    if (!x || !y) return normalizeHex(a) || normalizeHex(b) || '#000000';
    var w = clamp(weightB, 0, 1);
    var ch = ['r', 'g', 'b'].map(function (k) { return Math.round(x[k] + (y[k] - x[k]) * w); });
    return '#' + ch.map(function (n) { return n.toString(16).padStart(2, '0'); }).join('');
  }

  function luminance(hex) {
    var rgb = hexToRgb(hex);
    if (!rgb) return 0;
    var ch = [rgb.r, rgb.g, rgb.b].map(function (v) { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); });
    return 0.2126 * ch[0] + 0.7152 * ch[1] + 0.0722 * ch[2];
  }

  function contrastRatio(a, b) {
    var la = luminance(a), lb = luminance(b);
    var hi = Math.max(la, lb), lo = Math.min(la, lb);
    return (hi + 0.05) / (lo + 0.05);
  }

  function pickOnColor(hex) {
    var bg = normalizeHex(hex) || '#ffffff';
    var dark = '#0b1220', light = '#ffffff';
    var cd = contrastRatio(bg, dark), cl = contrastRatio(bg, light);
    // Slightly prefer dark ink on bright colors for a softer look.
    return cd * 1.08 >= cl ? dark : light;
  }

  /* ------------------------------------------------------------------ */
  /* Theme definitions                                                    */
  /* ------------------------------------------------------------------ */

  function status(todo, inProgress, done, cancelled, overdue, paused) {
    return { todo: todo, inProgress: inProgress, done: done, cancelled: cancelled, overdue: overdue, paused: paused };
  }
  function chart(a, b, c, d, e, f) { return [a, b, c, d, e, f]; }

  function defineTheme(def) {
    var colors = def.colors;
    colors.chart = colors.chart || chart(colors.primary, colors.secondary, colors.accent, '#10b981', '#ec4899', '#8b5cf6');
    colors.status = colors.status || status('#64748b', colors.primary, '#16a34a', '#94a3b8', '#dc2626', '#d97706');
    colors.button = colors.button || colors.primary;
    colors.sidebar = colors.sidebar || colors.surface;
    colors.sidebarText = colors.sidebarText || colors.text;
    def.typography = Object.assign({ font: 'Vazirmatn', fontSize: 14, fontWeight: 400 }, def.typography || {});
    def.radius = Object.assign({ card: 18, control: 12 }, def.radius || {});
    def.shadows = Object.assign({ intensity: 0.55 }, def.shadows || {});
    def.components = Object.assign({ cardStyle: 'elevated', buttonStyle: 'rounded', sidebarStyle: 'solid' }, def.components || {});
    def.preview = { swatch: [colors.primary, colors.secondary, colors.accent, colors.bg, colors.surface] };
    def.legacy = !!def.legacy;
    return def;
  }

  var BUILTIN_LIST = [
    /* ---------------- Light themes ---------------- */
    defineTheme({
      id: 'modern-indigo', name: 'Modern Indigo', nameFa: 'ایندیگو مدرن', category: 'light', mode: 'light',
      description: 'آرام، مدرن و خوانا؛ ترکیب آبی-بنفش با پس‌زمینه روشن.',
      colors: {
        primary: '#4f46e5', secondary: '#6366f1', accent: '#f59e0b',
        bg: '#f5f6fb', surface: '#ffffff', surface2: '#eef0fa',
        text: '#1e1b4b', muted: '#5b5f7d', border: '#e0e3f3',
        button: '#4f46e5', sidebar: '#ffffff', sidebarText: '#3f3f66',
        chart: chart('#4f46e5', '#0ea5e9', '#f59e0b', '#10b981', '#ec4899', '#8b5cf6'),
        status: status('#64748b', '#4f46e5', '#16a34a', '#94a3b8', '#dc2626', '#d97706')
      }
    }),
    defineTheme({
      id: 'ocean-blue', name: 'Ocean Blue', nameFa: 'آبی اقیانوس', category: 'light', mode: 'light',
      description: 'آبی خنک و شفاف با تأکید فیروزه‌ای.',
      colors: {
        primary: '#0284c7', secondary: '#0ea5e9', accent: '#14b8a6',
        bg: '#f0f9ff', surface: '#ffffff', surface2: '#e0f2fe',
        text: '#0c2a3f', muted: '#4a6b82', border: '#c9e6f6',
        button: '#0284c7', sidebar: '#ffffff', sidebarText: '#2b4b60',
        chart: chart('#0284c7', '#14b8a6', '#f59e0b', '#6366f1', '#ec4899', '#22c55e')
      }
    }),
    defineTheme({
      id: 'emerald-green', name: 'Emerald Green', nameFa: 'سبز زمردی', category: 'light', mode: 'light',
      description: 'سبز تازه و متعادل برای تمرکز و آرامش.',
      colors: {
        primary: '#059669', secondary: '#10b981', accent: '#eab308',
        bg: '#f0fdf7', surface: '#ffffff', surface2: '#e2f8ee',
        text: '#063a2b', muted: '#4b6f61', border: '#c3ecd9',
        button: '#059669', sidebar: '#ffffff', sidebarText: '#275a49',
        chart: chart('#059669', '#0ea5e9', '#eab308', '#6366f1', '#f97316', '#14b8a6')
      }
    }),
    defineTheme({
      id: 'rose-pink', name: 'Rose Pink', nameFa: 'صورتی گلبهی', category: 'light', mode: 'light',
      description: 'صورتی لطیف و گرم با کنتراست مناسب.',
      colors: {
        primary: '#e11d48', secondary: '#f43f5e', accent: '#f59e0b',
        bg: '#fff5f7', surface: '#ffffff', surface2: '#ffe6eb',
        text: '#4c0519', muted: '#874056', border: '#fbd0da',
        button: '#e11d48', sidebar: '#ffffff', sidebarText: '#6b2438',
        chart: chart('#e11d48', '#8b5cf6', '#f59e0b', '#0ea5e9', '#10b981', '#fb7185')
      }
    }),
    defineTheme({
      id: 'lavender', name: 'Lavender', nameFa: 'یاسی روشن', category: 'light', mode: 'light',
      description: 'بنفش ملایم و رویایی با پس‌زمینه یاسی.',
      colors: {
        primary: '#7c3aed', secondary: '#a78bfa', accent: '#ec4899',
        bg: '#f5f3ff', surface: '#ffffff', surface2: '#ede9fe',
        text: '#2e1065', muted: '#6d5bb0', border: '#ddd6fe',
        button: '#7c3aed', sidebar: '#ffffff', sidebarText: '#4b3a80',
        chart: chart('#7c3aed', '#ec4899', '#0ea5e9', '#f59e0b', '#10b981', '#6366f1')
      }
    }),
    defineTheme({
      id: 'sunset-orange', name: 'Sunset Orange', nameFa: 'نارنجی غروب', category: 'light', mode: 'light',
      description: 'نارنجی گرم و انرژی‌بخش مثل غروب آفتاب.',
      colors: {
        primary: '#ea580c', secondary: '#fb923c', accent: '#e11d48',
        bg: '#fff8f1', surface: '#ffffff', surface2: '#ffead8',
        text: '#431407', muted: '#8a5340', border: '#fdd9bd',
        button: '#ea580c', sidebar: '#ffffff', sidebarText: '#74351f',
        chart: chart('#ea580c', '#f59e0b', '#e11d48', '#0ea5e9', '#10b981', '#8b5cf6')
      }
    }),
    defineTheme({
      id: 'minimal-gray', name: 'Minimal Gray', nameFa: 'خاکستری مینیمال', category: 'light', mode: 'light',
      description: 'خنثی، ساده و بدون حواس‌پرتی برای کارهای جدی.',
      colors: {
        primary: '#334155', secondary: '#64748b', accent: '#0ea5e9',
        bg: '#f4f5f7', surface: '#ffffff', surface2: '#eceef2',
        text: '#111827', muted: '#5f6b7a', border: '#dfe3e9',
        button: '#334155', sidebar: '#ffffff', sidebarText: '#334155',
        chart: chart('#334155', '#0ea5e9', '#f59e0b', '#10b981', '#8b5cf6', '#f43f5e')
      }
    }),
    defineTheme({
      id: 'cream-gold', name: 'Cream & Gold', nameFa: 'کرم و طلایی', category: 'light', mode: 'light',
      description: 'کاغذ کرم گرم با لهجه طلایی و سبز نفتی.',
      colors: {
        primary: '#a16207', secondary: '#ca8a04', accent: '#0f766e',
        bg: '#fbf6ea', surface: '#fffdf7', surface2: '#f5ecd8',
        text: '#3b2f1b', muted: '#7d6a4d', border: '#e8dcc2',
        button: '#a16207', sidebar: '#fffdf7', sidebarText: '#5a4626',
        chart: chart('#a16207', '#0f766e', '#b45309', '#4d7c0f', '#be123c', '#7c3aed')
      }
    }),

    /* ---------------- Dark themes ---------------- */
    defineTheme({
      id: 'midnight-indigo', name: 'Midnight Indigo', nameFa: 'نیمه‌شب ایندیگو', category: 'dark', mode: 'dark',
      description: 'شب آرام با بنفش-آبی درخشان و خوانایی بالا.',
      colors: {
        primary: '#a5b4fc', secondary: '#818cf8', accent: '#fbbf24',
        bg: '#0b1020', surface: '#151c33', surface2: '#10162a',
        text: '#eef2ff', muted: '#a3aed0', border: '#293356',
        button: '#5b5bd6', sidebar: '#10162a', sidebarText: '#c7d0ea',
        chart: chart('#818cf8', '#38bdf8', '#fbbf24', '#34d399', '#f472b6', '#c084fc'),
        status: status('#94a3b8', '#818cf8', '#34d399', '#64748b', '#f87171', '#fbbf24')
      }
    }),
    defineTheme({
      id: 'deep-ocean', name: 'Deep Ocean', nameFa: 'اقیانوس عمیق', category: 'dark', mode: 'dark',
      description: 'آبی عمیق دریا با موج‌های فیروزه‌ای.',
      colors: {
        primary: '#7dd3fc', secondary: '#22d3ee', accent: '#fbbf24',
        bg: '#071a26', surface: '#0d2735', surface2: '#0a202c',
        text: '#e6f6ff', muted: '#93b8c9', border: '#1e3f50',
        button: '#0369a1', sidebar: '#0a202c', sidebarText: '#b9d7e6',
        chart: chart('#38bdf8', '#22d3ee', '#fbbf24', '#34d399', '#a78bfa', '#fb7185'),
        status: status('#8aa6b5', '#38bdf8', '#34d399', '#5b7482', '#f87171', '#fbbf24')
      }
    }),
    defineTheme({
      id: 'dark-emerald', name: 'Dark Emerald', nameFa: 'زمردی تیره', category: 'dark', mode: 'dark',
      description: 'جنگل شبانه با سبز زمردی آرام.',
      colors: {
        primary: '#6ee7b7', secondary: '#34d399', accent: '#fbbf24',
        bg: '#06180f', surface: '#0d2a1d', surface2: '#0a2218',
        text: '#e7fbf1', muted: '#96bfae', border: '#1e4534',
        button: '#047857', sidebar: '#0a2218', sidebarText: '#bfe3d3',
        chart: chart('#34d399', '#38bdf8', '#fbbf24', '#a78bfa', '#fb7185', '#2dd4bf'),
        status: status('#8fb3a3', '#34d399', '#4ade80', '#5d7d70', '#f87171', '#fbbf24')
      }
    }),
    defineTheme({
      id: 'dark-violet', name: 'Dark Violet', nameFa: 'بنفش تیره', category: 'dark', mode: 'dark',
      description: 'بنفش سلطنتی در شب با تأکید صورتی.',
      colors: {
        primary: '#d8b4fe', secondary: '#c084fc', accent: '#f472b6',
        bg: '#120a24', surface: '#1e1338', surface2: '#180f2e',
        text: '#f5edff', muted: '#b6a2d6', border: '#38285f',
        button: '#7c3aed', sidebar: '#180f2e', sidebarText: '#d9c8f2',
        chart: chart('#c084fc', '#f472b6', '#38bdf8', '#fbbf24', '#34d399', '#818cf8'),
        status: status('#a797c4', '#c084fc', '#4ade80', '#6f6390', '#fb7185', '#fbbf24')
      }
    }),
    defineTheme({
      id: 'graphite', name: 'Graphite', nameFa: 'گرافیتی', category: 'dark', mode: 'dark',
      description: 'خاکستری حرفه‌ای و کم‌نور با آبی روشن.',
      colors: {
        primary: '#93c5fd', secondary: '#cbd5e1', accent: '#38bdf8',
        bg: '#111318', surface: '#1c1f26', surface2: '#16191f',
        text: '#f1f5f9', muted: '#9aa5b5', border: '#2d323c',
        button: '#475569', sidebar: '#16191f', sidebarText: '#cbd5e1',
        chart: chart('#93c5fd', '#38bdf8', '#fbbf24', '#34d399', '#f472b6', '#a78bfa'),
        status: status('#94a3b8', '#93c5fd', '#4ade80', '#64748b', '#f87171', '#fbbf24')
      }
    }),
    defineTheme({
      id: 'midnight-rose', name: 'Midnight Rose', nameFa: 'نیمه‌شب گلبهی', category: 'dark', mode: 'dark',
      description: 'شب گرم با گلبهی مخملی و طلایی.',
      colors: {
        primary: '#fda4af', secondary: '#fb7185', accent: '#fbbf24',
        bg: '#1a0b14', surface: '#2a1321', surface2: '#21101b',
        text: '#fff0f4', muted: '#cfa3b3', border: '#4a2436',
        button: '#be123c', sidebar: '#21101b', sidebarText: '#f2c6d3',
        chart: chart('#fb7185', '#fbbf24', '#a78bfa', '#38bdf8', '#34d399', '#fb923c'),
        status: status('#b08d9c', '#fb7185', '#4ade80', '#7d6070', '#f87171', '#fbbf24')
      }
    }),

    /* ---------------- Special themes ---------------- */
    defineTheme({
      id: 'amoled-black', name: 'AMOLED Black', nameFa: 'مشکی آمولد', category: 'special', mode: 'dark',
      description: 'پس‌زمینه کاملاً مشکی برای صرفه‌جویی در باتری نمایشگرهای AMOLED.',
      colors: {
        primary: '#a78bfa', secondary: '#818cf8', accent: '#22d3ee',
        bg: '#000000', surface: '#0a0a0a', surface2: '#050505',
        text: '#f5f5f5', muted: '#9ca3af', border: '#1f1f1f',
        button: '#6d28d9', sidebar: '#000000', sidebarText: '#d4d4d8',
        chart: chart('#a78bfa', '#22d3ee', '#fbbf24', '#34d399', '#f472b6', '#60a5fa'),
        status: status('#9ca3af', '#a78bfa', '#4ade80', '#6b7280', '#f87171', '#fbbf24')
      },
      radius: { card: 16, control: 12 },
      shadows: { intensity: 0.25 },
      components: { cardStyle: 'outlined', buttonStyle: 'rounded', sidebarStyle: 'minimal' }
    }),
    defineTheme({
      id: 'solarized', name: 'Solarized', nameFa: 'سالاریز', category: 'special', mode: 'light',
      description: 'پالت کلاسیک Solarized با کاغذ کرم و کنتراست چشم‌نواز.',
      colors: {
        primary: '#268bd2', secondary: '#2aa198', accent: '#cb4b16',
        bg: '#eee8d5', surface: '#fdf6e3', surface2: '#f4eedb',
        text: '#073642', muted: '#586e75', border: '#d9cfae',
        button: '#268bd2', sidebar: '#fdf6e3', sidebarText: '#073642',
        chart: chart('#268bd2', '#2aa198', '#cb4b16', '#859900', '#d33682', '#6c71c4'),
        status: status('#657b83', '#268bd2', '#859900', '#93a1a1', '#dc322f', '#b58900')
      }
    }),
    defineTheme({
      id: 'nord', name: 'Nord', nameFa: 'نورد', category: 'special', mode: 'dark',
      description: 'خاکستری‌های سرد شمالی با آبی یخی و آرامش بصری.',
      colors: {
        primary: '#88c0d0', secondary: '#81a1c1', accent: '#ebcb8b',
        bg: '#2e3440', surface: '#3b4252', surface2: '#333a48',
        text: '#eceff4', muted: '#a9b4c6', border: '#4c566a',
        button: '#5e81ac', sidebar: '#2e3440', sidebarText: '#d8dee9',
        chart: chart('#88c0d0', '#81a1c1', '#ebcb8b', '#a3be8c', '#b48ead', '#bf616a'),
        status: status('#9aa6ba', '#88c0d0', '#a3be8c', '#7b88a1', '#bf616a', '#ebcb8b')
      }
    }),
    defineTheme({
      id: 'dracula', name: 'Dracula', nameFa: 'دراکولا', category: 'special', mode: 'dark',
      description: 'تم تیره محبوب با بنفش، صورتی و سبز نئونی.',
      colors: {
        primary: '#bd93f9', secondary: '#8be9fd', accent: '#ffb86c',
        bg: '#282a36', surface: '#343746', surface2: '#2e303e',
        text: '#f8f8f2', muted: '#b8bcd0', border: '#4a4d61',
        button: '#7c5cd6', sidebar: '#21222c', sidebarText: '#d9daea',
        chart: chart('#bd93f9', '#8be9fd', '#ffb86c', '#50fa7b', '#ff79c6', '#f1fa8c'),
        status: status('#9aa0b5', '#bd93f9', '#50fa7b', '#6b7089', '#ff5555', '#ffb86c')
      }
    }),
    defineTheme({
      id: 'monochrome', name: 'Monochrome', nameFa: 'تک‌رنگ', category: 'special', mode: 'light',
      description: 'سیاه و سفید خالص برای تمرکز کامل روی محتوا.',
      colors: {
        primary: '#1f2937', secondary: '#4b5563', accent: '#111827',
        bg: '#f5f5f5', surface: '#ffffff', surface2: '#ececec',
        text: '#111111', muted: '#5c5c5c', border: '#d6d6d6',
        button: '#1f2937', sidebar: '#ffffff', sidebarText: '#333333',
        chart: chart('#1f2937', '#6b7280', '#9ca3af', '#374151', '#4b5563', '#111827'),
        status: status('#6b7280', '#374151', '#111827', '#9ca3af', '#000000', '#4b5563')
      },
      radius: { card: 14, control: 10 },
      shadows: { intensity: 0.35 }
    }),

    /* ---------------- Legacy themes kept for existing users ---------------- */
    defineTheme({
      id: 'light', name: 'Classic Light', nameFa: 'روشن کلاسیک', category: 'light', mode: 'light', legacy: true,
      description: 'تم پیش‌فرض نسخه‌های قبلی روزنگار.',
      colors: {
        primary: '#2563eb', secondary: '#60a5fa', accent: '#f59e0b',
        bg: '#f1f5f9', surface: '#ffffff', surface2: '#f8fafc',
        text: '#0f172a', muted: '#64748b', border: '#e2e8f0',
        button: '#2563eb', sidebar: '#ffffff', sidebarText: '#334155'
      }
    }),
    defineTheme({
      id: 'ocean', name: 'Classic Ocean', nameFa: 'اقیانوسی روشن', category: 'light', mode: 'light', legacy: true,
      description: 'نسخه قبلی تم اقیانوسی.',
      colors: {
        primary: '#0e7490', secondary: '#22d3ee', accent: '#f59e0b',
        bg: '#ecfeff', surface: '#ffffff', surface2: '#f0fdfa',
        text: '#0f172a', muted: '#475569', border: '#bae6fd',
        button: '#0e7490', sidebar: '#ffffff', sidebarText: '#334155'
      }
    }),
    defineTheme({
      id: 'emerald', name: 'Classic Emerald', nameFa: 'زمردی کلاسیک', category: 'light', mode: 'light', legacy: true,
      description: 'نسخه قبلی تم زمردی.',
      colors: {
        primary: '#059669', secondary: '#34d399', accent: '#f59e0b',
        bg: '#ecfdf5', surface: '#ffffff', surface2: '#f0fdf4',
        text: '#064e3b', muted: '#4b5563', border: '#bbf7d0',
        button: '#059669', sidebar: '#ffffff', sidebarText: '#275a49'
      }
    }),
    defineTheme({
      id: 'sunset', name: 'Classic Sunset', nameFa: 'غروب نارنجی', category: 'light', mode: 'light', legacy: true,
      description: 'نسخه قبلی تم غروب.',
      colors: {
        primary: '#ea580c', secondary: '#fb923c', accent: '#be123c',
        bg: '#fff7ed', surface: '#fffbf5', surface2: '#ffedd5',
        text: '#431407', muted: '#9a3412', border: '#fed7aa',
        button: '#ea580c', sidebar: '#fffbf5', sidebarText: '#74351f'
      }
    }),
    defineTheme({
      id: 'rose', name: 'Classic Rose', nameFa: 'گلبهی کلاسیک', category: 'light', mode: 'light', legacy: true,
      description: 'نسخه قبلی تم گلبهی.',
      colors: {
        primary: '#be123c', secondary: '#fb7185', accent: '#f59e0b',
        bg: '#fff1f2', surface: '#ffffff', surface2: '#ffe4e6',
        text: '#4c0519', muted: '#9f1239', border: '#fecdd3',
        button: '#be123c', sidebar: '#ffffff', sidebarText: '#6b2438'
      }
    }),
    defineTheme({
      id: 'sand', name: 'Classic Sand', nameFa: 'شنی گرم', category: 'light', mode: 'light', legacy: true,
      description: 'نسخه قبلی تم شنی.',
      colors: {
        primary: '#b45309', secondary: '#d97706', accent: '#0f766e',
        bg: '#f7f1e6', surface: '#fffdf8', surface2: '#f1e8d8',
        text: '#3b3020', muted: '#8a7860', border: '#e2d5bd',
        button: '#b45309', sidebar: '#fffdf8', sidebarText: '#5a4626'
      }
    }),
    defineTheme({
      id: 'dark', name: 'Classic Night', nameFa: 'تیره شب', category: 'dark', mode: 'dark', legacy: true,
      description: 'تم تیره نسخه‌های قبلی روزنگار.',
      colors: {
        primary: '#60a5fa', secondary: '#3b82f6', accent: '#fbbf24',
        bg: '#0b1120', surface: '#1e293b', surface2: '#0f172a',
        text: '#f8fafc', muted: '#94a3b8', border: '#334155',
        button: '#2563eb', sidebar: '#0f172a', sidebarText: '#cbd5e1',
        status: status('#94a3b8', '#60a5fa', '#4ade80', '#64748b', '#f87171', '#fbbf24')
      }
    }),
    defineTheme({
      id: 'midnight', name: 'Classic Midnight', nameFa: 'بنفش شبانه', category: 'dark', mode: 'dark', legacy: true,
      description: 'نسخه قبلی تم بنفش شبانه.',
      colors: {
        primary: '#a78bfa', secondary: '#8b5cf6', accent: '#f472b6',
        bg: '#140f24', surface: '#1f1738', surface2: '#17112b',
        text: '#f5f3ff', muted: '#a78bfa', border: '#3b2d66',
        button: '#7c3aed', sidebar: '#17112b', sidebarText: '#d9c8f2',
        status: status('#a797c4', '#a78bfa', '#4ade80', '#6f6390', '#fb7185', '#fbbf24')
      }
    }),
    defineTheme({
      id: 'royal', name: 'Classic Royal', nameFa: 'سرمه‌ای و طلایی', category: 'dark', mode: 'dark', legacy: true,
      description: 'نسخه قبلی تم سرمه‌ای و طلایی (شبانه).',
      colors: {
        primary: '#f59e0b', secondary: '#fbbf24', accent: '#38bdf8',
        bg: '#0b1226', surface: '#15203c', surface2: '#0f1830',
        text: '#f8fafc', muted: '#9fb0cf', border: '#283a63',
        button: '#b45309', sidebar: '#0f1830', sidebarText: '#d6e0f5',
        status: status('#94a3b8', '#fbbf24', '#4ade80', '#64748b', '#f87171', '#fb923c')
      }
    })
  ];

  var BUILTIN = {};
  BUILTIN_LIST.forEach(function (t) { BUILTIN[t.id] = t; });
  var DEFAULT_LIGHT = 'modern-indigo';
  var DEFAULT_DARK = 'midnight-indigo';

  function clone(obj) { return JSON.parse(JSON.stringify(obj)); }

  function cleanText(value, max) {
    return String(value == null ? '' : value)
      .replace(/[\u0000-\u001f\u007f<>`\\]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, max);
  }

  function newCustomId(seed) {
    var base = String(seed || 'theme').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 18) || 'theme';
    return 'custom-' + base + '-' + Date.now().toString(36) + Math.floor(Math.random() * 1296).toString(36);
  }

  function validId(id) { return typeof id === 'string' && /^[a-z0-9][a-z0-9-]{1,48}$/.test(id); }

  /* ------------------------------------------------------------------ */
  /* Config                                                              */
  /* ------------------------------------------------------------------ */

  function defaultConfig() {
    return {
      version: CONFIG_VERSION,
      mode: 'light',
      autoByClock: false,
      lightThemeId: DEFAULT_LIGHT,
      darkThemeId: DEFAULT_DARK,
      overrides: {},
      customThemes: [],
      appearance: { density: 'comfortable', animation: 'normal' },
      glass: { level: 'medium', tint: null, alpha: 0.72, badgeTint: null, badgeAlpha: 0.92 }
    };
  }

  function sanitizeColors(input, base) {
    var out = {};
    var src = input && typeof input === 'object' && !Array.isArray(input) ? input : {};
    COLOR_KEYS.forEach(function (key) {
      var v = parseColor(src[key]);
      out[key] = v || (base && base.colors ? base.colors[key] : null) || '#000000';
    });
    var baseChart = (base && base.colors && base.colors.chart) || ['#4f46e5', '#0ea5e9', '#f59e0b', '#10b981', '#ec4899', '#8b5cf6'];
    out.chart = [];
    for (var i = 0; i < 6; i++) {
      var cv = Array.isArray(src.chart) ? parseColor(src.chart[i]) : null;
      out.chart.push(cv || baseChart[i] || '#4f46e5');
    }
    var baseStatus = (base && base.colors && base.colors.status) || {};
    out.status = {};
    STATUS_KEYS.forEach(function (key) {
      var sv = src.status && typeof src.status === 'object' ? parseColor(src.status[key]) : null;
      out.status[key] = sv || parseColor(baseStatus[key]) || '#64748b';
    });
    return out;
  }

  function sanitizeTypography(input, base) {
    var src = input && typeof input === 'object' ? input : {};
    var baseT = (base && base.typography) || { font: 'Vazirmatn', fontSize: 14, fontWeight: 400 };
    var font = typeof src.font === 'string' && FONT_STACKS[src.font] ? src.font : baseT.font;
    var size = src.fontSize !== undefined && src.fontSize !== null && isFinite(Number(src.fontSize)) ? Math.round(clamp(Number(src.fontSize), 11, 22)) : baseT.fontSize;
    var weight = [400, 500, 600, 700].indexOf(Number(src.fontWeight)) !== -1 ? Number(src.fontWeight) : baseT.fontWeight;
    return { font: font, fontSize: size, fontWeight: weight };
  }

  function sanitizeRadius(input, base) {
    var src = input && typeof input === 'object' ? input : {};
    var baseR = (base && base.radius) || { card: 18, control: 12 };
    var card = src.card !== undefined && isFinite(Number(src.card)) ? Math.round(clamp(Number(src.card), 0, 32)) : baseR.card;
    var control = src.control !== undefined && isFinite(Number(src.control)) ? Math.round(clamp(Number(src.control), 0, 24)) : baseR.control;
    return { card: card, control: control };
  }

  function sanitizeShadows(input, base) {
    var src = input && typeof input === 'object' ? input : {};
    var baseS = (base && base.shadows) || { intensity: 0.55 };
    var intensity = src.intensity !== undefined && isFinite(Number(src.intensity)) ? clamp(Number(src.intensity), 0, 1) : baseS.intensity;
    return { intensity: Math.round(intensity * 100) / 100 };
  }

  function sanitizeComponents(input, base) {
    var src = input && typeof input === 'object' ? input : {};
    var baseC = (base && base.components) || { cardStyle: 'elevated', buttonStyle: 'rounded', sidebarStyle: 'solid' };
    return {
      cardStyle: CARD_STYLES.indexOf(src.cardStyle) !== -1 ? src.cardStyle : baseC.cardStyle,
      buttonStyle: BUTTON_STYLES.indexOf(src.buttonStyle) !== -1 ? src.buttonStyle : baseC.buttonStyle,
      sidebarStyle: SIDEBAR_STYLES.indexOf(src.sidebarStyle) !== -1 ? src.sidebarStyle : baseC.sidebarStyle
    };
  }

  /** Sanitize a complete theme object. Falls back to `base` for invalid fields. */
  function sanitizeTheme(input, base, opts) {
    opts = opts || {};
    if (!input || typeof input !== 'object' || Array.isArray(input)) return null;
    var b = base || BUILTIN[DEFAULT_LIGHT];
    var id = opts.requireCustomId ? (validId(input.id) && input.id.indexOf('custom-') === 0 ? input.id : newCustomId(input.name)) : (validId(input.id) ? input.id : null);
    if (!id) return null;
    if (!opts.requireCustomId && BUILTIN[id]) id = BUILTIN[id].id;
    var name = cleanText(input.name, 48) || b.name;
    var nameFa = cleanText(input.nameFa, 48) || '';
    var description = cleanText(input.description, 180) || b.description || '';
    var mode = input.mode === 'dark' ? 'dark' : (input.mode === 'light' ? 'light' : b.mode);
    var category = CATEGORY_LABELS[input.category] ? input.category : (mode === 'dark' ? 'dark' : 'light');
    if (opts.requireCustomId) category = mode === 'dark' ? 'dark' : 'light';
    var theme = {
      id: id, name: name, nameFa: nameFa, description: description,
      category: category, mode: mode,
      colors: sanitizeColors(input.colors, b),
      typography: sanitizeTypography(input.typography, b),
      radius: sanitizeRadius(input.radius, b),
      shadows: sanitizeShadows(input.shadows, b),
      components: sanitizeComponents(input.components, b),
      baseThemeId: opts.requireCustomId && validId(input.baseThemeId) ? input.baseThemeId : (b.id || ''),
      legacy: false,
      custom: true
    };
    theme.preview = { swatch: [theme.colors.primary, theme.colors.secondary, theme.colors.accent, theme.colors.bg, theme.colors.surface] };
    return theme;
  }

  function sanitizeOverride(input) {
    if (!input || typeof input !== 'object' || Array.isArray(input)) return null;
    var out = {};
    if (input.colors && typeof input.colors === 'object') {
      var colors = {};
      COLOR_KEYS.forEach(function (k) { var v = parseColor(input.colors[k]); if (v) colors[k] = v; });
      if (input.colors.chart && Array.isArray(input.colors.chart)) {
        var ch = [];
        for (var i = 0; i < 6; i++) { var cv = parseColor(input.colors.chart[i]); if (cv) ch.push(cv); }
        if (ch.length === 6) colors.chart = ch;
      }
      if (input.colors.status && typeof input.colors.status === 'object') {
        var st = {};
        STATUS_KEYS.forEach(function (k) { var sv = parseColor(input.colors.status[k]); if (sv) st[k] = sv; });
        if (Object.keys(st).length) colors.status = st;
      }
      if (Object.keys(colors).length) out.colors = colors;
    }
    if (input.typography && typeof input.typography === 'object') {
      var t = {};
      if (typeof input.typography.font === 'string' && FONT_STACKS[input.typography.font]) t.font = input.typography.font;
      if (input.typography.fontSize !== undefined && isFinite(Number(input.typography.fontSize))) t.fontSize = Math.round(clamp(Number(input.typography.fontSize), 11, 22));
      if ([400, 500, 600, 700].indexOf(Number(input.typography.fontWeight)) !== -1) t.fontWeight = Number(input.typography.fontWeight);
      if (Object.keys(t).length) out.typography = t;
    }
    if (input.radius && typeof input.radius === 'object') {
      var r = {};
      if (input.radius.card !== undefined && isFinite(Number(input.radius.card))) r.card = Math.round(clamp(Number(input.radius.card), 0, 32));
      if (input.radius.control !== undefined && isFinite(Number(input.radius.control))) r.control = Math.round(clamp(Number(input.radius.control), 0, 24));
      if (Object.keys(r).length) out.radius = r;
    }
    if (input.shadows && typeof input.shadows === 'object' && input.shadows.intensity !== undefined && isFinite(Number(input.shadows.intensity))) {
      out.shadows = { intensity: Math.round(clamp(Number(input.shadows.intensity), 0, 1) * 100) / 100 };
    }
    if (input.components && typeof input.components === 'object') {
      var c = {};
      if (CARD_STYLES.indexOf(input.components.cardStyle) !== -1) c.cardStyle = input.components.cardStyle;
      if (BUTTON_STYLES.indexOf(input.components.buttonStyle) !== -1) c.buttonStyle = input.components.buttonStyle;
      if (SIDEBAR_STYLES.indexOf(input.components.sidebarStyle) !== -1) c.sidebarStyle = input.components.sidebarStyle;
      if (Object.keys(c).length) out.components = c;
    }
    return Object.keys(out).length ? out : null;
  }

  function deepMergeOverride(target, patch) {
    var out = clone(target || {});
    if (patch.colors) {
      out.colors = out.colors || {};
      Object.keys(patch.colors).forEach(function (k) {
        if (k === 'status' && patch.colors.status) { out.colors.status = Object.assign({}, out.colors.status || {}, patch.colors.status); }
        else out.colors[k] = patch.colors[k];
      });
    }
    ['typography', 'radius', 'shadows', 'components'].forEach(function (group) {
      if (patch[group]) out[group] = Object.assign({}, out[group] || {}, patch[group]);
    });
    return out;
  }

  function normalizeConfig(input) {
    var def = defaultConfig();
    if (!input || typeof input !== 'object' || Array.isArray(input)) return def;
    var cfg = def;
    cfg.mode = MODES.indexOf(input.mode) !== -1 ? input.mode : def.mode;
    cfg.autoByClock = !!input.autoByClock;

    if (Array.isArray(input.customThemes)) {
      var seen = {};
      input.customThemes.slice(0, MAX_CUSTOM_THEMES * 2).forEach(function (raw) {
        if (cfg.customThemes.length >= MAX_CUSTOM_THEMES) return;
        if (!raw || typeof raw !== 'object') return;
        var rawId = validId(raw.id) && raw.id.indexOf('custom-') === 0 ? raw.id : newCustomId(raw.name);
        if (seen[rawId] || BUILTIN[rawId]) return;
        var base = BUILTIN[raw.baseThemeId] || BUILTIN[DEFAULT_LIGHT];
        var clean = sanitizeTheme(Object.assign({}, raw, { id: rawId }), base, { requireCustomId: true });
        if (!clean) return;
        seen[rawId] = true;
        cfg.customThemes.push(clean);
      });
    }

    function allThemes() { return BUILTIN_LIST.concat(cfg.customThemes); }
    function themeExists(id, mode) {
      if (typeof id !== 'string') return false;
      var list = allThemes();
      for (var i = 0; i < list.length; i++) {
        if (list[i].id === id && (!mode || list[i].mode === mode)) return true;
      }
      return false;
    }
    var lightFallback = themeExists(input.lightThemeId, 'light') ? input.lightThemeId : (themeExists(input.lightThemeId) ? input.lightThemeId : DEFAULT_LIGHT);
    var darkFallback = themeExists(input.darkThemeId, 'dark') ? input.darkThemeId : (themeExists(input.darkThemeId) ? input.darkThemeId : DEFAULT_DARK);
    // Enforce the slot's effective mode so theme resolution stays predictable.
    cfg.lightThemeId = themeExists(lightFallback, 'light') ? lightFallback : DEFAULT_LIGHT;
    cfg.darkThemeId = themeExists(darkFallback, 'dark') ? darkFallback : DEFAULT_DARK;

    if (input.overrides && typeof input.overrides === 'object' && !Array.isArray(input.overrides)) {
      Object.keys(input.overrides).slice(0, MAX_CUSTOM_THEMES + BUILTIN_LIST.length).forEach(function (id) {
        if (!themeExists(id) || id.indexOf('custom-') === 0) return;
        if (!Object.prototype.hasOwnProperty.call(input.overrides, id)) return;
        var clean = sanitizeOverride(input.overrides[id]);
        if (clean) cfg.overrides[id] = clean;
      });
    }

    if (input.appearance && typeof input.appearance === 'object') {
      cfg.appearance.density = DENSITIES.indexOf(input.appearance.density) !== -1 ? input.appearance.density : def.appearance.density;
      cfg.appearance.animation = ANIMATIONS.indexOf(input.appearance.animation) !== -1 ? input.appearance.animation : def.appearance.animation;
    }
    if (input.glass && typeof input.glass === 'object' && !Array.isArray(input.glass)) {
      var g = input.glass;
      cfg.glass.level = GLASS_LEVELS.indexOf(g.level) !== -1 ? g.level : def.glass.level;
      cfg.glass.tint = parseColor(g.tint) || null;
      cfg.glass.badgeTint = parseColor(g.badgeTint) || null;
      if (g.alpha !== undefined && g.alpha !== null && isFinite(Number(g.alpha))) cfg.glass.alpha = Math.round(clamp(Number(g.alpha), 0.30, 0.96) * 100) / 100;
      if (g.badgeAlpha !== undefined && g.badgeAlpha !== null && isFinite(Number(g.badgeAlpha))) cfg.glass.badgeAlpha = Math.round(clamp(Number(g.badgeAlpha), 0.35, 1) * 100) / 100;
    }
    return cfg;
  }

  /* ------------------------------------------------------------------ */
  /* Lookup / resolution                                                 */
  /* ------------------------------------------------------------------ */

  function getAllThemes(config) {
    var custom = config && Array.isArray(config.customThemes) && config.customThemes.length
      ? normalizeConfig(config).customThemes
      : [];
    return BUILTIN_LIST.concat(custom);
  }

  function customThemesOf(config) {
    if (!config || !Array.isArray(config.customThemes)) return [];
    return config.customThemes;
  }

  /** Raw (un-overridden) theme by id, from built-ins + config.customThemes. */
  function getTheme(id, config) {
    if (typeof id !== 'string') return null;
    if (BUILTIN[id]) return BUILTIN[id];
    var custom = customThemesOf(config);
    for (var i = 0; i < custom.length; i++) if (custom[i] && custom[i].id === id) return custom[i];
    return null;
  }

  /** Apply the per-theme user override over the base theme. */
  function mergedTheme(id, config) {
    var base = getTheme(id, config);
    if (!base) return null;
    var ov = config && config.overrides ? config.overrides[id] : null;
    if (!ov) return base;
    var out = clone(base);
    out.colors = Object.assign({}, base.colors, ov.colors || {});
    if (ov.colors && ov.colors.chart) out.colors.chart = ov.colors.chart.slice();
    if (ov.colors && ov.colors.status) out.colors.status = Object.assign({}, base.colors.status, ov.colors.status);
    ['typography', 'radius', 'shadows', 'components'].forEach(function (g) { if (ov[g]) out[g] = Object.assign({}, base[g], ov[g]); });
    out.preview = { swatch: [out.colors.primary, out.colors.secondary, out.colors.accent, out.colors.bg, out.colors.surface] };
    return out;
  }

  function effectiveMode(config, now) {
    if (!config) return 'light';
    if (config.autoByClock) {
      var h = (now && typeof now.getHours === 'function' ? now : new Date()).getHours();
      return (h >= 7 && h < 19) ? 'light' : 'dark';
    }
    if (config.mode === 'system') {
      try {
        if (global.matchMedia && global.matchMedia('(prefers-color-scheme: dark)').matches) return 'dark';
      } catch (e) {}
      return 'light';
    }
    return config.mode === 'dark' ? 'dark' : 'light';
  }

  function resolveTheme(config, now) {
    var cfg = config && typeof config === 'object' ? config : defaultConfig();
    var mode = effectiveMode(cfg, now);
    var wantedId = mode === 'dark' ? cfg.darkThemeId : cfg.lightThemeId;
    var theme = mergedTheme(wantedId, cfg);
    if (!theme) {
      theme = BUILTIN[mode === 'dark' ? DEFAULT_DARK : DEFAULT_LIGHT];
      wantedId = theme.id;
    }
    return { themeId: wantedId, theme: theme, mode: mode, raw: getTheme(wantedId, cfg) || theme };
  }

  /** Pick a theme for the matching slot; in light/dark mode it also switches mode. */
  function selectTheme(config, themeId) {
    var cfg = normalizeConfig(config);
    var theme = getTheme(themeId, cfg);
    if (!theme) return cfg;
    var slot = theme.mode === 'dark' ? 'darkThemeId' : 'lightThemeId';
    cfg[slot] = theme.id;
    if (!cfg.autoByClock && cfg.mode !== 'system') cfg.mode = theme.mode;
    return cfg;
  }

  function createCustomTheme(config, baseThemeId) {
    var cfg = normalizeConfig(config);
    var base = mergedTheme(baseThemeId, cfg) || mergedTheme(resolveTheme(cfg).themeId, cfg);
    var id = newCustomId(base.name);
    var custom = sanitizeTheme({
      id: id,
      name: base.name + ' (کپی)',
      nameFa: base.nameFa ? base.nameFa + ' (کپی)' : 'تم اختصاصی',
      description: 'تم اختصاصی ساخته‌شده از ' + base.name,
      mode: base.mode,
      category: base.mode === 'dark' ? 'dark' : 'light',
      colors: base.colors,
      typography: base.typography,
      radius: base.radius,
      shadows: base.shadows,
      components: base.components,
      baseThemeId: base.id
    }, base, { requireCustomId: true });
    cfg.customThemes.push(custom);
    cfg.customThemes = normalizeConfig(cfg).customThemes;
    cfg[base.mode === 'dark' ? 'darkThemeId' : 'lightThemeId'] = custom.id;
    if (!cfg.autoByClock && cfg.mode !== 'system') cfg.mode = base.mode;
    return { config: cfg, theme: custom };
  }

  function removeCustomTheme(config, themeId) {
    var cfg = normalizeConfig(config);
    if (typeof themeId !== 'string' || themeId.indexOf('custom-') !== 0) return cfg;
    cfg.customThemes = cfg.customThemes.filter(function (t) { return t.id !== themeId; });
    if (cfg.lightThemeId === themeId) cfg.lightThemeId = DEFAULT_LIGHT;
    if (cfg.darkThemeId === themeId) cfg.darkThemeId = DEFAULT_DARK;
    delete cfg.overrides[themeId];
    return cfg;
  }

  /* ------------------------------------------------------------------ */
  /* CSS variables                                                       */
  /* ------------------------------------------------------------------ */

  var VAR_NAMES = [
    '--primary', '--primary-soft', '--primary-strong', '--on-primary',
    '--secondary', '--secondary-soft', '--on-secondary',
    '--accent', '--accent-soft', '--on-accent',
    '--bg', '--surface', '--surface-2', '--surface-glass', '--surface-glass-2', '--border-glass',
    '--glass-blur', '--glass-saturate', '--glass-highlight', '--glass-edge', '--glass-shadow',
    '--badge-bg', '--badge-text', '--badge-ring',
    '--ambient-1', '--ambient-2', '--ambient-3',
    '--text', '--muted', '--border', '--border-strong',
    '--button', '--button-text', '--button-hover',
    '--sidebar', '--sidebar-text',
    '--chart-1', '--chart-2', '--chart-3', '--chart-4', '--chart-5', '--chart-6', '--chart-planned',
    '--status-todo', '--status-in-progress', '--status-done', '--status-cancelled', '--status-overdue', '--status-paused',
    '--hero-from', '--hero-to', '--hero-bg', '--hero-bg-2', '--hero-border', '--hero-muted', '--hero-pill-bg', '--hero-chip-bg', '--hero-chip-border', '--hero-row-bg',
    '--font-family', '--font-size', '--font-weight',
    '--radius-card', '--radius-control', '--radius-btn',
    '--shadow-card', '--shadow-soft', '--shadow-strong',
    '--anim-duration'
  ];

  function computeVars(theme, config, mode) {
    var c = theme.colors;
    var dark = mode === 'dark';
    var intensity = clamp(theme.shadows.intensity, 0, 1);
    var cardStyle = theme.components.cardStyle;
    var buttonStyle = theme.components.buttonStyle;
    var baseRadius = theme.radius.control;
    var buttonRadius = buttonStyle === 'pill' ? 999 : (buttonStyle === 'sharp' ? Math.min(baseRadius, 4) : baseRadius);
    var shadowRgb = dark ? '0,0,0' : '15,23,42';
    var anim = { none: '0s', subtle: '0.14s', normal: '0.22s', rich: '0.38s' }[(config.appearance && config.appearance.animation) || 'normal'] || '0.22s';
    var glassCfg = (config && config.glass) || { level: 'medium', tint: null, alpha: 0.72, badgeTint: null, badgeAlpha: 0.92 };
    var glassLevel = GLASS_LEVELS.indexOf(glassCfg.level) !== -1 ? glassCfg.level : 'medium';
    var gp = GLASS_PRESETS[glassLevel] || GLASS_PRESETS.medium;
    var glassOn = glassLevel !== 'off';
    var glassBaseAlpha = clamp(Number(glassCfg.alpha) || 0.72, 0.30, 0.96);
    var glassAlpha = clamp(glassBaseAlpha + (glassOn ? gp.alphaShift : 0) + (dark ? 0.06 : 0), 0.28, 0.97);
    var glassBase = glassCfg.tint || c.surface;
    var glassBase2 = glassCfg.tint ? mix(glassCfg.tint, c.surface2, 0.40) : c.surface2;
    var badgeBase = glassCfg.badgeTint || c.primary;
    var badgeAlpha = clamp(Number(glassCfg.badgeAlpha) || 0.92, 0.35, 1);
    var badgeBlend = mix(badgeBase, c.surface, 1 - badgeAlpha);

    function shadow(alpha) {
      if (intensity <= 0.01) return 'none';
      var a = Math.round((0.02 + alpha * intensity) * 1000) / 1000;
      return '0 8px 26px rgba(' + shadowRgb + ',' + a + ')';
    }

    var vars = {
      '--primary': c.primary,
      '--primary-soft': rgba(c.primary, dark ? 0.20 : 0.11),
      '--primary-strong': mix(c.primary, c.text, dark ? 0.28 : 0.12),
      '--on-primary': pickOnColor(c.primary),
      '--secondary': c.secondary,
      '--secondary-soft': rgba(c.secondary, dark ? 0.20 : 0.12),
      '--on-secondary': pickOnColor(c.secondary),
      '--accent': c.accent,
      '--accent-soft': rgba(c.accent, dark ? 0.20 : 0.14),
      '--on-accent': pickOnColor(c.accent),
      '--bg': c.bg,
      '--surface': c.surface,
      '--surface-2': c.surface2,
      '--surface-glass': glassOn ? rgba(glassBase, glassAlpha) : c.surface,
      '--surface-glass-2': glassOn ? rgba(glassBase2, clamp(glassAlpha - 0.06, 0.22, 0.98)) : c.surface2,
      '--border-glass': rgba(glassCfg.tint ? mix(c.border, glassCfg.tint, 0.25) : c.border, 0.80),
      '--glass-blur': gp.blur + 'px',
      '--glass-saturate': gp.saturate + '%',
      '--glass-highlight': dark ? 'rgba(255,255,255,0.12)' : 'rgba(255,255,255,0.60)',
      '--glass-edge': dark ? 'rgba(255,255,255,0.09)' : 'rgba(255,255,255,0.55)',
      '--glass-shadow': shadow(0.09),
      '--badge-bg': rgba(badgeBase, badgeAlpha),
      '--badge-text': pickOnColor(badgeBlend),
      '--badge-ring': rgba(badgeBase, clamp(badgeAlpha + 0.06, 0, 1)),
      '--ambient-1': rgba(c.primary, dark ? 0.30 : 0.18),
      '--ambient-2': rgba(c.accent, dark ? 0.16 : 0.11),
      '--ambient-3': rgba(c.secondary, dark ? 0.26 : 0.16),
      '--text': c.text,
      '--muted': c.muted,
      '--border': c.border,
      '--border-strong': mix(c.border, c.text, 0.22),
      '--button': c.button,
      '--button-text': pickOnColor(c.button),
      '--button-hover': mix(c.button, dark ? '#ffffff' : '#000000', 0.10),
      '--sidebar': c.sidebar,
      '--sidebar-text': c.sidebarText,
      '--chart-1': c.chart[0], '--chart-2': c.chart[1], '--chart-3': c.chart[2],
      '--chart-4': c.chart[3], '--chart-5': c.chart[4], '--chart-6': c.chart[5],
      '--chart-planned': c.chart[5],
      '--status-todo': c.status.todo,
      '--status-in-progress': c.status.inProgress,
      '--status-done': c.status.done,
      '--status-cancelled': c.status.cancelled,
      '--status-overdue': c.status.overdue,
      '--status-paused': c.status.paused,
      '--hero-from': c.primary,
      '--hero-to': c.surface,
      '--hero-bg': mix(c.surface, c.primary, dark ? 0.16 : 0.075),
      '--hero-bg-2': mix(c.surface, c.primary, dark ? 0.06 : 0.02),
      '--hero-border': mix(c.border, c.primary, dark ? 0.20 : 0.16),
      '--hero-muted': mix(c.muted, c.text, 0.20),
      '--hero-pill-bg': mix(c.surface, c.primary, dark ? 0.13 : 0.045),
      '--hero-chip-bg': rgba(c.primary, dark ? 0.18 : 0.09),
      '--hero-chip-border': rgba(c.primary, dark ? 0.32 : 0.20),
      '--hero-row-bg': rgba(c.primary, dark ? 0.14 : 0.055),
      '--font-family': FONT_STACKS[theme.typography.font] || FONT_STACKS.Vazirmatn,
      '--font-size': theme.typography.fontSize + 'px',
      '--font-weight': String(theme.typography.fontWeight),
      '--radius-card': theme.radius.card + 'px',
      '--radius-control': baseRadius + 'px',
      '--radius-btn': buttonRadius + 'px',
      '--shadow-card': cardStyle === 'flat' || cardStyle === 'outlined' ? 'none' : shadow(0.09),
      '--shadow-soft': shadow(0.055),
      '--shadow-strong': intensity <= 0.01 ? 'none' : '0 18px 44px rgba(' + shadowRgb + ',' + (Math.round((0.07 + 0.2 * intensity) * 1000) / 1000) + ')',
      '--anim-duration': anim
    };
    return vars;
  }

  var UNSAFE_CSS_VALUE = /[;{}<>\\]|url\s*\(|expression\s*\(|@import|javascript:/i;

  function applyDomVars(vars, attrs, meta) {
    var root = global.document && global.document.documentElement;
    if (!root) return;
    Object.keys(vars).forEach(function (key) {
      if (VAR_NAMES.indexOf(key) === -1) return;
      var val = String(vars[key]);
      if (val.length > 200 || UNSAFE_CSS_VALUE.test(val)) return;
      try { root.style.setProperty(key, val); } catch (e) {}
    });
    if (attrs) {
      Object.keys(attrs).forEach(function (k) {
        if (typeof attrs[k] === 'string' && /^[a-z0-9-]{1,24}$/.test(attrs[k])) root.setAttribute(k, attrs[k]);
      });
    }
    if (meta) {
      if (meta.themeId && validId(meta.themeId)) root.setAttribute('data-theme', meta.themeId);
      if (meta.mode) root.setAttribute('data-mode', meta.mode);
    }
    try {
      root.style.colorScheme = meta && meta.mode === 'dark' ? 'dark' : 'light';
      if (global.document.body) global.document.body.className = 'theme-' + (meta && meta.themeId ? meta.themeId : 'modern-indigo');
      var metaTag = global.document.querySelector && global.document.querySelector('meta[name="theme-color"]');
      if (metaTag && meta && meta.bg) metaTag.setAttribute('content', meta.bg);
    } catch (e) {}
  }

  function writeCache(vars, attrs, meta) {
    try {
      var safeVars = {};
      Object.keys(vars).forEach(function (k) {
        if (VAR_NAMES.indexOf(k) === -1) return;
        var v = String(vars[k]);
        if (v.length <= 200 && !UNSAFE_CSS_VALUE.test(v)) safeVars[k] = v;
      });
      global.localStorage.setItem(CACHE_KEY, JSON.stringify({ v: 1, vars: safeVars, attrs: attrs, meta: meta }));
    } catch (e) { /* storage may be full or blocked; theming still works in memory */ }
  }

  /**
   * Apply a config to the live document. Returns the resolved theme info.
   * Never throws: invalid input falls back to the default theme.
   */
  function applyTheme(config) {
    var cfg;
    try { cfg = normalizeConfig(config); } catch (e) { cfg = defaultConfig(); }
    var res = resolveTheme(cfg);
    try {
      var attrs = {
        'data-card-style': res.theme.components.cardStyle,
        'data-button-style': res.theme.components.buttonStyle,
        'data-sidebar-style': res.theme.components.sidebarStyle,
        'data-density': cfg.appearance.density,
        'data-animation': cfg.appearance.animation,
        'data-glass': (cfg.glass && GLASS_LEVELS.indexOf(cfg.glass.level) !== -1) ? cfg.glass.level : 'medium'
      };
      var vars = computeVars(res.theme, cfg, res.mode);
      applyDomVars(vars, attrs, { themeId: res.themeId, mode: res.mode, bg: res.theme.colors.bg });
      writeCache(vars, attrs, { themeId: res.themeId, mode: res.mode, bg: res.theme.colors.bg });
    } catch (e) { /* keep app usable even if DOM is not ready */ }
    return res;
  }

  /** Apply the last validated theme cache before first paint (prevents theme flash). */
  function applyBootCache() {
    try {
      var raw = global.localStorage.getItem(CACHE_KEY);
      if (!raw) return false;
      var obj = JSON.parse(raw);
      if (!obj || typeof obj !== 'object' || !obj.vars || typeof obj.vars !== 'object') return false;
      var vars = {};
      Object.keys(obj.vars).forEach(function (k) {
        if (VAR_NAMES.indexOf(k) === -1) return;
        var v = String(obj.vars[k]);
        if (v.length > 200 || UNSAFE_CSS_VALUE.test(v)) return;
        vars[k] = v;
      });
      var attrs = {};
      var allowedAttrs = { 'data-card-style': CARD_STYLES, 'data-button-style': BUTTON_STYLES, 'data-sidebar-style': SIDEBAR_STYLES, 'data-density': DENSITIES, 'data-animation': ANIMATIONS, 'data-glass': GLASS_LEVELS };
      Object.keys(allowedAttrs).forEach(function (k) {
        if (obj.attrs && allowedAttrs[k].indexOf(obj.attrs[k]) !== -1) attrs[k] = obj.attrs[k];
      });
      var mode = obj.meta && obj.meta.mode === 'dark' ? 'dark' : 'light';
      var themeId = obj.meta && validId(obj.meta.themeId) ? obj.meta.themeId : DEFAULT_LIGHT;
      var bg = obj.meta && parseColor(obj.meta.bg) ? parseColor(obj.meta.bg) : null;
      applyDomVars(vars, attrs, { themeId: themeId, mode: mode, bg: bg });
      return true;
    } catch (e) { return false; }
  }

  /* ------------------------------------------------------------------ */
  /* Export / import                                                     */
  /* ------------------------------------------------------------------ */

  function exportConfig(config) {
    return {
      app: 'ruznegar',
      kind: 'theme-settings',
      version: CONFIG_VERSION,
      exportedAt: new Date().toISOString(),
      config: normalizeConfig(config)
    };
  }

  function importConfig(text) {
    if (typeof text !== 'string' || !text.trim()) return { ok: false, error: 'فایل خالی است' };
    if (text.length > MAX_IMPORT_BYTES) return { ok: false, error: 'حجم فایل تنظیمات بیش از حد مجاز است' };
    var parsed;
    try { parsed = JSON.parse(text); } catch (e) { return { ok: false, error: 'ساختار JSON معتبر نیست' }; }
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return { ok: false, error: 'ساختار فایل معتبر نیست' };
    var raw = (parsed.kind === 'theme-settings' || parsed.kind === 'ruznegar-theme-settings') && parsed.config && typeof parsed.config === 'object' ? parsed.config : parsed;
    if (parsed.app && parsed.app !== 'ruznegar' && parsed.kind) return { ok: false, error: 'این فایل مربوط به برنامه دیگری است' };
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return { ok: false, error: 'ساختار فایل معتبر نیست' };
    var known = ['mode', 'autoByClock', 'lightThemeId', 'darkThemeId', 'overrides', 'customThemes', 'appearance'];
    if (!known.some(function (k) { return Object.prototype.hasOwnProperty.call(raw, k); })) {
      return { ok: false, error: 'فایل شامل تنظیمات تم نیست' };
    }
    var config;
    try { config = normalizeConfig(raw); } catch (e) { return { ok: false, error: 'تنظیمات فایل قابل خواندن نیست' }; }
    return { ok: true, config: config };
  }

  function themeLabel(theme) {
    if (!theme) return '';
    if (theme.nameFa && theme.nameFa !== theme.name) return theme.nameFa + ' — ' + theme.name;
    return theme.name || theme.nameFa || '';
  }

  /* ------------------------------------------------------------------ */
  /* Public API                                                          */
  /* ------------------------------------------------------------------ */

  global.RuznegarTheme = {
    VERSION: 1,
    CACHE_KEY: CACHE_KEY,
    THEMES: BUILTIN,
    THEME_LIST: BUILTIN_LIST,
    CATEGORIES: CATEGORY_LABELS,
    FONT_STACKS: FONT_STACKS,
    FONT_LABELS: FONT_LABELS,
    COLOR_FIELDS: COLOR_FIELDS,
    STATUS_FIELDS: STATUS_FIELDS,
    CARD_STYLES: CARD_STYLES,
    BUTTON_STYLES: BUTTON_STYLES,
    SIDEBAR_STYLES: SIDEBAR_STYLES,
    GLASS_LEVELS: GLASS_LEVELS,
    DENSITIES: DENSITIES,
    ANIMATIONS: ANIMATIONS,
    MODES: MODES,
    DEFAULT_LIGHT: DEFAULT_LIGHT,
    DEFAULT_DARK: DEFAULT_DARK,
    parseColor: parseColor,
    normalizeHex: normalizeHex,
    toRgb: toRgb,
    pickOnColor: pickOnColor,
    mix: mix,
    rgba: rgba,
    contrastRatio: contrastRatio,
    defaultConfig: defaultConfig,
    normalizeConfig: normalizeConfig,
    getAllThemes: getAllThemes,
    getTheme: getTheme,
    mergedTheme: mergedTheme,
    resolveTheme: resolveTheme,
    effectiveMode: effectiveMode,
    selectTheme: selectTheme,
    applyTheme: applyTheme,
    applyBootCache: applyBootCache,
    computeVars: computeVars,
    sanitizeTheme: sanitizeTheme,
    sanitizeOverride: sanitizeOverride,
    deepMergeOverride: deepMergeOverride,
    createCustomTheme: createCustomTheme,
    removeCustomTheme: removeCustomTheme,
    newCustomId: newCustomId,
    exportConfig: exportConfig,
    importConfig: importConfig,
    themeLabel: themeLabel,
    clone: clone
  };

  // Early boot: apply the validated cache as soon as this script loads (head).
  try { applyBootCache(); } catch (e) {}
})(typeof window !== 'undefined' ? window : this);
