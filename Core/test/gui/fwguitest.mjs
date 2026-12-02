// GUI test of the cmsShowWeb client, driven in headless Chrome over the Chrome DevTools protocol.
//
// It uses the UI5 controls the way a user does and checks the result of each step:
//   1. Next Event five times, every press shows a new event
//   2. Event filter: add a collection filter, make it the only active one, ApplyFilters,
//      EnableFilter must show it is on, First Event + Next must visit only the selected events,
//      unticking EnableFilter must give all events again
//   3. Add Collections dialog opens and lists collections
//
// usage: node fwguitest.mjs <client url, e.g. https://localhost:10084/win1/> [outdir]
// env:   CHROME       Chrome/Chromium binary (default: google-chrome, chromium-browser, chromium)
//        FW_FILTER    filter expression (default: $MET.pt()>30)
//        FW_EXPECT    comma separated event numbers the filter must select, e.g. 2,8 (optional)
// needs Node >= 22 (built-in WebSocket) and a fresh cmsShowWeb session: the server keeps
// the event position and the filters of a session between client connections.

import { spawn, spawnSync } from 'node:child_process';
import { writeFileSync, mkdtempSync, mkdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const [url, outdir = 'guitest-out'] = process.argv.slice(2);
if (!url) { console.error('usage: node fwguitest.mjs <client url> [outdir]'); process.exit(2); }
mkdirSync(outdir, { recursive: true });
const chromeBin = process.env.CHROME || ['google-chrome', 'chromium-browser', 'chromium']
  .find(b => spawnSync('which', [b]).status === 0);
if (!chromeBin) { console.error('no Chrome/Chromium found, set CHROME'); process.exit(2); }
const port = 9300 + Math.floor(Math.random() * 500);
const prof = mkdtempSync(join(tmpdir(), 'fwguitest-'));
const chrome = spawn(chromeBin, ['--headless=new', `--remote-debugging-port=${port}`, `--user-data-dir=${prof}`,
  '--ignore-certificate-errors', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--window-size=1600,1000', 'about:blank'], { stdio: 'ignore' });
const sleep = ms => new Promise(r => setTimeout(r, ms));

let ws;
for (let i = 0; i < 50 && !ws; i++) {
  try { const t = await (await fetch(`http://127.0.0.1:${port}/json`)).json(); ws = t.find(x => x.type === 'page')?.webSocketDebuggerUrl; } catch {}
  if (!ws) await sleep(200);
}
const sock = new WebSocket(ws); await new Promise(r => sock.onopen = r);
let id = 0; const pend = new Map(); const errors = [];
sock.onmessage = e => {
  const m = JSON.parse(e.data);
  if (m.id && pend.has(m.id)) { pend.get(m.id)(m); pend.delete(m.id); }
  if (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error')
    errors.push('console.error: ' + m.params.args.map(a => a.value ?? a.description).join(' ').slice(0, 200));
  if (m.method === 'Runtime.exceptionThrown')
    errors.push('EXCEPTION: ' + (m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text).split('\n')[0].slice(0, 200));
};
const send = (method, params = {}) => new Promise(r => { const i = ++id; pend.set(i, r); sock.send(JSON.stringify({ id: i, method, params })); });
const js = async (expr) => {
  const r = await send('Runtime.evaluate', { expression: `(async () => { ${expr} })()`, awaitPromise: true, returnByValue: true });
  if (r.result?.exceptionDetails) throw new Error(r.result.exceptionDetails.exception?.description || r.result.exceptionDetails.text);
  return r.result?.result?.value;
};
const waitFor = async (expr, what, timeoutS = 30) => {
  for (let t = 0; t < timeoutS * 4; t++) { try { const v = await js(expr); if (v) return v; } catch {} await sleep(250); }
  throw new Error(`timeout waiting for ${what}`);
};
const shot = async (name) => { const s = await send('Page.captureScreenshot', { format: 'png' }); writeFileSync(`${outdir}/${name}.png`, Buffer.from(s.result.data, 'base64')); };

// helpers installed in the page
const HELPERS = `
  window.fwt = {
    all: () => sap.ui.core.Element.registry.filter(() => true),
    byId: (s) => fwt.all().find(c => c.getId() === s || c.getId().endsWith('--' + s)),
    evt: () => ['runInput', 'lumiInput', 'eventInput'].map(n => fwt.byId(n)?.getValue()).join(':'),
  };
  return true;`;

const results = [];
const check = (name, ok, detail = '') => { results.push({ name, ok, detail }); console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? '  -- ' + detail : ''}`); };

try {
  await send('Runtime.enable'); await send('Page.enable');
  await send('Page.navigate', { url });
  await waitFor(`return !!(window.sap && sap.ui && sap.ui.core && sap.ui.core.Element && sap.ui.core.Element.registry)`, 'UI5', 60);
  await js(HELPERS);
  const first = await waitFor(`return /\\d+:\\d+:\\d+/.test(fwt.evt()) && fwt.evt()`, 'first event', 90);
  check('client loaded, first event shown', true, first);
  await sleep(3000);
  // start from the first event of the file
  await js(`fwt.byId('beginEvent').firePress(); return true;`);
  await sleep(3000);
  await shot('0-start');

  // 1. next event loop
  const seen = [await js(`return fwt.evt()`)];
  for (let i = 0; i < 5; i++) {
    const before = await js(`return fwt.evt()`);
    await js(`fwt.byId('nextEvent').firePress(); return true;`);
    try {
      const after = await waitFor(`const e = fwt.evt(); return e !== ${JSON.stringify(before)} && e`, 'event change', 30);
      seen.push(after);
    } catch (e) { check(`next event #${i + 1}`, false, e.message); }
  }
  check('next event loop: 5 presses, 5 new events', seen.length === 6 && new Set(seen).size === 6, seen.join(' -> '));
  await sleep(2000);
  await shot('1-after-next-loop');

  // 2. event filter
  await js(`fwt.byId('eventFilter').firePress(); return true;`);
  await waitFor(`const d = fwt.byId('filterDialog'); return d && d.isOpen && d.isOpen()`, 'filter dialog open', 30);
  check('filter dialog opens', true);
  const nRows0 = await waitFor(`const p = fwt.byId('plainPanel'); const t = p && p.getContent().find(c => c.isA('sap.m.Table')); return t ? String(t.getItems().length) : false`, 'filter table', 15);
  await js(`const p = fwt.byId('plainPanel'); p.getContent().find(c => c.isA('sap.m.Button')).firePress(); return true;`);
  const nRows1 = await waitFor(`const t = fwt.byId('plainPanel').getContent().find(c => c.isA('sap.m.Table')); return t.getItems().length > ${nRows0} && String(t.getItems().length)`, 'new filter row', 10);
  check('filter dialog: add a row', true, `${nRows0} -> ${nRows1} rows`);
  // only the new row is active: the user unticks the rows from the configuration
  const expr = process.env.FW_FILTER || '$MET.pt()>30';
  await js(`
    const t = fwt.byId('plainPanel').getContent().find(c => c.isA('sap.m.Table'));
    const items = t.getItems();
    items.forEach((row, i) => {
      const [inp, cb] = row.getCells();
      const on = (i === items.length - 1);
      if (on) { inp.setValue(${JSON.stringify(expr)}); inp.fireChange({ value: ${JSON.stringify(expr)} }); }
      if (cb.getSelected() !== on) { cb.setSelected(on); cb.fireSelect({ selected: on }); }
    });
    return true;`);
  const model = await js(`return JSON.stringify(fwt.byId('filterDialog').getModel().getProperty('/modelData').map(r => ({ expr: r.expr, enabled: r.enabled })))`);
  const active = JSON.parse(model).filter(r => r.enabled);
  check('filter rows: only the new expression is active', active.length === 1 && active[0].expr === expr, model);

  const selBefore = await js(`const p = fwt.all().find(c => c.isA && c.isA('sap.m.ProgressIndicator')); return (p && p.getDisplayValue()) || ''`);
  await js(`fwt.all().find(c => c.isA && c.isA('sap.m.Button') && c.getText && c.getText() === 'ApplyFilters').firePress(); return true;`);
  const selText = await waitFor(`const p = fwt.all().find(c => c.isA && c.isA('sap.m.ProgressIndicator')); const t = p && p.getDisplayValue(); return /\\d+ of \\d+/.test(t || '') && t !== ${JSON.stringify(selBefore)} && t`, 'filter result', 90).catch(() => 'timeout');
  const [nSel, nAll] = (selText.match(/(\d+) of (\d+)/) || []).slice(1).map(Number);
  const status = await js(`return sap.ui.core.Element.registry.get('FilterStatusId')?.getText()`);
  // the pass column of the active row (the server may reorder the rows)
  const pass = await js(`const t = fwt.byId('plainPanel').getContent().find(c => c.isA('sap.m.Table'));
    const r = t.getItems().find(i => i.getCells()[1].getSelected() && i.getCells()[0].getValue() === ${JSON.stringify(expr)});
    return r ? String(r.getCells()[2].getText()) : ''`);
  check('ApplyFilters: filter runs and selects a subset', nSel > 0 && nSel < nAll && +pass === nSel,
        `"${selText}", status "${status}", pass column of the filter ${pass}`);
  await sleep(1500);
  await shot('2-filter-applied');
  await js(`fwt.all().find(c => c.isA && c.isA('sap.m.Button') && c.getText && c.getText() === 'Hide').firePress(); return true;`);

  const cbOn = await waitFor(`return fwt.byId('enableFilter').getSelected() ? 'on' : false`, 'EnableFilter ticked', 15).catch(() => 'off');
  check('toolbar EnableFilter shows the filter as on', cbOn === 'on');

  // with the filter on: first event, then next until the end, must visit exactly the selected events
  const cur0 = await js(`return fwt.evt()`);
  await js(`fwt.byId('beginEvent').firePress(); return true;`);
  const fseen = [await waitFor(`const e = fwt.evt(); return e !== ${JSON.stringify(cur0)} && e`, 'first filtered event', 20).catch(() => cur0)];
  for (let i = 0; i < nSel; i++) {
    const before = fseen[fseen.length - 1];
    await js(`fwt.byId('nextEvent').firePress(); return true;`);
    fseen.push(await waitFor(`const e = fwt.evt(); return e !== ${JSON.stringify(before)} && e`, 'filtered event change', 20).catch(() => before));
  }
  const expected = (process.env.FW_EXPECT || '').split(',').filter(Boolean);
  const visited = [...new Set(fseen)].map(e => e.split(':')[2]);
  check(`filter on: first + next visit exactly the ${nSel} selected events`,
        visited.length === nSel && (!expected.length || visited.join() === expected.join()) && fseen[nSel] === fseen[nSel - 1],
        `${fseen.join(' -> ')}${expected.length ? ' (expected events ' + expected.join(', ') + ', then stay)' : ''}`);
  await sleep(2000);
  await shot('3-filtered-events');

  // the user unticks EnableFilter: all events again
  await js(`const cb = fwt.byId('enableFilter'); cb.setSelected(false); cb.fireSelect({ selected: false }); return true;`);
  await sleep(2000);
  const useen = [await js(`return fwt.evt()`)];
  for (let i = 0; i < nSel + 2; i++) {
    const before = useen[useen.length - 1];
    await js(`fwt.byId('nextEvent').firePress(); return true;`);
    useen.push(await waitFor(`const e = fwt.evt(); return e !== ${JSON.stringify(before)} && e`, 'event change', 20).catch(() => before));
  }
  check('filter off: next event visits other events again', new Set(useen.slice(1)).size > nSel, useen.join(' -> '));

  // 3. add collection dialog
  await js(`fwt.byId('addCollection').firePress(); return true;`);
  await waitFor(`const d = fwt.byId('acdialog'); return d && d.isOpen && d.isOpen()`, 'add collection dialog open', 60);
  const nColl = await waitFor(`const t = fwt.byId('ctable'); return t && t.getItems().length > 0 && String(t.getItems().length)`, 'collection table rows', 60).catch(() => '0');
  const sample = await js(`const t = fwt.byId('ctable'); return t ? t.getItems().slice(0, 3).map(i => i.getCells().map(c => c.getText ? c.getText() : '').join(' | ')).join(' ;; ') : ''`);
  check('add collection dialog opens and lists collections', +nColl > 0, `${nColl} rows; first: ${sample}`);
  await shot('4-add-collection');
} catch (e) {
  check('test aborted', false, e.message);
  await shot('error').catch(() => {});
}

console.log('\nbrowser errors:', errors.length ? '\n  ' + [...new Set(errors)].slice(0, 15).join('\n  ') : 'none');
console.log(`\n${results.filter(r => r.ok).length}/${results.length} checks passed; screenshots in ${outdir}`);
sock.close();
const chromeExited = new Promise(r => chrome.once('exit', r));
chrome.kill();
await Promise.race([chromeExited, sleep(5000)]);
try { rmSync(prof, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); } catch {}
process.exit(results.every(r => r.ok) ? 0 : 1);
