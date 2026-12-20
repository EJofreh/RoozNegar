const assert = require('assert');
const { createApp, BASE, simpleHash } = require('./harness.cjs');

const results = [];
function fail(name, e) { results.push({ name, ok: false, error: e && e.stack ? e.stack : String(e) }); console.log('FAIL:', name, '-', e && e.message ? e.message : e); }

async function test(name, fn) {
  try { await fn(); results.push({ name, ok: true }); console.log('PASS:', name); } catch (e) { fail(name, e); }
}
const uniq = Date.now().toString(36);
const USER = 'ui_' + uniq;
const PASS = 'Test1234';
const TOMORROW = (() => { const d = new Date(); d.setDate(d.getDate() + 1); const p = n => String(n).padStart(2, '0'); return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate()); })();

function helpers(app) {
  const doc = app.document;
  const setVal = (id, v) => { const el = doc.getElementById(id); if (!el) throw new Error('missing #' + id); el.value = v; el.dispatchEvent(new app.window.Event('input', { bubbles: true })); el.dispatchEvent(new app.window.Event('change', { bubbles: true })); };
  const click = (id) => { const el = doc.getElementById(id); if (!el) throw new Error('missing #' + id); el.click(); };
  const cookieHeader = () => Array.from(app.cookies.entries()).map(([k, v]) => k + '=' + v).join('; ');
  const api = async (path, init = {}) => {
    const headers = Object.assign({}, init.headers || {});
    if (app.cookies.size) headers.Cookie = cookieHeader();
    if (init.body && !headers['Content-Type']) headers['Content-Type'] = 'application/json';
    const res = await fetch(BASE + path, Object.assign({}, init, { headers }));
    let data = null; try { data = await res.json(); } catch (e) {}
    return { status: res.status, data };
  };
  return { setVal, click, cookieHeader, api, doc };
}

(async () => {
  const ctl = { offline: false };
  const app = await createApp({
    fetchOverride: async (url) => {
      if (ctl.offline && url.includes('/api/state')) throw new TypeError('Failed to fetch');
      return undefined;
    }
  });
  const { setVal, click, api, doc } = helpers(app);

  await test('بارگذاری تازه: ورود سرور شناسایی شد، بدون کلید و PIN متن ساده', async () => {
    await app.sleep(900);
    assert.strictEqual(app.errors.length, 0, 'errors: ' + app.errors.join(' | '));
    assert.ok(doc.getElementById('authScreen').classList.contains('open'), 'auth open');
    assert.ok(doc.getElementById('authServerNote').textContent.includes('اتصال امن به سرور'), 'server note');
    assert.strictEqual(app.get('window.RuznegarCloud.getStatus()').available, true, 'cloud available');
    assert.strictEqual(app.get('state.settings.openRouterKey'), undefined);
    assert.strictEqual(app.get('state.settings.pinCode'), undefined);
    assert.ok(Array.isArray(app.get('state.assistantMemory')));
    assert.ok(app.get('state.syncMeta'));
  });

  await test('ثبت‌نام با حساب سرور (scrypt + کوکی HttpOnly) و ارسال اولیه داده', async () => {
    app.run('switchAuthTab("register")');
    setVal('regName', 'کاربر آزمایشی');
    setVal('regUsername', USER);
    setVal('regRole', 'تستر');
    setVal('regPassword', PASS);
    setVal('regPassword2', PASS);
    click('regSubmitBtn');
    const ok = await app.waitFor(() => app.get('currentSession && currentSession.authMode === "server" && !document.getElementById("authScreen").classList.contains("open")'), 12000);
    assert.ok(ok, 'logged in via server; errors=' + app.errors.join('|'));
    const me = await api('/api/auth/me');
    assert.strictEqual(me.status, 200);
    assert.strictEqual(me.data.user.username, USER);
    assert.ok(app.cookies.has('ruznegar_sid'), 'session cookie present in jar');
    assert.ok(!app.get('document.cookie').includes('ruznegar_sid'), 'cookie is HttpOnly (not visible to JS)');
    const pushed = await app.waitFor(async () => { const r = await api('/api/state'); return r.status === 200 && r.data.exists && (r.data.state.data.tasks || []).length > 0; }, 8000);
    assert.ok(pushed, 'initial state pushed to server');
    assert.ok(app.get('state.syncMeta.serverRevision') >= 1, 'serverRevision set');
    const localRaw = app.window.localStorage.getItem('ruznegar_data_' + USER);
    assert.ok(localRaw && !localRaw.includes('openRouterKey') && !localRaw.includes('pinCode') && !localRaw.includes('sk-or-'), 'no secrets in local state');
    assert.ok(doc.getElementById('offlineBadge').textContent.includes('همگام با سرور') || doc.getElementById('offlineBadge').textContent.includes('حساب سرور'), 'badge: ' + doc.getElementById('offlineBadge').textContent);
  });

  let taskTitle = 'تغییر همگام‌شده ' + uniq;
  await test('ذخیره تغییر و همگام‌سازی خودکار (debounce) با سرور و تاریخچه نسخه‌ها', async () => {
    await app.run(`
      const t = JSON.parse(JSON.stringify(state.tasks[0]));
      t.id = newId('t_'); t.title = ${JSON.stringify(taskTitle)}; t.deletedAt = null; t.archived = false; t.revision = 1; t.updatedAt = nowIso(); t.createdAt = nowIso();
      state.tasks.unshift(t); logChange('task', t.id, 'create', null, t, 'user', 'تست همگام‌سازی'); saveState();
    `);
    const synced = await app.waitFor(async () => { const r = await api('/api/state'); return r.status === 200 && r.data.exists && (r.data.state.data.tasks || []).some(t => t.title === taskTitle); }, 8000);
    assert.ok(synced, 'new task reached server');
    const hist = await api('/api/state/history');
    assert.strictEqual(hist.status, 200);
    assert.ok(Array.isArray(hist.data.revisions) && hist.data.revisions.length >= 1, 'server keeps previous revisions');
  });

  await test('خروج از حساب توکن نشست را باطل می‌کند', async () => {
    const before = await api('/api/auth/me');
    assert.strictEqual(before.status, 200);
    await app.run('await logoutUser();');
    await app.sleep(300);
    assert.strictEqual(app.get('currentSession'), null);
    assert.ok(doc.getElementById('authScreen').classList.contains('open'));
    const after = await api('/api/auth/me');
    assert.strictEqual(after.status, 401, 'session revoked after logout');
    assert.ok(!app.cookies.has('ruznegar_sid'), 'cookie cleared');
  });

  await test('ورود از دستگاه جدید (حافظه خالی) داده را از سرور می‌گیرد', async () => {
    app.window.localStorage.clear();
    await app.run('currentSession = null; state = loadUserState(); openAuthScreen("login");');
    setVal('loginUsername', USER);
    setVal('loginPassword', PASS);
    click('loginSubmitBtn');
    const ok = await app.waitFor(() => app.get('currentSession && currentSession.authMode === "server" && state.syncMeta && state.syncMeta.serverRevision > 0'), 12000);
    assert.ok(ok, 'login from fresh device; errors=' + app.errors.join('|'));
    assert.ok(app.get('state.tasks').some(t => t.title === taskTitle), 'task pulled from server');
    const backupKey = 'ruznegar_backup_before_sync_ruznegar_data_' + USER;
    assert.ok(app.window.localStorage.getItem(backupKey), 'local backup before replacing with server state');
  });

  await test('حالت آفلاین: تغییر محلی ذخیره می‌شود و بعد از اتصال ارسال می‌گردد', async () => {
    ctl.offline = true;
    const offTitle = 'آفلاین ' + uniq;
    await app.run(`
      const t = JSON.parse(JSON.stringify(state.tasks[0]));
      t.id = newId('t_'); t.title = ${JSON.stringify(offTitle)}; t.deletedAt = null; t.archived = false;
      state.tasks.unshift(t); saveState();
    `);
    const pending = await app.waitFor(() => app.get('state.syncMeta.pending === true'), 6000);
    assert.ok(pending, 'pending flag set while offline');
    assert.ok(app.window.localStorage.getItem('ruznegar_data_' + USER).includes(offTitle), 'local saved offline');
    ctl.offline = false;
    const ok = await app.run('return await pushCloudState();');
    assert.strictEqual(ok, true, 'push after reconnect');
    assert.strictEqual(app.get('state.syncMeta.pending'), false);
    const remote = await api('/api/state');
    assert.ok(remote.data.state.data.tasks.some(t => t.title === offTitle), 'offline change reached server');
  });

  await test('تعارض همگام‌سازی: توقف، پشتیبان محلی و حل با انتخاب کاربر', async () => {
    const before = await api('/api/state');
    await app.run('state.syncMeta.serverRevision = 1; saveState();');
    const conflict = await app.waitFor(() => app.get('state.syncMeta.conflict === true'), 6000);
    assert.ok(conflict, 'conflict detected from 409');
    assert.ok(app.window.localStorage.getItem('ruznegar_sync_conflict_ruznegar_data_' + USER), 'conflict backup kept locally');
    assert.ok(doc.getElementById('offlineBadge').textContent.includes('تعارض'), 'badge shows conflict');
    await app.run('await syncNow();');
    await app.sleep(250);
    assert.ok(doc.getElementById('syncModal').classList.contains('open'), 'sync choice modal opened');
    click('syncPushBtn');
    const resolved = await app.waitFor(() => app.get('state.syncMeta.conflict === false && state.syncMeta.pending === false'), 6000);
    assert.ok(resolved, 'choice resolved conflict');
    const after = await api('/api/state');
    assert.ok(after.data.revision > before.data.revision, 'server revision advanced');
  });

  await test('قفل PIN: هش PBKDF2، محدودیت تلاش و بازگشایی', async () => {
    app.run('switchTab("profile")');
    await app.sleep(100);
    const chk = doc.getElementById('sPinEnabled'); chk.checked = true;
    setVal('sPinCode', '8642');
    click('saveSettingsBtn');
    const hashed = await app.waitFor(() => app.get('state.settings.pinHash && state.settings.pinHash.indexOf("pbkdf2$sha256$") === 0'), 8000);
    assert.ok(hashed, 'PIN hashed');
    assert.strictEqual(app.get('state.settings.pinCode'), undefined, 'no plain pinCode');
    const raw = app.window.localStorage.getItem('ruznegar_data_' + USER);
    assert.ok(!raw.includes('"pinCode"') && !raw.includes('"8642"'), 'no plaintext PIN in storage');
    await app.run('document.getElementById("pinOverlay").classList.add("open"); document.getElementById("pinUnlockInput").value = "0000"; await unlockPin();');
    assert.strictEqual(app.get('state.settings.pinFailedAttempts'), 1);
    assert.ok(!doc.getElementById('pinError').classList.contains('hidden'));
    for (let i = 0; i < 4; i++) await app.run('document.getElementById("pinUnlockInput").value = "0000"; await unlockPin();');
    assert.ok(app.get('state.settings.pinLockedUntil') > Date.now(), 'locked after 5 failures');
    assert.ok(doc.getElementById('pinError').textContent.includes('قفل'));
    await app.run('state.settings.pinLockedUntil = 0; document.getElementById("pinUnlockInput").value = "8642"; await unlockPin();');
    assert.ok(!doc.getElementById('pinOverlay').classList.contains('open'), 'correct PIN unlocks');
    assert.strictEqual(app.get('state.settings.pinFailedAttempts'), 0);
    const verify = await app.run('return await window.RuznegarSecurity.verifyPin("8642", state.settings.pinHash);');
    assert.strictEqual(verify, true);
  });

  await test('دستیار: تحلیل ساختاریافته فارسی و پیش‌نویس بدون ثبت خودکار', async () => {
    app.run('switchTab("tasks"); setTaskSubTab("ai");');
    await app.sleep(100);
    assert.ok(doc.getElementById('aiPromptInput'), 'assistant UI rendered');
    const noHour = await app.run('return window.RuznegarAssistant.parseCommand("سه جلسه با مشتری‌ها هماهنگ کن");');
    assert.strictEqual(noHour.time, '', '"سه جلسه" must not be read as 03:00');
    const parsed = await app.run('return window.RuznegarAssistant.parseCommand("فردا ساعت ۱۰ جلسه با تیم فنی بذار ۱ ساعته و فوری");');
    assert.strictEqual(parsed.kind, 'event');
    assert.strictEqual(parsed.date, TOMORROW);
    assert.strictEqual(parsed.time, '10:00');
    assert.strictEqual(parsed.durationMin, 60);
    assert.strictEqual(parsed.priority, 'urgent');
    assert.ok(!parsed.title.includes('ساعت') && !parsed.title.includes('فوری'), 'title cleaned: ' + parsed.title);
    const beforeEvents = app.get('state.events.length');
    await app.run('await runAIAction("custom", "فردا ساعت ۱۰ جلسه با تیم فنی بذار ۱ ساعته و فوری");');
    assert.strictEqual(app.get('state.events.length'), beforeEvents, 'nothing saved before confirmation');
    const pending = app.get('window.RuznegarAssistant.getPending()');
    assert.ok(pending && pending.type === 'create', 'pending draft exists');
    assert.ok(!doc.getElementById('aiDraftBox').classList.contains('hidden'), 'draft box visible');
    await app.run('confirmAssistantPending();');
    assert.strictEqual(app.get('state.events.length'), beforeEvents + 1, 'event saved after confirmation');
    const ev = app.get('state.events[0]');
    assert.strictEqual(ev.title, parsed.title);
    assert.strictEqual(ev.date, TOMORROW);
    assert.strictEqual(ev.dueTime, '10:00');
    assert.strictEqual(app.get('window.RuznegarAssistant.getPending()'), null);
  });

  await test('دستیار: حافظه، تقسیم وظیفه با تأیید و تبدیل ایده', async () => {
    await app.run('await runAIAction("custom", "ساعت کاری من ۸ تا ۱۷ است");');
    const mem = app.get('state.assistantMemory');
    assert.ok(mem.some(m => m.key === 'workingHours' && m.value === '8-17'), 'working hours memory saved');
    await app.run('await runAIAction("breakdown");');
    const p = app.get('window.RuznegarAssistant.getPending()');
    assert.ok(p && p.type === 'breakdown', 'breakdown proposal pending');
    const bigBefore = app.get(`state.tasks.find(t => t.id === ${JSON.stringify(p.taskId)}).subtasks.length`);
    await app.run('confirmAssistantPending();');
    const bigAfter = app.get(`state.tasks.find(t => t.id === ${JSON.stringify(p.taskId)}).subtasks.length`);
    assert.strictEqual(bigAfter, bigBefore + 3, 'subtasks added only after confirm');
    await app.run(`
      const idea = { id: 'n_idea_proj_${uniq}', title: 'ایده ساخت اپلیکیشن', content: 'توضیح ایده', type: 'idea', linkedTaskId: '', linkedProjectId: '', links: [], attachment: null, createdAt: nowIso(), updatedAt: nowIso(), revision: 1, deletedAt: null, archivedAt: null };
      state.notes.unshift(idea);
      const idea2 = Object.assign({}, idea, { id: 'n_idea_task_${uniq}', title: 'ایده تماس با مشتری' });
      state.notes.unshift(idea2);
      saveState(); renderAIAssistant();
    `);
    const projectsBefore = app.get('state.projects.length');
    await app.run(`proposeConvertIdea('n_idea_proj_${uniq}', 'project');`);
    assert.strictEqual(app.get('state.projects.length'), projectsBefore, 'idea conversion waits for confirm');
    await app.run('confirmAssistantPending();');
    assert.strictEqual(app.get('state.projects.length'), projectsBefore + 1, 'idea converted to project');
    const note = app.get(`state.notes.find(n => n.id === 'n_idea_proj_${uniq}')`);
    assert.ok(note.convertedTo && note.convertedTo.type === 'project');
    const tasksBefore = app.get('state.tasks.length');
    await app.run(`proposeConvertIdea('n_idea_task_${uniq}', 'task'); confirmAssistantPending();`);
    assert.strictEqual(app.get('state.tasks.length'), tasksBefore + 1, 'idea converted to task');
    const idea2 = app.get(`state.notes.find(n => n.id === 'n_idea_task_${uniq}')`);
    assert.ok(idea2.convertedTo && idea2.convertedTo.type === 'task');
    await app.run(`
      const now = nowIso();
      state.goals.push({ id: 'g_test', title: 'هدف آزمایشی', areaId: 'personal', progressMode: 'manual', progress: 30, status: 'active', targetDate: '', createdAt: now, updatedAt: now, revision: 1, deletedAt: null });
      state.habits.push({ id: 'h_test', title: 'عادت آزمایشی', areaId: 'personal', goalId: '', schedule: { freq: 'daily', interval: 1, byWeekday: [], timesPerPeriod: 1 }, status: 'active', createdAt: now, updatedAt: now, revision: 1, deletedAt: null });
      state.habitEntries.push({ id: 'he_test', habitId: 'h_test', date: TODAY_ISO, done: true, createdAt: now, updatedAt: now, revision: 1, deletedAt: null });
      state.events.unshift(normalizeEvent({ id: 'ev_today_test', title: 'رویداد امروز آزمایشی', date: TODAY_ISO, dueTime: '09:00', durationMin: 30 }, now));
      saveState();
    `);
    await app.run('await runAIAction("daily_plan");');
    const dailyText = doc.getElementById('aiResultBox').textContent;
    assert.ok(dailyText.includes('برنامه پیشنهادی امروز'), 'local fallback works without AI key');
    assert.ok(dailyText.includes('هدف‌های فعال') && dailyText.includes('رویدادهای امروز') && dailyText.includes('عادت‌های امروز'), 'local analysis uses goals/events/habits: ' + dailyText.slice(0, 200));
  });

  await test('همه صفحه‌ها و زیرتب‌ها بدون خطای اجرایی رندر می‌شوند', async () => {
    for (const tab of ['home', 'tasks', 'calendar', 'projects', 'profile']) {
      app.run(`switchTab(${JSON.stringify(tab)});`);
      await app.sleep(60);
    }
    for (const sub of ['list', 'kanban', 'ai', 'inbox']) { app.run(`switchTab("tasks"); setTaskSubTab(${JSON.stringify(sub)});`); await app.sleep(50); }
    for (const sub of ['projects', 'notes', 'planner', 'reports']) { app.run(`switchTab("projects"); setProjSubTab(${JSON.stringify(sub)});`); await app.sleep(50); }
    for (const v of ['day', 'week', 'month', 'year', 'agenda']) { app.run(`switchTab("calendar"); state.calendarView = ${JSON.stringify(v)}; renderActiveView();`); await app.sleep(50); }
    assert.strictEqual(app.errors.length, 0, 'runtime errors: ' + app.errors.join(' | '));
  });
  app.window.close();

  const LEG = 'legacy_' + uniq;
  const legacyState = {
    settings: { openRouterKey: 'sk-or-v1-SECRETVALUE' + uniq, pinCode: '1234', pinEnabled: true, theme: 'light', dashboardOrder: ['kpis'], dashboardHidden: [], soundEnabled: true },
    tasks: [
      { id: 't_old', title: 'وظیفه قدیمی', description: 'توضیح', status: 'todo', kanbanCol: 'pending', dueDate: '2026-12-20', dueTime: '10:00', durationMin: 30, priority: 'medium', attachments: [], subtasks: [], repeat: 'none' },
      { id: 'ev_old', title: 'رویداد قدیمی', isEvent: true, date: '2026-12-25', time: '11:00', durationMin: 60, categoryId: 'meetings' }
    ],
    projects: [], categories: [], notes: [], notifications: [], notifReadKeys: [], waterLog: {}, waterGoal: 2000, activeTab: 'home'
  };
  const legacySeed = {
    ruznegar_users_v1: [{ id: 'u_legacy', name: 'کاربر قدیمی', username: LEG, role: 'قدیمی', passwordHash: simpleHash('pass1234'), createdAt: '2025-01-01' }],
    ['ruznegar_data_' + LEG]: legacyState
  };
  const app2 = await createApp({ seed: legacySeed });
  const h2 = helpers(app2);
  await test('مهاجرت حساب محلی قدیمی به سرور + پاک‌سازی کلید و PIN متن ساده از همه حافظه‌ها', async () => {
    await app2.sleep(800);
    assert.strictEqual(app2.errors.length, 0, 'boot errors: ' + app2.errors.join(' | '));
    const allKeys = Object.keys(app2.window.localStorage).filter(k => k === 'my_planner_v1_state' || k.startsWith('ruznegar_'));
    const dumpBefore = allKeys.map(k => k + '=' + app2.window.localStorage.getItem(k)).join('\n');
    assert.ok(!dumpBefore.includes('SECRETVALUE'), 'legacy OpenRouter key scrubbed at boot');
    assert.ok(!dumpBefore.includes('"pinCode"'), 'plain pinCode scrubbed at boot');
    app2.run('switchAuthTab("login")');
    h2.setVal('loginUsername', LEG);
    h2.setVal('loginPassword', 'pass1234');
    h2.click('loginSubmitBtn');
    const ok = await app2.waitFor(() => app2.get('currentSession && currentSession.authMode === "server" && state.schemaVersion === 2'), 15000);
    assert.ok(ok, 'legacy local account upgraded to server; errors=' + app2.errors.join('|'));
    const me = await h2.api('/api/auth/me');
    assert.strictEqual(me.status, 200);
    assert.strictEqual(me.data.user.username, LEG);
    const users = app2.get('getUsers()');
    const u = users.find(x => x.username === LEG);
    assert.ok(u.passwordHashV2 && u.passwordHashV2.indexOf('pbkdf2$sha256$') === 0, 'local password hash upgraded');
    assert.strictEqual(u.passwordHash, undefined, 'legacy weak hash removed');
    assert.ok(app2.get('state.events').some(e => e.title === 'رویداد قدیمی'), 'legacy event migrated to events');
    const oldTask = app2.get('state.tasks.find(t => t.id === "t_old")');
    assert.ok(oldTask && oldTask.legacyKanbanCol === 'pending' && oldTask.status === 'in_progress', 'legacy kanban mapped');
    assert.ok(app2.get('state.settings.pinHash').indexOf('pbkdf2$sha256$') === 0, 'legacy plain PIN migrated to hash');
    assert.strictEqual(app2.get('state.settings.pinCode'), undefined);
    assert.ok(app2.document.getElementById('pinOverlay').classList.contains('open'), 'PIN lock shown for migrated user');
    await app2.run('document.getElementById("pinUnlockInput").value = "1234"; await unlockPin();');
    assert.ok(!app2.document.getElementById('pinOverlay').classList.contains('open'), 'legacy PIN 1234 unlocks after hash migration');
    const backupKey = Object.keys(app2.window.localStorage).find(k => k.indexOf('ruznegar_pre_migration_v2_') === 0);
    assert.ok(backupKey, 'pre-migration backup exists');
    const allKeys2 = Object.keys(app2.window.localStorage).filter(k => k === 'my_planner_v1_state' || k.startsWith('ruznegar_'));
    const dump = allKeys2.map(k => k + '=' + app2.window.localStorage.getItem(k)).join('\n');
    assert.ok(!dump.includes('SECRETVALUE'), 'no OpenRouter secret anywhere in localStorage');
    assert.ok(!dump.includes('"pinCode"'), 'no plain pinCode anywhere in localStorage');
    assert.ok(!dump.includes('"passwordHash"'), 'no legacy weak password hash anywhere');
    const synced = await app2.waitFor(async () => { const r = await h2.api('/api/state'); return r.status === 200 && r.data.exists && (r.data.state.data.tasks || []).some(t => t.id === 't_old'); }, 8000);
    assert.ok(synced, 'migrated state pushed to server');
    const remoteDump = JSON.stringify((await h2.api('/api/state')).data);
    assert.ok(!remoteDump.includes('openRouterKey') && !remoteDump.includes('SECRETVALUE') && !remoteDump.includes('pinCode'), 'server state contains no secrets');
    assert.strictEqual(app2.errors.length, 0, 'runtime errors: ' + app2.errors.join(' | '));
  });
  app2.window.close();

  const failed = results.filter(r => !r.ok);
  console.log('\nSUMMARY total=' + results.length + ' passed=' + (results.length - failed.length) + ' failed=' + failed.length);
  if (failed.length) { console.log(JSON.stringify(failed, null, 2)); process.exit(1); }
})().catch(e => { console.error('HARNESS CRASH', e); process.exit(2); });
