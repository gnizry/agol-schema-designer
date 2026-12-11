/* הוספת טבלה מקושרת לשירות קיים ב-ArcGIS Online (Hosted Feature Layer), בלי ליצור פריט חדש.
   הטבלה נלקחת מישות בסכמה הפעילה, ונוספת לשירות הקיים ב-addToDefinition, ואחר כך נוצר הקשר (1:N) לשכבה שנבחרה.
   רק מוסיף: לא מוחק, לא משנה ולא מדרס שכבות, שדות או נתונים קיימים. הפריט, הכתובת, המפות והדשבורדים נשארים כפי שהם.
   הלוגיקה (buildExtension) טהורה וללא רשת, ונבדקת ב-tools/test-extend.js. הסיסמה והטוקן נשמרים בזיכרון הדף בלבד. */
(function () {
  'use strict';
  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  const GEO = ['point', 'line', 'polygon'];
  const TRACK = ['Creator', 'CreationDate', 'Editor', 'EditDate'];
  const clone = (o) => JSON.parse(JSON.stringify(o));

  /* ---------- בניית ההרחבה (טהור) ----------
     svc = { layers:[{id,name,globalIdField}], tables:[{id,name,globalIdField}], relIds:[מספרים], editorTracking:bool }
     o   = { entity, parentId, relName?, backName?, composite? }
     מחזיר { ok, errs[], warn[], table, relOrigin, relDest, newId, relId, parent } */
  function buildExtension(S, svc, o) {
    const errs = [], warn = [];
    const e = (S.entities || []).find((x) => x.name === o.entity);
    const all = (svc.layers || []).concat(svc.tables || []);
    const parent = all.find((x) => String(x.id) === String(o.parentId));
    if (!e) errs.push('יש לבחור ישות (טבלה) מהסכמה.');
    else if (GEO.indexOf(e.kind) >= 0) errs.push('הישות "' + e.name + '" היא שכבה. כרגע אפשר להוסיף לשירות קיים רק טבלה (בלי גאומטריה).');
    if (!parent) errs.push('יש לבחור את השכבה (או הטבלה) שאליה הטבלה החדשה תקושר.');
    if (e && all.some((x) => String(x.name).toLowerCase() === String(e.name).toLowerCase())) errs.push('בשירות כבר קיימת שכבה או טבלה בשם "' + e.name + '".');
    if (parent && !parent.globalIdField) errs.push('בשכבה "' + parent.name + '" אין שדה GlobalID, והקשר נשען עליו. יש להפעיל GlobalIDs בשירות לפני ההוספה.');
    if (errs.length) return { ok: false, errs, warn };

    const full = window.AgolPub.buildDefinition(S, {});
    const src = (full.addToDefinition.tables || []).find((t) => t.name === e.name);
    if (!src) return { ok: false, errs: ['לא נבנתה הגדרה לטבלה "' + e.name + '" (בדוק שהיא לא מסומנת כשכבה).'], warn };
    const table = clone(src);
    const used = all.map((x) => Number(x.id)).filter((n) => isFinite(n));
    const newId = (used.length ? Math.max.apply(null, used) : -1) + 1;
    const relId = ((svc.relIds || []).length ? Math.max.apply(null, svc.relIds) : -1) + 1;
    table.id = newId; table.relationships = [];

    /* קשר מוגדר בסכמה בין הישות לשכבה הנבחרת (לפי שם) קובע שמות ומפתחות; אחרת ברירות מחדל */
    const sr = (S.relationships || []).find((r) => r.destination === e.name && r.origin === parent.name) || (S.relationships || []).find((r) => r.destination === e.name);
    const fk = (sr && sr.destKey) || 'ParentGlobalID';
    const key = (sr && sr.originKey && sr.origin === parent.name ? sr.originKey : '') || parent.globalIdField || 'GlobalID';
    if (!table.fields.some((f) => f.name.toLowerCase() === fk.toLowerCase())) {
      table.fields.push({ name: fk, type: 'esriFieldTypeGUID', alias: fk, sqlType: 'sqlTypeOther', length: 38, nullable: true, editable: true, domain: null, defaultValue: null });
      warn.push('בישות "' + e.name + '" לא היה שדה מפתח זר, ולכן נוסף השדה ' + fk + ' (GUID).');
    }
    if (!svc.editorTracking && table.editFieldsInfo) {
      delete table.editFieldsInfo;
      table.fields = table.fields.filter((f) => TRACK.indexOf(f.name) < 0);
      warn.push('בשירות לא מופעל Editor Tracking, ולכן שדות המעקב (Creator, CreationDate, Editor, EditDate) לא נוספו לטבלה.');
    }
    (full.warn || []).forEach((w) => { if (w.indexOf(e.name) === 0) warn.push(w); });
    const composite = !!o.composite;
    const relOrigin = { id: relId, name: o.relName || (sr && sr.forward) || e.name, relatedTableId: newId, cardinality: 'esriRelCardinalityOneToMany', role: 'esriRelRoleOrigin', keyField: key, composite, relationshipTableId: -1 };
    const relDest = { id: relId, name: o.backName || (sr && sr.backward) || parent.name, relatedTableId: Number(parent.id), cardinality: 'esriRelCardinalityOneToMany', role: 'esriRelRoleDestination', keyField: fk, composite, relationshipTableId: -1 };
    return { ok: true, errs, warn, table, relOrigin, relDest, newId, relId, parent: { id: parent.id, name: parent.name }, fk, key };
  }

  /* ---------- AGOL ---------- */
  const call = (u, p) => window.AgolPub.call(u, p);
  const refId = (s) => { const m = String(s || '').match(/[0-9a-f]{32}/i); return m ? m[0].toLowerCase() : ''; };
  /* קריאת השירות: מקבל קישור לפריט, מזהה פריט או כתובת FeatureServer */
  async function inspect(sess, input) {
    let url = String(input || '').trim(), itemId = '';
    if (!url) throw new Error('יש להזין קישור לפריט, מזהה פריט או כתובת FeatureServer.');
    if (!/FeatureServer/i.test(url)) {
      itemId = refId(url); if (!itemId) throw new Error('לא נמצא מזהה פריט (32 תווים) או כתובת FeatureServer.');
      const it = await call(sess.portal + '/sharing/rest/content/items/' + itemId, { token: sess.token });
      if (!it.url || it.type !== 'Feature Service') throw new Error('הפריט אינו Feature Service (סוג: ' + (it.type || 'לא ידוע') + ').');
      url = it.url; if (it.owner && it.owner !== sess.user) { /* אדמין בארגון יכול לשנות פריטים של אחרים; ההרשאה נבדקת בהמשך מול נקודת ה-admin */ }
    }
    const base = url.replace(/\/+$/, '').replace(/\/\d+$/, ''), admin = base.replace('/rest/services/', '/rest/admin/services/');
    const root = await call(base, { token: sess.token });
    let adm;
    try { adm = await call(admin, { token: sess.token }); }
    catch (e) { throw new Error('אין גישת ניהול לשירות (נדרש הבעלים או אדמין בארגון): ' + e.message); }
    if (adm.isView || root.isView) throw new Error('זו תצוגה (View). הטבלה צריכה להתווסף לשירות המקור, ואחר כך להוסיף אותה לתצוגה.');
    const det = async (x) => { const d = await call(base + '/' + x.id, { token: sess.token }); const g = (d.fields || []).find((f) => f.type === 'esriFieldTypeGlobalID'); return { id: x.id, name: d.name || x.name, globalIdField: g ? g.name : '', rels: (d.relationships || []).map((r) => r.id) }; };
    const layers = [], tables = [];
    for (const l of (root.layers || [])) layers.push(await det(l));
    for (const t of (root.tables || [])) tables.push(await det(t));
    const relIds = []; layers.concat(tables).forEach((x) => x.rels.forEach((r) => relIds.push(r)));
    return { base, admin, itemId, name: root.serviceDescription || (adm.name || ''), layers, tables, relIds, editorTracking: !!(adm.editorTrackingInfo && adm.editorTrackingInfo.enableEditorTracking), sync: !!(adm.syncEnabled || root.syncEnabled) };
  }
  async function extend(sess, svc, ext, log) {
    const r = await call(svc.admin + '/addToDefinition', { token: sess.token, addToDefinition: JSON.stringify({ tables: [ext.table] }) });
    if (r.success === false) throw new Error('addToDefinition החזיר כישלון');
    log('נוספה הטבלה "' + ext.table.name + '" לשירות');
    /* המזהה שהשרת נתן בפועל נקרא מחדש, כי הוא קובע את הקשר */
    const root = await call(svc.base, { token: sess.token });
    const t = (root.tables || []).find((x) => String(x.name).toLowerCase() === ext.table.name.toLowerCase());
    if (!t) { const er = new Error('הטבלה נוספה, אך לא נמצאה בקריאה חוזרת של השירות'); er.partial = true; throw er; }
    const relErrors = [];
    const origin = Object.assign({}, ext.relOrigin, { relatedTableId: t.id }), dest = Object.assign({}, ext.relDest);
    const steps = [[ext.parent.id, origin, 'בשכבת האב'], [t.id, dest, 'בטבלה']];
    for (const s of steps) {
      try {
        const x = await call(svc.admin + '/' + s[0] + '/addToDefinition', { token: sess.token, addToDefinition: JSON.stringify({ relationships: [s[1]] }) });
        if (x.success === false) throw new Error('addToDefinition החזיר כישלון');
        log('נוסף הקשר ' + s[2]);
      } catch (e) { relErrors.push(s[2] + ': ' + e.message); }
    }
    return { tableId: t.id, relErrors };
  }

  /* ---------- חלון ---------- */
  function open() {
    const D = window.__designer; if (!D || !D.S) return;
    const S = D.S; let sess = null, svc = null;
    const ov = document.createElement('div'); ov.id = 'agol-ext-ov';
    ov.style.cssText = 'position:fixed;inset:0;background:rgba(15,23,42,.55);z-index:100;display:flex;align-items:center;justify-content:center;padding:20px';
    ov.innerHTML = '<div dir="rtl" style="background:#fff;border-radius:16px;max-width:760px;width:100%;max-height:90vh;overflow:auto;overflow-x:hidden;padding:22px;overflow-wrap:anywhere;box-sizing:border-box;box-shadow:0 20px 60px rgba(0,0,0,.4)"><div style="display:flex;justify-content:space-between;align-items:center"><h3 style="margin:0">הוספת טבלה מקושרת לשירות קיים</h3><button id="ex-x">✕</button></div><div id="ex-body"></div></div>';
    document.body.appendChild(ov);
    const body = ov.querySelector('#ex-body'), close = () => { sess = null; ov.remove(); };
    ov.querySelector('#ex-x').onclick = close;
    const inp = 'style="width:100%;box-sizing:border-box;margin:2px 0 8px;padding:8px;border:1px solid #CBD5E1;border-radius:8px"';
    const tableEnts = (S.entities || []).filter((e) => GEO.indexOf(e.kind) < 0);
    const dep = (S.deployments || []).filter((d) => d && (d.serviceUrl || d.itemId)).slice(-1)[0];

    const loginView = () => {
      body.innerHTML = '<p style="color:#475569;font-size:13px;line-height:1.6">התחברות עם שם משתמש וסיסמה של הארגון שבו נמצא השירות (הבעלים או אדמין). הפרטים לא נשמרים ולא נשלחים לשום מקום חוץ מ-ArcGIS. לא נתמכים חשבונות עם MFA או SSO.</p><label>כתובת הארגון</label><input id="ex-p" ' + inp + ' value="' + esc(localStorage.getItem('agol-pub-portal') || 'https://www.arcgis.com') + '" dir="ltr"><label>שם משתמש</label><input id="ex-u" ' + inp + ' dir="ltr"><label>סיסמה</label><input id="ex-w" type="password" ' + inp + ' dir="ltr"><div id="ex-st" style="color:#B91C1C;min-height:20px;font-size:13px"></div><button id="ex-go" class="primary">התחבר</button>';
      const go = async () => {
        const st = $('ex-st'); st.style.color = '#475569'; st.textContent = 'מתחבר…';
        try { sess = await window.AgolPub.login($('ex-p').value, $('ex-u').value.trim(), $('ex-w').value); try { localStorage.setItem('agol-pub-portal', sess.portal); } catch (e) { /* */ } $('ex-w').value = ''; svcView(); }
        catch (e) { st.style.color = '#B91C1C'; st.textContent = 'ההתחברות נכשלה: ' + e.message; }
      };
      $('ex-go').onclick = go; $('ex-w').onkeydown = (e) => { if (e.key === 'Enter') go(); };
    };

    const svcView = () => {
      if (!tableEnts.length) { body.innerHTML = '<p>בסכמה הפעילה אין ישות מסוג טבלה. מוסיפים קודם טבלה בכלי (עם השדות והדומיינים), ואז חוזרים לכאן.</p>'; return; }
      body.innerHTML = '<p style="color:#166534;font-size:13px">מחובר כ-<b dir="ltr">' + esc(sess.user) + '</b>' + (sess.org ? ' בארגון <b>' + esc(sess.org) + '</b>' : '') + '</p>' +
        '<label>השירות הקיים (קישור לפריט, מזהה פריט או כתובת FeatureServer)</label><input id="ex-svc" ' + inp + ' dir="ltr" value="' + esc(dep ? (dep.itemId || dep.serviceUrl) : '') + '"><button id="ex-rd" class="primary">קרא את השירות</button><div id="ex-msg" style="margin-top:8px"></div><div id="ex-form"></div>';
      $('ex-rd').onclick = async () => {
        const m = $('ex-msg'); m.style.color = '#475569'; m.textContent = 'קורא…'; $('ex-form').innerHTML = '';
        try { svc = await inspect(sess, $('ex-svc').value); m.textContent = ''; formView(); }
        catch (e) { m.style.color = '#B91C1C'; m.textContent = e.message; }
      };
    };

    const formView = () => {
      const opt = (arr) => arr.map((x) => '<option value="' + esc(x.id) + '">' + esc(x.name) + ' (' + esc(x.id) + ')</option>').join('');
      const parents = svc.layers.concat(svc.tables);
      const pre = (S.relationships || []).find((r) => parents.some((p) => p.name === r.origin) && tableEnts.some((t) => t.name === r.destination));
      $('ex-form').innerHTML = '<p style="font-size:13px;color:#475569">נקרא: <b>' + esc(svc.name) + '</b> · ' + svc.layers.length + ' שכבות, ' + svc.tables.length + ' טבלאות' + (svc.sync ? ' · <span style="color:#B45309">מופעל Sync (ייתכנו מגבלות בשינוי סכמה)</span>' : '') + '</p>' +
        '<label>הטבלה להוספה (מהסכמה בכלי)</label><select id="ex-ent" ' + inp + '>' + tableEnts.map((t) => '<option value="' + esc(t.name) + '"' + (pre && pre.destination === t.name ? ' selected' : '') + '>' + esc(t.alias || t.name) + ' (' + esc(t.name) + ')</option>').join('') + '</select>' +
        '<label>לקשר אל השכבה</label><select id="ex-par" ' + inp + '>' + opt(parents) + '</select>' +
        '<div style="display:grid;grid-template-columns:1fr 1fr;gap:0 10px"><div><label>שם הקשר מהאב</label><input id="ex-rn" ' + inp + ' placeholder="ברירת מחדל מהסכמה"></div><div><label>שם הקשר מהטבלה</label><input id="ex-bn" ' + inp + ' placeholder="ברירת מחדל מהסכמה"></div></div>' +
        '<label style="display:flex;gap:6px;align-items:center;font-size:13px"><input type="checkbox" id="ex-cmp"> Composite (מחיקת רשומת אב מוחקת את הרשומות הקשורות)</label>' +
        '<div id="ex-sum" style="margin:8px 0"></div><div id="ex-log" style="font-size:13px;line-height:1.7;margin:8px 0"></div>' +
        '<div style="display:flex;gap:8px;flex-wrap:wrap"><button id="ex-pv">תצוגה מקדימה (JSON)</button><button id="ex-mk" class="primary">הוסף את הטבלה לשירות</button></div><div id="ex-out"></div>';
      if (pre) { const p = parents.find((x) => x.name === pre.origin); if (p) $('ex-par').value = String(p.id); }
      const cur = () => buildExtension(S, svc, { entity: $('ex-ent').value, parentId: $('ex-par').value, relName: $('ex-rn').value.trim(), backName: $('ex-bn').value.trim(), composite: $('ex-cmp').checked });
      const sum = () => {
        const x = cur();
        $('ex-sum').innerHTML = x.ok ? '<div style="font-size:13px;line-height:1.7">תתווסף טבלה <b dir="ltr">' + esc(x.table.name) + '</b> (' + x.table.fields.length + ' שדות) עם קשר 1:N מ-<b dir="ltr">' + esc(x.parent.name) + '</b> ‏(<span dir="ltr">' + esc(x.key) + ' ← ' + esc(x.fk) + '</span>). שום דבר קיים לא ישונה ולא יימחק.</div>' + (x.warn.length ? '<div style="color:#B45309;font-size:12px;margin-top:4px">' + x.warn.map(esc).join('<br>') + '</div>' : '') : '<div style="color:#B91C1C;font-size:13px">' + x.errs.map(esc).join('<br>') + '</div>';
        $('ex-mk').disabled = !x.ok;
      };
      ['ex-ent', 'ex-par', 'ex-cmp'].forEach((i) => { $(i).onchange = sum; }); ['ex-rn', 'ex-bn'].forEach((i) => { $(i).oninput = sum; });
      sum();
      $('ex-pv').onclick = () => { const x = cur(); $('ex-out').innerHTML = x.ok ? '<textarea readonly dir="ltr" style="width:100%;height:240px;margin-top:8px;font:11px monospace">' + esc(JSON.stringify({ POST: svc.admin + '/addToDefinition', tables: [x.table], then_relationships: [{ layerId: x.parent.id, relationships: [x.relOrigin] }, { layerId: x.newId + ' (מזהה סופי נקבע בשרת)', relationships: [x.relDest] }] }, null, 2)) + '</textarea>' : ''; };
      $('ex-mk').onclick = async () => {
        const x = cur(); if (!x.ok) return;
        if (!confirm('תתווסף הטבלה "' + x.table.name + '" לשירות "' + svc.name + '" בארגון ' + (sess.org || sess.portal) + ', עם קשר אל "' + x.parent.name + '". להמשיך?')) return;
        $('ex-mk').disabled = true; $('ex-pv').disabled = true; const lg = $('ex-log'); lg.innerHTML = '';
        const log = (t) => { lg.insertAdjacentHTML('beforeend', '✓ ' + esc(t) + '<br>'); };
        try {
          const r = await extend(sess, svc, x, log);
          try { /* רישום בסכמה: הטבלה שנוספה לשירות */
            const d = (S.deployments || []).find((q) => q && ((svc.itemId && q.itemId === svc.itemId) || (q.serviceUrl && q.serviceUrl.replace(/\/\d+$/, '').replace(/\/+$/, '') === svc.base)));
            if (d) { d.items = (d.items || []).filter((i) => i.entity !== x.table.name).concat([{ entity: x.table.name, id: r.tableId }]); d.extendedAt = new Date().toISOString(); if (D.save) D.save(); log('הטבלה נרשמה בפרסום של הפרויקט (S.deployments). לשמירה בקובץ: "שמור לתיקייה", ואז Commit ו-Push'); }
          } catch (e2) { log('ההוספה הצליחה, אך הרישום בסכמה נכשל: ' + e2.message); }
          if (r.relErrors.length) lg.insertAdjacentHTML('beforeend', '<span style="color:#B45309">הטבלה נוספה, אך הקשר לא הושלם (' + esc(r.relErrors.join(' | ')) + '). אפשר להגדיר את הקשר ידנית ב-Pro (Create Relationship Class).</span><br>');
          lg.insertAdjacentHTML('beforeend', '<b style="color:#166534">הסתיים.</b> מזהה הטבלה בשירות: ' + esc(r.tableId) + '. כדי שהטבלה תופיע במפות ובאפליקציות קיימות יש להוסיף אותה בהן (Map Viewer ← Add ← הטבלה).' + (svc.itemId ? '<br><a target="_blank" rel="noopener" href="' + esc(sess.portal + '/home/item.html?id=' + svc.itemId) + '">פתח את הפריט ב-AGOL</a>' : ''));
        } catch (e) { lg.insertAdjacentHTML('beforeend', '<span style="color:#B91C1C">נכשל: ' + esc(e.message) + '</span>' + (e.partial ? '<br>הטבלה כבר נוספה לשירות. בדוק את הפריט לפני ניסיון נוסף.' : '')); $('ex-mk').disabled = false; $('ex-pv').disabled = false; }
      };
    };
    loginView();
  }
  window.AgolExtend = { buildExtension, inspect, extend, open };
  const b = $('b-extend'); if (b) b.onclick = () => { const p = $('menu-pop'); if (p) p.hidden = true; open(); };
})();
