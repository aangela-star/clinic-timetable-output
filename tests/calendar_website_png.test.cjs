// 官網用 PNG: always the A4-portrait two-clinic sheet (the print layout) rendered to an image, so
// the clinic website can carry one picture that is the same shape as the printed A4 sheet.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const M = require('../timetable-model.js');
const P = require('../timetable-poster.js');
const V = require('../timetable-view.js');

const repoRoot = path.resolve(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(repoRoot, p), 'utf8');
const META = new Function(`${read('calendar-meta.js')}; return TEST_DATA;`)();
const dual = (topClinicId) => ({ template: 'calendar', format: 'dual', clinicId: 'jin', topClinicId });
const a4 = (clinicId) => ({ template: 'calendar', format: 'a4', clinicId });

test('website export names say 官網, the upper clinic and the month', () => {
  assert.equal(V.webExportName(dual('jin'), '2026-12', META), '官網雙院晉安上十二月');
  assert.equal(V.webExportName(dual('yi'), '2026-12', META), '官網雙院毅安上十二月');
  assert.equal(V.webExportName({ template: 'calendar', format: 'dual', clinicId: 'jin' }, '2026-01', META), '官網雙院晉安上一月');
  assert.throws(() => V.webExportName(dual('jin'), '2026-13', META), /INVALID_MONTH/);
});

test('website export name never collides with the other four export names', () => {
  const all = [
    V.exportName(a4('jin'), '2026-12', META), V.exportName(a4('yi'), '2026-12', META),
    V.exportName(dual('jin'), '2026-12', META), V.exportName(dual('yi'), '2026-12', META),
    V.webExportName(dual('jin'), '2026-12', META), V.webExportName(dual('yi'), '2026-12', META),
  ];
  assert.equal(new Set(all).size, 6);
});

test('website export ignores a single-clinic selection and still uses the two-clinic sheet', () => {
  assert.equal(V.webExportName(a4('yi'), '2026-12', META), '官網雙院晉安上十二月');
});

test('the print layout is A4 portrait shaped (width:height about 1:1.414)', () => {
  const state = M.createSourceMonth(M.init(META), '2026-12', META);
  const r = V.renderPrint(state, '2026-12', META, M, P, dual('jin'));
  const m = /viewBox="0 0 (\d+) (\d+)"/.exec(r.clinics);
  assert.ok(m, 'dual print svg must carry a full-sheet viewBox');
  const ratio = Number(m[2]) / Number(m[1]);
  assert.ok(Math.abs(ratio - Math.SQRT2) < 0.01, `ratio ${ratio}`);
});

test('an incomplete month keeps the non-official stamp on the website image', () => {
  const state = M.createSourceMonth(M.init(META), '2026-11', META);
  const r = V.renderPrint(state, '2026-11', META, M, P, dual('jin'));
  assert.equal(r.complete, false);
  assert.ok(r.clinics.includes('列印草稿：含未公布或待確認，非正式公告'));
});

test('the editor wires the website PNG button to the print layout, name fixed before any await', () => {
  const s = read('calendar-editor.js'), t = read('calendar-template.js');
  assert.ok(t.includes('id=\\"download-png-web\\"'));
  assert.ok(s.includes("$('download-png-web').addEventListener('click',()=>downloadWebPng("));
  const body = s.slice(s.indexOf('async function downloadWebPng'), s.indexOf("$('download-png').addEventListener"));
  assert.match(body, /V\.renderPrint\(state,currentMonth,META,M,P,wv\)/);
  assert.match(body, /wv=\{\.\.\.view,format:'dual'\}/);
  const nameAt = body.indexOf('const name=V.webExportName(');
  assert.ok(nameAt > 0 && nameAt < body.indexOf('await '), 'name must be snapshotted before the first await');
  assert.ok(body.includes("link.download=name+'.png'"));
  assert.ok(body.includes('尚未發布'), 'must say it is downloaded, not published');
});
