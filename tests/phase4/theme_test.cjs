/* Focused regression test for the Advanced Multi-Theme Engine and Theme Studio. */
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const { createApp } = require('./harness.cjs');

const ROOT = path.resolve(__dirname, '..', '..', 'rooznegar');
const results = [];

async function test(name, fn) {
  try { await fn(); results.push(true); console.log('PASS:', name); }
  catch (e) { results.push(false); console.log('FAIL:', name, '-', e && e.message ? e.message : e); }
}

function copyStorage(app) {
  const seed = {};
  const ls = app.window.localStorage;
  for (let i = 0; i < ls.length; i++) { const k = ls.key(i); seed[k] = ls.getItem(k); }
  return seed;
}
const varOnRoot = (app, name) => app.document.documentElement.style.getPropertyValue(name).trim().toLowerCase();

(async () => {
  const app = await createApp();
  await app.sleep(700);

  await test('بارگذاری با موتور تم: ۲۸ تم، تم پیش‌فرض Modern Indigo و بدون خطا', async () => {
    assert.strictEqual(app.errors.length, 0, 'errors: ' + app.errors.join(' | '));
    const TE = app.get('window.RuznegarTheme');
    assert.ok(TE, 'engine loaded');
    const all = TE.getAllThemes();
    assert.strictEqual(all.length, 28);
    assert.strictEqual(all.filter(t => !t.legacy && t.category === 'light').length, 8);
    assert.strictEqual(all.filter(t => !t.legacy && t.category === 'dark').length, 6);
    assert.strictEqual(all.filter(t => t.category === 'special').length, 5);
    for (const id of ['modern-indigo', 'ocean-blue', 'emerald-green', 'rose-pink', 'lavender', 'sunset-orange', 'minimal-gray', 'cream-gold',
      'midnight-indigo', 'deep-ocean', 'dark-emerald', 'dark-violet', 'graphite', 'midnight-rose',
      'amoled-black', 'solarized', 'nord', 'dracula', 'monochrome', 'light', 'dark', 'royal']) {
      assert.ok(TE.getTheme(id), 'missing theme ' + id);
    }
    assert.strictEqual(app.document.documentElement.getAttribute('data-theme'), 'modern-indigo');
    assert.strictEqual(varOnRoot(app, '--primary'), '#4f46e5');
    assert.ok(app.document.documentElement.getAttribute('data-card-style'));
  });

  await test('کارت صفحه اول: پس‌زمینه ملایم نزدیک به رنگ کارت و بدون گرادیان تند', async () => {
    const css = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
    const heroRule = /\.hero-today\s*\{([^}]*)\}/.exec(css);
    assert.ok(heroRule, 'hero rule exists');
    assert.ok(heroRule[1].includes('var(--hero-bg)'), 'hero uses token background');
    assert.ok(!/0f172a/.test(heroRule[1]), 'no hardcoded dark hero gradient');
    assert.ok(heroRule[1].includes('color: var(--text)'), 'hero uses main text token');
    const TE = app.get('window.RuznegarTheme');
    const toRgb = (hex) => { const n = parseInt(String(hex).replace('#', ''), 16); return { r: (n >> 16) & 255, g: (n >> 8) & 255, b: n & 255 }; };
    const surface = TE.parseColor(varOnRoot(app, '--surface'));
    const heroBg = TE.parseColor(varOnRoot(app, '--hero-bg'));
    assert.ok(surface && heroBg, 'tokens applied');
    const a = toRgb(surface), b = toRgb(heroBg);
    const diff = Math.max(Math.abs(a.r - b.r), Math.abs(a.g - b.g), Math.abs(a.b - b.b));
    assert.ok(diff <= 24, 'hero background too far from surface: ' + diff);
    assert.ok(app.document.querySelector('.hero-today'), 'hero rendered');
  });

  await test('Theme Studio باز می‌شود و گالری همه تم‌ها را نشان می‌دهد', async () => {
    await app.run('openThemeStudio()');
    assert.ok(app.document.getElementById('mainView').textContent.includes('استودیوی تم'));
    assert.strictEqual(app.document.querySelectorAll('.ts-theme-card').length, 28);
    assert.ok(app.document.getElementById('tsCompareCurrent'));
    assert.ok(app.document.querySelectorAll('input[data-ts-color]').length >= 36);
  });

  await test('پیش‌نمایش زنده: انتخاب Dracula همه توکن‌ها را بدون رفرش عوض می‌کند', async () => {
    await app.run('tsPickTheme("dracula")');
    assert.strictEqual(app.document.documentElement.getAttribute('data-theme'), 'dracula');
    assert.strictEqual(app.document.documentElement.getAttribute('data-mode'), 'dark');
    assert.strictEqual(varOnRoot(app, '--primary'), '#bd93f9');
    assert.strictEqual(varOnRoot(app, '--bg'), '#282a36');
    assert.strictEqual(app.get('state.settings.theme'), 'modern-indigo', 'not saved before apply');
  });

  await test('اعمال تم Dracula ذخیره می‌شود و پس از بارگذاری مجدد می‌ماند', async () => {
    app.document.querySelector('[data-ts-action="apply"]').click();
    assert.strictEqual(app.get('state.settings.theme'), 'dracula');
    assert.strictEqual(app.get('state.settings.themeConfig.mode'), 'dark');
    assert.strictEqual(app.get('state.settings.themeConfig.darkThemeId'), 'dracula');
    assert.strictEqual(app.get('themeStudioOpen'), false);
    assert.ok(app.document.getElementById('mainView').textContent.includes('شخصی‌سازی رابط کاربری'));
    const seed = copyStorage(app);
    assert.ok(JSON.stringify(seed).includes('dracula'));
    const app2 = await createApp({ seed });
    await app2.sleep(600);
    assert.strictEqual(app2.errors.length, 0, 'reload errors: ' + app2.errors.join(' | '));
    assert.strictEqual(app2.document.documentElement.getAttribute('data-theme'), 'dracula');
    assert.strictEqual(app2.get('state.settings.theme'), 'dracula');
    assert.strictEqual(varOnRoot(app2, '--primary'), '#bd93f9');
  });

  await test('ساخت تم اختصاصی، ویرایش HEX/RGB، رد مقدار نامعتبر، تغییر نام و ذخیره', async () => {
    await app.run('openThemeStudio()');
    await app.run('tsPickTheme("nord")');
    app.document.getElementById('tsCreateCustomBtn').click();
    let cfg = app.get('themeStudioDraft');
    assert.strictEqual(cfg.customThemes.length, 1);
    const customId = cfg.customThemes[0].id;
    assert.ok(customId.startsWith('custom-'));
    assert.strictEqual(app.document.documentElement.getAttribute('data-theme'), customId);

    const hexInput = () => app.document.querySelector('input[data-ts-color="primary"][data-ts-format="hex"]');
    const rgbInput = () => app.document.querySelector('input[data-ts-color="primary"][data-ts-format="rgb"]');
    hexInput().value = '#ff0066';
    hexInput().dispatchEvent(new app.window.Event('input', { bubbles: true }));
    assert.strictEqual(varOnRoot(app, '--primary'), '#ff0066');
    assert.strictEqual(rgbInput().value, 'rgb(255, 0, 102)');

    hexInput().value = 'red;}</style><script>alert(1)</script>';
    hexInput().dispatchEvent(new app.window.Event('input', { bubbles: true }));
    assert.ok(hexInput().closest('.ts-color-row').classList.contains('invalid'), 'invalid row marked');
    assert.strictEqual(varOnRoot(app, '--primary'), '#ff0066', 'invalid value not applied');
    hexInput().dispatchEvent(new app.window.Event('change', { bubbles: true }));
    assert.strictEqual(hexInput().value, '#ff0066', 'invalid input reverted');
    assert.ok(!hexInput().closest('.ts-color-row').classList.contains('invalid'));

    rgbInput().value = 'rgb(10, 20, 30)';
    rgbInput().dispatchEvent(new app.window.Event('change', { bubbles: true }));
    assert.strictEqual(varOnRoot(app, '--primary'), '#0a141e');

    // select + range controls
    const fontSel = app.document.getElementById('tsFontSel');
    fontSel.value = 'Sahel';
    fontSel.dispatchEvent(new app.window.Event('change', { bubbles: true }));
    assert.ok(varOnRoot(app, '--font-family').includes('sahel'), 'font token: ' + varOnRoot(app, '--font-family'));
    const radius = app.document.getElementById('tsRadiusCard');
    radius.value = '6';
    radius.dispatchEvent(new app.window.Event('input', { bubbles: true }));
    assert.strictEqual(varOnRoot(app, '--radius-card'), '6px');
    const shadow = app.document.getElementById('tsShadowIntensity');
    shadow.value = '0';
    shadow.dispatchEvent(new app.window.Event('input', { bubbles: true }));
    assert.strictEqual(varOnRoot(app, '--shadow-card'), 'none');
    const cardStyle = app.document.getElementById('tsCardStyle');
    cardStyle.value = 'glass';
    cardStyle.dispatchEvent(new app.window.Event('change', { bubbles: true }));
    assert.strictEqual(app.document.documentElement.getAttribute('data-card-style'), 'glass');

    const nameInput = app.document.getElementById('tsCustomName');
    nameInput.value = 'تم آزمایشی من';
    nameInput.dispatchEvent(new app.window.Event('change', { bubbles: true }));
    assert.strictEqual(app.get('themeStudioDraft.customThemes[0].name'), 'تم آزمایشی من');
    assert.ok(app.document.getElementById('mainView').textContent.includes('تم آزمایشی من'));

    app.document.querySelector('[data-ts-action="apply"]').click();
    cfg = app.get('state.settings.themeConfig');
    const saved = cfg.customThemes[0];
    assert.strictEqual(saved.colors.primary, '#0a141e');
    assert.strictEqual(saved.typography.font, 'Sahel');
    assert.strictEqual(saved.radius.card, 6);
    assert.strictEqual(saved.shadows.intensity, 0);
    assert.strictEqual(saved.components.cardStyle, 'glass');
    assert.strictEqual(app.get('state.settings.theme'), customId);
  });

  await test('خروج تم اختصاصی و حذف آن', async () => {
    const cfg = app.get('state.settings.themeConfig');
    const customId = cfg.customThemes[0].id;
    const exported = app.get('JSON.stringify(window.RuznegarTheme.exportConfig(state.settings.themeConfig))');
    assert.ok(exported.includes(customId));
    assert.ok(!exported.includes('password') && !exported.includes('pinHash'));
    await app.run('openThemeStudio()');
    app.document.getElementById('tsDeleteCustomBtn').click();
    assert.strictEqual(app.get('themeStudioDraft.customThemes.length'), 0);
    app.document.querySelector('[data-ts-action="apply"]').click();
    assert.strictEqual(app.get('state.settings.themeConfig.customThemes.length'), 0);
  });

  await test('حالت سیستم، انتخاب مستقل تم روشن/تاریک و انتخاب خودکار بر اساس ساعت', async () => {
    await app.run('openThemeStudio()');
    await app.run('tsSetMode("dark")');
    await app.run('tsSetSlot("darkThemeId", "midnight-rose")');
    assert.strictEqual(app.document.documentElement.getAttribute('data-theme'), 'midnight-rose');
    await app.run('tsSetMode("light")');
    await app.run('tsSetSlot("lightThemeId", "cream-gold")');
    assert.strictEqual(app.document.documentElement.getAttribute('data-theme'), 'cream-gold');
    await app.run('tsSetMode("system")');
    assert.strictEqual(app.document.documentElement.getAttribute('data-theme'), 'cream-gold', 'system light stub → light slot');
    await app.run('tsSetSlot("darkThemeId", "dracula")');
    const TE = app.get('window.RuznegarTheme');
    const cfg = app.get('themeStudioDraft');
    assert.strictEqual(app.document.documentElement.getAttribute('data-theme'), 'cream-gold');
    assert.strictEqual(TE.resolveTheme(Object.assign({}, cfg, { mode: 'system' })).themeId, 'cream-gold');
    assert.strictEqual(TE.resolveTheme(Object.assign({}, cfg, { mode: 'light' })).themeId, 'cream-gold');
    assert.strictEqual(TE.resolveTheme(Object.assign({}, cfg, { mode: 'dark' })).themeId, 'dracula');
    app.document.querySelector('[data-ts-action="apply"]').click();
    assert.strictEqual(app.get('state.settings.themeConfig.mode'), 'system');
    assert.strictEqual(app.get('state.settings.themeConfig.lightThemeId'), 'cream-gold');
    assert.strictEqual(app.get('state.settings.themeConfig.darkThemeId'), 'dracula');
    // clock decision is pure: 10:00 → light, 23:00 → dark
    await app.run('tsPickTheme("solarized")');
    const autoCfg = Object.assign({}, app.get('themeStudioDraft'), { mode: 'system', autoByClock: true });
    assert.strictEqual(TE.resolveTheme(autoCfg, new app.window.Date(2026, 11, 20, 10, 0, 0)).mode, 'light');
    assert.strictEqual(TE.resolveTheme(autoCfg, new app.window.Date(2026, 11, 20, 23, 0, 0)).mode, 'dark');
    await app.run('tsCancelStudio()');
    assert.strictEqual(app.document.documentElement.getAttribute('data-theme'), 'cream-gold', 'cancel restores saved theme');
  });

  await test('خروج از استودیو با نوار پایین، پیش‌نمایش را لغو می‌کند', async () => {
    await app.run('openThemeStudio()');
    await app.run('tsPickTheme("amoled-black")');
    assert.strictEqual(app.document.documentElement.getAttribute('data-theme'), 'amoled-black');
    await app.run('switchTab("home")');
    assert.strictEqual(app.get('themeStudioOpen'), false);
    assert.strictEqual(app.document.documentElement.getAttribute('data-theme'), 'cream-gold');
    assert.ok(app.document.querySelector('.hero-today'));
  });

  await test('اعتبارسنجی ورود JSON: فایل خراب، بزرگ و تزریقی رد یا پاک‌سازی می‌شود', async () => {
    const res = await app.run(`
      const TE = window.RuznegarTheme;
      const bad = TE.importConfig('{oops');
      const big = TE.importConfig('{"mode":"light","pad":"' + 'x'.repeat(310000) + '"}');
      const wrong = TE.importConfig(JSON.stringify({ app:'other', kind:'x', config:{ mode:'light' } }));
      const evil = TE.importConfig(JSON.stringify({ mode:'light', customThemes:[{ id:'custom-evil', name:'<img src=x onerror=alert(1)>', mode:'light', colors:{ primary:'#fff;}</style><script>alert(1)</script>' } }], overrides:{ 'modern-indigo': { colors:{ primary:'url(javascript:alert(1))' } } } }));
      return { bad: bad.ok, big: big.ok, wrong: wrong.ok, evilOk: evil.ok, evilName: evil.ok ? evil.config.customThemes[0].name : '', evilPrimary: evil.ok ? evil.config.customThemes[0].colors.primary : '', evilOverrides: evil.ok ? Object.keys(evil.config.overrides).length : -1 };
    `);
    assert.strictEqual(res.bad, false);
    assert.strictEqual(res.big, false);
    assert.strictEqual(res.wrong, false);
    assert.strictEqual(res.evilOk, true);
    assert.ok(!res.evilName.includes('<') && !res.evilName.includes('>'), 'name sanitized');
    assert.strictEqual(res.evilPrimary, '#4f46e5', 'invalid color falls back');
    assert.strictEqual(res.evilOverrides, 0, 'invalid override dropped');
  });

  await test('مهاجرت تنظیمات قدیمی (بدون themeConfig) و سازگاری فرم تنظیمات', async () => {
    const migrated = await app.run(`
      const st = normalizeV2({ settings: { theme: 'royal', primaryColor: '#ff8800', font: 'Sahel', fontSize: 16 } });
      return { theme: st.settings.theme, primary: st.settings.primaryColor, font: st.settings.font, size: st.settings.fontSize, mode: st.settings.themeConfig.mode, dark: st.settings.themeConfig.darkThemeId, primaryOverride: st.settings.themeConfig.overrides.royal && st.settings.themeConfig.overrides.royal.colors.primary };
    `);
    assert.strictEqual(migrated.theme, 'royal');
    assert.strictEqual(migrated.primary, '#ff8800');
    assert.strictEqual(migrated.font, 'Sahel');
    assert.strictEqual(migrated.size, 16);
    assert.strictEqual(migrated.mode, 'dark');
    assert.strictEqual(migrated.dark, 'royal');
    assert.strictEqual(migrated.primaryOverride, '#ff8800');

    // Old settings form still works
    await app.run('switchTab("profile")');
    const sel = app.document.getElementById('sTheme');
    assert.ok(sel && sel.options.length >= 28, 'theme select populated');
    sel.value = 'ocean-blue';
    await app.run('applyThemeAccentPreset()');
    assert.strictEqual(app.document.getElementById('sPrimaryColor').value, '#0284c7');
    app.document.getElementById('saveSettingsBtn').click();
    await app.sleep(120);
    assert.strictEqual(app.get('state.settings.theme'), 'ocean-blue');
    assert.strictEqual(app.document.documentElement.getAttribute('data-theme'), 'ocean-blue');
    assert.strictEqual(app.errors.length, 0, 'errors: ' + app.errors.join(' | '));
  });

  const failed = results.filter(x => !x).length;
  console.log('SUMMARY total=' + results.length + ' passed=' + (results.length - failed) + ' failed=' + failed);
  process.exit(failed ? 1 : 0);
})().catch(e => { console.error('FATAL', e); process.exit(1); });
