/* לוח "שאלות ללקוח" משותף (גרסת שותפים). הצגה ועריכה של שאלות, תגובות ו-action items מול גיליון Google דרך Apps Script (apps-script/questions-api.gs).
   הגדרה: S.meta.board = { url: "<כתובת ה-Web App>", people: ["<שם>", ...] }. מפתח הגישה מגיע בקישור האישי (#k=...) ונשמר בדפדפן.
   בלי מפתח או בלי כתובת: העמוד נשאר קריאה-בלבד מתוך קובץ הסכמה (Mgmt.questions). העותק הציבורי לא כולל את השאלות ואת השמות: "פרסם לשותפים" מעביר אותם קודם לגיליון המוגן (sync), והלוח טוען אותם משם במפתח. */
(function () {
  const esc = (s) => String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  const ST = { open: 'פתוחה', asked: 'הועלתה ללקוח', answered: 'נענתה', deferred: 'נדחתה' };
  const ST_C = { open: '#D97706', asked: '#2563EB', answered: '#16A34A', deferred: '#64748B' };
  const st = { S: null, people: [], loaded: false, err: '', q: {}, c: [], a: [], filter: 'open', topic: '', ts: 0, busy: 0, newQ: false };
  let timer = null, sig = '';
  const board = (S) => (S && S.meta && S.meta.board) || null;
  const keyGet = () => { try { const m = /[#&]k=([A-Za-z0-9]+)/.exec(location.hash); if (m) { localStorage.setItem('qb_key', m[1]); history.replaceState(null, '', location.pathname + location.search); } return localStorage.getItem('qb_key') || ''; } catch (e) { return ''; } };
  const META = '_board'; // שורה שמורה בגיליון השאלות: רשימת האנשים, לא שאלה
  const people = () => { const b = board(st.S).people || []; if (b.length) return b; if (st.people.length) return st.people; return Array.from(new Set(st.a.map((a) => a.owner).concat(me()).filter(Boolean))); };
  const me = () => { try { return localStorage.getItem('qb_name') || ''; } catch (e) { return ''; } };
  const today = () => new Date().toISOString().slice(0, 10);
  const fmt = (iso) => { if (!iso) return ''; const d = new Date(iso); if (isNaN(d)) return esc(iso); return d.toLocaleDateString('he-IL') + ' ' + d.toLocaleTimeString('he-IL', { hour: '2-digit', minute: '2-digit' }); };
  const ago = (t) => { if (!t) return ''; const s = Math.round((Date.now() - t) / 1000); return s < 10 ? 'עכשיו' : s < 60 ? 'לפני ' + s + ' שניות' : 'לפני ' + Math.round(s / 60) + ' דקות'; };

  function enabled(S) { const b = board(S); return !!(window.__VIEW_ONLY && b && b.url && keyGet()); }
  function configured(S) { const b = board(S); return !!(b && b.url); }

  /* שאלה אפקטיבית: נוסח והצעה מהסכמה, סטטוס/תשובה מהגיליון אם קיימים. שאלות שנוספו בלוח (אין בסכמה) באות מהגיליון בלבד */
  function list() {
    const base = (st.S.questions || []).map((q) => ({ id: q.id, topic: q.topic, text: q.q, proposal: q.proposal, status: q.status || 'open', answer: q.answer || '', date: q.date || '', fromSchema: true }));
    const ids = {}; base.forEach((q) => { ids[q.id] = q; });
    Object.keys(st.q).forEach((id) => { const r = st.q[id], b = ids[id]; if (b) { ['status', 'answer', 'date'].forEach((p) => { if (r[p] !== '' && r[p] != null) b[p] = r[p]; }); b.by = r.by; b.updated = r.updated; } else base.push({ id, topic: r.topic, text: r.text, proposal: r.proposal, status: r.status || 'open', answer: r.answer, date: r.date, by: r.by, updated: r.updated }); });
    const added = (q) => (/^N-/.test(q.id) ? 1 : 0);
    return base.sort((x, y) => added(x) - added(y) || String(x.id).localeCompare(String(y.id), 'en', { numeric: true }));
  }
  const idx = (L) => { const m = {}; L.forEach((o) => { m[o.id] = o; }); return m; };

  async function api(body) {
    const b = board(st.S), k = keyGet();
    const r = body ? await fetch(b.url, { method: 'POST', body: JSON.stringify(Object.assign({ k, by: me() }, body)) }) : await fetch(b.url + (b.url.indexOf('?') < 0 ? '?' : '&') + 'k=' + encodeURIComponent(k) + '&t=' + Date.now());
    const j = await r.json(); if (j.error) throw new Error(j.error); return j;
  }
  function take(j) { st.q = {}; st.people = []; (j.q || []).forEach((r) => { if (r.id === META) { try { st.people = JSON.parse(r.text) || []; } catch (e) { /* */ } } else st.q[r.id] = r; }); st.c = j.c || []; st.a = j.a || []; st.loaded = true; st.err = ''; st.ts = Date.now(); }
  async function load(quiet) {
    try { take(await api()); } catch (e) { st.err = String(e.message || e); if (/הרשאה/.test(st.err)) { try { localStorage.removeItem('qb_key'); } catch (x) {} } }
    const s = JSON.stringify([st.q, st.c, st.a, st.err]);
    if (!quiet || s !== sig) { sig = s; if (!editing()) draw(); }
  }
  async function send(body) {
    st.busy++; draw(true);
    try { take(await api(body)); sig = JSON.stringify([st.q, st.c, st.a, st.err]); } catch (e) { st.err = String(e.message || e); alert('השמירה נכשלה: ' + st.err); await load(); }
    st.busy--; draw();
  }
  /* העברת נוסח השאלות ורשימת האנשים מהסכמה המלאה לגיליון (לפני פרסום). סטטוס, תשובה ותאריך שכבר נרשמו בלוח לא נדרסים. */
  const ST_MAP = { decided: 'answered', waiting: 'asked' };
  async function sync(S, progress) {
    st.S = S;
    if (!keyGet()) {
      const v = (prompt('כדי לעדכן את לוח השאלות, הדבק את הקישור האישי ללוח (או את המפתח):') || '').trim(), m = /[#&]k=([A-Za-z0-9]+)/.exec(v) || /^([A-Za-z0-9]+)$/.exec(v);
      if (!m) throw new Error('חסר מפתח ללוח.');
      localStorage.setItem('qb_key', m[1]);
    }
    try { take(await api()); } catch (e) { if (/הרשאה/.test(String(e.message))) localStorage.removeItem('qb_key'); throw e; }
    const todo = [], ppl = board(S).people || [];
    (S.questions || []).forEach((q) => {
      const r = st.q[q.id] || {}, f = {}, src = { topic: q.topic, text: q.q, proposal: q.proposal };
      Object.keys(src).forEach((p) => { const v = String(src[p] || '').slice(0, 4000); if (v !== (r[p] || '')) f[p] = v; });
      if (!r.status) { const s = ST_MAP[q.status] || q.status; f.status = ST[s] ? s : 'open'; }
      if (!r.answer && q.answer) f.answer = q.answer;
      if (!r.date && q.date) f.date = q.date;
      if (Object.keys(f).length) todo.push({ op: 'upsertQ', id: q.id, by: r.by || 'סכמה', fields: f });
    });
    const n = todo.length;
    if (ppl.length && JSON.stringify(ppl) !== JSON.stringify(st.people)) todo.push({ op: 'upsertQ', id: META, by: 'סכמה', fields: { text: JSON.stringify(ppl) } });
    for (let i = 0; i < todo.length; i++) { if (progress) progress(i + 1, todo.length); take(await api(todo[i])); }
    const bad = (S.questions || []).filter((q) => q.q && !(st.q[q.id] && st.q[q.id].text)).length;
    if (bad) throw new Error(bad + ' שאלות לא נשמרו בגיליון.');
    return n;
  }
  const editing = () => { const el = document.activeElement, root = document.getElementById('qb-root'); return !!(root && el && root.contains(el) && /^(TEXTAREA|INPUT)$/.test(el.tagName) && el.value); };

  /* ---------- תצוגה ---------- */
  const pill = (t, c) => `<span style="display:inline-block;background:${c}1A;color:${c};border:1px solid ${c}55;border-radius:12px;padding:1px 10px;font-size:12px;font-weight:700">${esc(t)}</span>`;
  function actionRow(a) {
    const over = a.status !== 'done' && a.due && a.due < today();
    return `<div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;padding:6px 0;border-bottom:1px solid #F1F5F9"><input type="checkbox" ${a.status === 'done' ? 'checked' : ''} onchange="QB.done('${a.id}',this.checked)"><span style="flex:1 1 200px;${a.status === 'done' ? 'text-decoration:line-through;color:#94A3B8' : ''}">${esc(a.title)}</span>
      <select onchange="QB.setA('${a.id}','owner',this.value)">${people().map((p) => `<option ${p === a.owner ? 'selected' : ''}>${esc(p)}</option>`).join('')}${a.owner && people().indexOf(a.owner) < 0 ? `<option selected>${esc(a.owner)}</option>` : ''}</select>
      <input type="date" value="${esc(a.due)}" style="${over ? 'border-color:#DC2626;color:#DC2626' : ''}" onchange="QB.setA('${a.id}','due',this.value)">
      <button class="mini danger" title="מחיקה" onclick="QB.delA('${a.id}')">✕</button></div>`;
  }
  function qCard(q) {
    const cs = st.c.filter((c) => c.qid === q.id), as = st.a.filter((a) => a.qid === q.id), open = as.filter((a) => a.status !== 'done').length;
    const stSel = `<select onchange="QB.status('${q.id}',this.value)">${Object.keys(ST).map((k) => `<option value="${k}" ${k === q.status ? 'selected' : ''}>${ST[k]}</option>`).join('')}</select>`;
    return `<div class="card" style="margin-bottom:10px;border-right:4px solid ${ST_C[q.status] || '#94A3B8'}">
      <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap"><b>${esc(q.id)}</b>${q.topic ? `<span style="background:#EEF2FF;border-radius:12px;padding:1px 10px;font-size:12px">${esc(q.topic)}</span>` : ''}${stSel}${open ? pill(open + ' משימות פתוחות', '#B45309') : ''}<span style="margin-inline-start:auto;font-size:12px;color:#64748B">${q.updated ? 'עודכן ' + fmt(q.updated) + (q.by ? ' · ' + esc(q.by) : '') : ''}</span></div>
      <div style="margin-top:6px;font-size:15px;line-height:1.55">${esc(q.text)}</div>
      ${q.proposal ? `<div style="margin-top:6px;background:#F8FAFC;border:1px solid #E2E8F0;border-radius:8px;padding:6px 10px;font-size:14px"><b>הצעה:</b> ${esc(q.proposal)}</div>` : ''}
      <label style="display:block;margin-top:8px;font-size:13px;color:#475569">תשובת הלקוח / החלטה${q.date ? ' (' + esc(q.date) + ')' : ''}</label>
      <textarea rows="2" style="width:100%;box-sizing:border-box" onchange="QB.answer('${q.id}',this.value)">${esc(q.answer)}</textarea>
      <details style="margin-top:8px" ${cs.length ? 'open' : ''}><summary style="cursor:pointer;font-weight:700">תגובות (${cs.length})</summary>
        ${cs.map((c) => `<div style="padding:6px 0;border-bottom:1px solid #F1F5F9"><div style="font-size:12px;color:#64748B"><b>${esc(c.by)}</b> · ${fmt(c.ts)} ${c.by === me() ? `<a href="javascript:void(0)" onclick="QB.delC('${c.id}')" style="color:#DC2626;margin-inline-start:8px">מחיקה</a>` : ''}</div><div style="white-space:pre-wrap">${esc(c.text)}</div></div>`).join('')}
        <div style="display:flex;gap:6px;margin-top:6px"><input type="text" id="qc-${q.id}" placeholder="הוספת תגובה…" style="flex:1" onkeydown="if(event.key==='Enter')QB.addC('${q.id}')"><button class="mini" onclick="QB.addC('${q.id}')">שלח</button></div></details>
      <details style="margin-top:6px" ${as.length ? 'open' : ''}><summary style="cursor:pointer;font-weight:700">Action items (${as.length})</summary>
        ${as.map(actionRow).join('')}
        <div style="display:flex;gap:6px;flex-wrap:wrap;margin-top:6px"><input type="text" id="qa-${q.id}" placeholder="מה צריך לברר או לעשות…" style="flex:1 1 220px" onkeydown="if(event.key==='Enter')QB.addA('${q.id}')"><select id="qo-${q.id}">${people().map((p) => `<option ${p === me() ? 'selected' : ''}>${esc(p)}</option>`).join('')}</select><input type="date" id="qd-${q.id}"><button class="mini" onclick="QB.addA('${q.id}')">+ משימה</button></div></details></div>`;
  }
  function actionsView() {
    const byQ = idx(list()), L = st.a.slice().sort((x, y) => (x.status === 'done') - (y.status === 'done') || (x.due || '9') .localeCompare(y.due || '9'));
    const group = (p) => { const rows = L.filter((a) => a.owner === p); return `<div class="card" style="margin-bottom:10px"><b>${esc(p)}</b> (${rows.filter((a) => a.status !== 'done').length} פתוחים)${rows.map((a) => `<div>${actionRow(a)}<div style="font-size:12px;color:#64748B;margin:-2px 0 4px">${a.qid ? esc(a.qid) + (byQ[a.qid] ? ': ' + esc(String(byQ[a.qid].text).slice(0, 70)) : '') : 'כללי'}</div></div>`).join('') || '<div style="color:#64748B;margin-top:6px">אין משימות.</div>'}</div>`; };
    return people().map(group).join('') + `<div class="card"><b>משימה כללית (לא קשורה לשאלה)</b><div style="display:flex;gap:6px;flex-wrap:wrap;margin-top:6px"><input type="text" id="qa-" placeholder="מה צריך לעשות…" style="flex:1 1 220px"><select id="qo-">${people().map((p) => `<option ${p === me() ? 'selected' : ''}>${esc(p)}</option>`).join('')}</select><input type="date" id="qd-"><button class="mini" onclick="QB.addA('')">+ משימה</button></div></div>`;
  }
  function newQForm() {
    return `<div class="card" style="margin-bottom:10px"><b>שאלה חדשה</b><div style="display:grid;gap:6px;margin-top:6px"><input type="text" id="nq-topic" placeholder="נושא"><textarea id="nq-text" rows="2" placeholder="השאלה"></textarea><textarea id="nq-prop" rows="2" placeholder="הצעה (אופציונלי)"></textarea><div><button onclick="QB.addQ()">הוספה</button> <button class="mini" onclick="QB.set('newQ',false)">ביטול</button></div></div></div>`;
  }
  function html() {
    if (!st.loaded) return `<div class="card">${st.err ? `<span style="color:#DC2626">${esc(st.err)}</span>` : 'טוען מהגיליון…'}</div>`;
    if (!me()) return `<div class="card"><b>מי אתה?</b><div style="margin-top:8px;display:flex;gap:8px">${people().map((p) => `<button onclick="QB.name('${esc(p)}')">${esc(p)}</button>`).join('') || '<input type="text" id="qb-who" placeholder="השם שלך"><button onclick="QB.name(document.getElementById(\'qb-who\').value.trim())">כניסה</button>'}</div><div style="font-size:12px;color:#64748B;margin-top:6px">השם נשמר בדפדפן ומופיע ליד כל שינוי ותגובה.</div></div>`;
    const L = list(), cnt = (s) => L.filter((q) => q.status === s).length, openA = st.a.filter((a) => a.status !== 'done');
    const topics = Array.from(new Set(L.map((q) => q.topic).filter(Boolean)));
    const shown = L.filter((q) => (st.filter === 'all' || st.filter === q.status) && (!st.topic || q.topic === st.topic));
    const tab = (k, l) => `<button class="${st.filter === k ? 'on' : ''}" onclick="QB.set('filter','${k}')">${l}</button>`;
    const sum = people().map((p) => p + ': ' + openA.filter((a) => a.owner === p).length).join(' · ');
    return `<div class="card" style="margin-bottom:10px;display:flex;gap:10px;align-items:center;flex-wrap:wrap"><span>מחובר כ-<b>${esc(me())}</b> <a href="javascript:void(0)" onclick="QB.name('')" style="font-size:12px">החלפה</a></span><span style="color:#64748B;font-size:13px">משימות פתוחות: ${esc(sum)}</span><span style="margin-inline-start:auto;font-size:12px;color:#64748B">${st.busy ? 'שומר…' : 'עודכן ' + ago(st.ts)} ${st.err ? `<b style="color:#DC2626">${esc(st.err)}</b>` : ''} <button class="mini" onclick="QB.reload()">↻ רענון</button></span></div>
      <div class="tabs">${tab('open', 'פתוחות (' + cnt('open') + ')')}${tab('asked', 'אצל הלקוח (' + cnt('asked') + ')')}${tab('answered', 'נענו (' + cnt('answered') + ')')}${tab('deferred', 'נדחו (' + cnt('deferred') + ')')}${tab('actions', 'משימות (' + openA.length + ')')}${tab('all', 'הכל (' + L.length + ')')}</div>
      ${st.filter === 'actions' ? '' : `<div style="margin:8px 0;display:flex;gap:8px;flex-wrap:wrap"><select onchange="QB.set('topic',this.value)"><option value="">כל הנושאים</option>${topics.map((t) => `<option ${t === st.topic ? 'selected' : ''}>${esc(t)}</option>`).join('')}</select><button class="mini" onclick="QB.set('newQ',true)">+ שאלה חדשה</button></div>`}
      ${st.newQ ? newQForm() : ''}${st.filter === 'actions' ? actionsView() : shown.map(qCard).join('') || '<div class="card" style="color:#64748B">אין שאלות בסינון הזה.</div>'}`;
  }
  const CSS = '<style>#qb-root select,#qb-root input[type=date],#qb-root input[type=checkbox]{width:auto!important;display:inline-block;margin:0}#qb-root input[type=checkbox]{transform:scale(1.25)}#qb-root .tabs{flex-wrap:wrap}</style>';
  function draw() { const root = document.getElementById('qb-root'); if (root) root.innerHTML = CSS + html(); }

  /* ---------- API ציבורי ---------- */
  window.QB = {
    set(k, v) { st[k] = v; draw(); }, reload() { return load(); },
    name(n) { try { localStorage.setItem('qb_name', n); } catch (e) {} if (n) window.QBoard.after(st.S); else draw(); },
    status(id, v) { const f = { status: v }; if (v === 'answered') f.date = today(); return send({ op: 'upsertQ', id, fields: f }); },
    answer(id, v) { return send({ op: 'upsertQ', id, fields: { answer: v } }); },
    addC(qid) { const el = document.getElementById('qc-' + qid), t = el && el.value.trim(); if (t) return send({ op: 'addC', qid, text: t }); },
    delC(id) { if (confirm('למחוק את התגובה?')) return send({ op: 'delC', id }); },
    addA(qid) { const t = (document.getElementById('qa-' + qid) || {}).value; if (!t || !t.trim()) return; return send({ op: 'addA', qid, title: t.trim(), owner: (document.getElementById('qo-' + qid) || {}).value || me(), due: (document.getElementById('qd-' + qid) || {}).value || '' }); },
    setA(id, p, v) { return send({ op: 'setA', id, fields: { [p]: v } }); },
    done(id, on) { return send({ op: 'setA', id, fields: { status: on ? 'done' : 'open' } }); },
    delA(id) { if (confirm('למחוק את המשימה?')) return send({ op: 'delA', id }); },
    addQ() { const v = (i) => (document.getElementById(i) || {}).value || '', t = v('nq-text').trim(); if (!t) return; const ids = list().map((q) => q.id), n = ids.filter((i) => /^N-/.test(i)).length + 1; st.newQ = false; return send({ op: 'upsertQ', id: 'N-' + String(n).padStart(3, '0'), fields: { topic: v('nq-topic'), text: t, proposal: v('nq-prop'), status: 'open' } }); }
  };

  window.QBoard = {
    enabled, configured, sync,
    page(S) { st.S = S; return '<div id="qb-root"></div>'; },
    after(S) { st.S = S; if (!enabled(S)) { draw(); return; } draw(); load(); clearInterval(timer); timer = setInterval(() => { if (document.getElementById('qb-root')) load(true); else clearInterval(timer); }, 30000); }
  };
})();
