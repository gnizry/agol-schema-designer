/* בדיקת לוגיקה טהורה של js/extend.js (בלי רשת ובלי דפדפן): node tools/test-extend.js */
const fs = require('fs'), path = require('path'), vm = require('vm'), assert = require('assert');
const root = path.join(__dirname, '..');
const win = {}; const ctx = { window: win, document: { getElementById: () => null }, location: { origin: 'file://' }, console };
vm.createContext(ctx);
['projects/example.schema.js', 'js/publish.js', 'js/extend.js'].forEach((f) => vm.runInContext(fs.readFileSync(path.join(root, f), 'utf8'), ctx, { filename: f }));
const S = JSON.parse(JSON.stringify(win.SCHEMAS.example)), X = win.AgolExtend;
let n = 0; const t = (name, fn) => { fn(); n++; console.log('ok -', name); };
const svc = (o) => Object.assign({ layers: [{ id: 0, name: 'Signs', globalIdField: 'GlobalID' }], tables: [], relIds: [], editorTracking: true }, o || {});
/* הישות Inspections מהדוגמה נוספת לשירות שבו השכבה נקראת Signs */
const base = { entity: 'Inspections', parentId: 0 };

t('הוספה רגילה: מזהים, קשר דו-צדדי ושדה מפתח', () => {
  const r = X.buildExtension(S, svc(), base);
  assert.ok(r.ok, r.errs.join());
  assert.strictEqual(r.table.name, 'Inspections'); assert.strictEqual(r.newId, 1); assert.strictEqual(r.relId, 0);
  assert.strictEqual(r.relOrigin.role, 'esriRelRoleOrigin'); assert.strictEqual(r.relDest.role, 'esriRelRoleDestination');
  assert.strictEqual(r.relOrigin.relatedTableId, 1); assert.strictEqual(r.relDest.relatedTableId, 0);
  assert.strictEqual(r.relOrigin.keyField, 'GlobalID'); assert.strictEqual(r.relDest.keyField, 'ParentGlobalID');
  assert.ok(r.table.fields.some((f) => f.name === 'ParentGlobalID'));
  assert.strictEqual(JSON.stringify(r.table.relationships), '[]');
});
t('מזהים נבחרים מעל הקיימים (שכבות, טבלאות וקשרים)', () => {
  const r = X.buildExtension(S, svc({ layers: [{ id: 0, name: 'Signs', globalIdField: 'GlobalID' }, { id: 1, name: 'Other', globalIdField: 'GlobalID' }], tables: [{ id: 2, name: 'Old' }], relIds: [0, 3] }), base);
  assert.ok(r.ok); assert.strictEqual(r.newId, 3); assert.strictEqual(r.relId, 4);
});
t('שם טבלה קיים בשירות נחסם (בלי תלות באותיות)', () => {
  const r = X.buildExtension(S, svc({ tables: [{ id: 1, name: 'inspections' }] }), base);
  assert.ok(!r.ok); assert.ok(/כבר קיימת/.test(r.errs[0]));
});
t('שכבה בלי GlobalID נחסמת', () => {
  const r = X.buildExtension(S, svc({ layers: [{ id: 0, name: 'Signs', globalIdField: '' }] }), base);
  assert.ok(!r.ok); assert.ok(/GlobalID/.test(r.errs[0]));
});
t('ישות מסוג שכבה נחסמת, ובחירה חסרה נחסמת', () => {
  assert.ok(!X.buildExtension(S, svc(), { entity: 'Assets', parentId: 0 }).ok);
  assert.ok(!X.buildExtension(S, svc(), { entity: 'Inspections', parentId: 9 }).ok);
  assert.ok(!X.buildExtension(S, svc(), { entity: 'Nope', parentId: 0 }).ok);
});
t('בלי Editor Tracking בשירות: שדות המעקב ו-editFieldsInfo מוסרים עם אזהרה', () => {
  const r = X.buildExtension(S, svc({ editorTracking: false }), base);
  assert.ok(r.ok); assert.ok(!r.table.editFieldsInfo);
  assert.ok(!r.table.fields.some((f) => ['Creator', 'CreationDate', 'Editor', 'EditDate'].indexOf(f.name) >= 0));
  assert.ok(r.warn.some((w) => /Editor Tracking/.test(w)));
  const on = X.buildExtension(S, svc(), base); assert.ok(on.table.editFieldsInfo);
});
t('שמות קשר מותאמים, Composite, ושדה GlobalID בשם אחר באב', () => {
  const r = X.buildExtension(S, svc({ layers: [{ id: 0, name: 'Signs', globalIdField: 'globalid' }] }), Object.assign({ relName: 'A', backName: 'B', composite: true }, base));
  assert.strictEqual(r.relOrigin.name, 'A'); assert.strictEqual(r.relDest.name, 'B'); assert.ok(r.relOrigin.composite && r.relDest.composite);
});
t('הקלט לא משתנה (הסכמה והגדרה לא מזדהמות)', () => {
  const before = JSON.stringify(S); X.buildExtension(S, svc(), base); assert.strictEqual(JSON.stringify(S), before);
});
console.log(n + ' בדיקות עברו');
