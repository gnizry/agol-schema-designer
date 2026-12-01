/* ממשק נתונים משותף ללוח "שאלות ללקוח" (גרסת השותפים של מעצב הסכמות).
   נפרס כ-Web App (Execute as: Me, Who has access: Anyone). הגישה מוגנת במפתח (TOKEN) שנוצר ב-setup ומשובץ בקישור האישי.
   הנתונים נשמרים בגיליון Google שנוצר אוטומטית: שאלות, תגובות, משימות. הוראות התקנה: apps-script/README.md */

var TABS = {
  Q: { name: 'שאלות', cols: ['id', 'topic', 'text', 'proposal', 'status', 'answer', 'date', 'by', 'updated'] },
  C: { name: 'תגובות', cols: ['id', 'qid', 'by', 'text', 'ts'] },
  A: { name: 'משימות', cols: ['id', 'qid', 'title', 'owner', 'due', 'status', 'by', 'created', 'done'] }
};
var STATUSES = { Q: ['open', 'asked', 'answered', 'deferred'], A: ['open', 'done'] };
var Q_FIELDS = ['topic', 'text', 'proposal', 'status', 'answer', 'date'];
var A_FIELDS = ['title', 'owner', 'due', 'status', 'qid'];

function setup() {
  var props = PropertiesService.getScriptProperties();
  var ss, sid = props.getProperty('SHEET_ID');
  if (sid) ss = SpreadsheetApp.openById(sid);
  else { ss = SpreadsheetApp.create('סקר שילוט - שאלות ללקוח (נתונים)'); props.setProperty('SHEET_ID', ss.getId()); }
  Object.keys(TABS).forEach(function (k) {
    var t = TABS[k], sh = ss.getSheetByName(t.name) || ss.insertSheet(t.name);
    if (sh.getLastRow() < 1) { sh.getRange(1, 1, 1, t.cols.length).setValues([t.cols]); sh.setFrozenRows(1); }
    sh.getRange(1, 1, sh.getMaxRows(), t.cols.length).setNumberFormat('@'); // טקסט בלבד: מונע המרת תאריכים אוטומטית
    sh.setRightToLeft(true);
  });
  ['Sheet1', 'גיליון1'].forEach(function (n) { var s = ss.getSheetByName(n); if (s && ss.getSheets().length > 1) ss.deleteSheet(s); });
  if (!props.getProperty('TOKEN')) props.setProperty('TOKEN', Utilities.getUuid().replace(/-/g, '') + Utilities.getUuid().replace(/-/g, ''));
  Logger.log('גיליון הנתונים: ' + ss.getUrl());
  Logger.log('מפתח גישה (TOKEN): ' + props.getProperty('TOKEN'));
}

function doGet(e) {
  try { auth_(e.parameter && e.parameter.k); return out_(state_()); } catch (err) { return out_({ error: String(err.message || err) }); }
}

function doPost(e) {
  var lock = LockService.getScriptLock();
  try {
    var req = JSON.parse((e.postData && e.postData.contents) || '{}');
    auth_(req.k);
    lock.waitLock(20000);
    apply_(req);
    return out_(state_());
  } catch (err) { return out_({ error: String(err.message || err) }); }
  finally { try { lock.releaseLock(); } catch (x) {} }
}

function auth_(k) {
  var t = PropertiesService.getScriptProperties().getProperty('TOKEN');
  if (!t || !k || String(k) !== t) throw new Error('אין הרשאה: מפתח הגישה חסר או שגוי');
}
function out_(o) { return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON); }
function ss_() { return SpreadsheetApp.openById(PropertiesService.getScriptProperties().getProperty('SHEET_ID')); }
function sh_(k) { return ss_().getSheetByName(TABS[k].name); }
function now_() { return new Date().toISOString(); }
function str_(v) { return v instanceof Date ? v.toISOString() : v == null ? '' : String(v); }

function read_(k) {
  var sh = sh_(k), cols = TABS[k].cols, n = sh.getLastRow();
  if (n < 2) return [];
  return sh.getRange(2, 1, n - 1, cols.length).getValues().map(function (r, i) {
    var o = { _row: i + 2 }; cols.forEach(function (c, j) { o[c] = str_(r[j]); }); return o;
  }).filter(function (o) { return o.id; });
}
function state_() {
  var strip = function (L) { return L.map(function (o) { var c = {}; Object.keys(o).forEach(function (p) { if (p !== '_row') c[p] = o[p]; }); return c; }); };
  return { q: strip(read_('Q')), c: strip(read_('C')), a: strip(read_('A')), now: now_() };
}
function write_(k, obj, row) {
  var sh = sh_(k), cols = TABS[k].cols, vals = [cols.map(function (c) { return obj[c] == null ? '' : String(obj[c]); })];
  if (row) sh.getRange(row, 1, 1, cols.length).setValues(vals); else sh.appendRow(vals[0]);
}
function find_(k, id) { var L = read_(k); for (var i = 0; i < L.length; i++) if (L[i].id === id) return L[i]; return null; }
function newId_(p) { return p + '-' + Utilities.getUuid().replace(/-/g, '').slice(0, 8); }
function clean_(v, max) { return String(v == null ? '' : v).slice(0, max || 4000); }

function apply_(r) {
  var by = clean_(r.by, 40) || '?', op = r.op, o, f, k;
  if (op === 'upsertQ') {
    o = find_('Q', clean_(r.id, 40)); f = r.fields || {};
    if (!r.id) throw new Error('חסר מזהה שאלה');
    if (f.status && STATUSES.Q.indexOf(f.status) < 0) throw new Error('סטטוס לא חוקי');
    var row = o ? o._row : 0; o = o || { id: clean_(r.id, 40) };
    Q_FIELDS.forEach(function (c) { if (f[c] !== undefined) o[c] = clean_(f[c]); });
    o.by = by; o.updated = now_(); write_('Q', o, row);
  } else if (op === 'addC') {
    if (!clean_(r.text).trim()) throw new Error('תגובה ריקה');
    write_('C', { id: newId_('C'), qid: clean_(r.qid, 40), by: by, text: clean_(r.text), ts: now_() });
  } else if (op === 'delC') {
    o = find_('C', r.id); if (o) sh_('C').deleteRow(o._row);
  } else if (op === 'addA') {
    if (!clean_(r.title).trim()) throw new Error('משימה ללא כותרת');
    write_('A', { id: newId_('A'), qid: clean_(r.qid, 40), title: clean_(r.title, 300), owner: clean_(r.owner, 40), due: clean_(r.due, 10), status: 'open', by: by, created: now_(), done: '' });
  } else if (op === 'setA') {
    o = find_('A', r.id); if (!o) throw new Error('משימה לא נמצאה'); f = r.fields || {};
    if (f.status && STATUSES.A.indexOf(f.status) < 0) throw new Error('סטטוס לא חוקי');
    A_FIELDS.forEach(function (c) { if (f[c] !== undefined) o[c] = clean_(f[c], c === 'title' ? 300 : 40); });
    if (f.status === 'done') o.done = now_(); else if (f.status === 'open') o.done = '';
    write_('A', o, o._row);
  } else if (op === 'delA') {
    o = find_('A', r.id); if (o) sh_('A').deleteRow(o._row);
  } else throw new Error('פעולה לא מוכרת');
}
