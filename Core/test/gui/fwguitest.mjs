// GUI test of the cmsShowWeb client, driven in headless Chrome over the Chrome DevTools protocol.
//
// It uses the UI5 controls the way a user does and checks the result of each step:
//   1. Next Event five times, every press shows a new event
//   2. Event filter: add a collection filter, make it the only active one, ApplyFilters,
//      EnableFilter must show it is on, First Event + Next must visit only the selected events,
//      unticking EnableFilter must give all events again. The filter label in the toolbar must
//      show "k/N passed" (green) for the k-th of the N selected events and be hidden when off
//   3. Add Collections dialog opens and lists collections
//
// usage: node fwguitest.mjs <client url, e.g. https://localhost:10084/win1/> [outdir]
// env:   CHROME       Chrome/Chromium binary (see cdp.mjs)
//        FW_FILTER    filter expression (default: $MET.pt()>30, or $Met.pt()>30 when the
//                     configuration names the collection Met)
//        FW_EXPECT    comma separated event numbers the filter must select, e.g. 2,8 (optional)
// needs Node >= 22 (built-in WebSocket) and a fresh cmsShowWeb session: the server keeps
// the event position and the filters of a session between client connections.

import { openBrowser, sleep } from './cdp.mjs';

const [url, outdir = 'guitest-out'] = process.argv.slice(2);
if (!url) { console.error('usage: node fwguitest.mjs <client url> [outdir]'); process.exit(2); }
const browser = await openBrowser(outdir);
const send = browser.send;
const js = (expr) => browser.ev(`(async () => { ${expr} })()`);
const waitFor = async (expr, what, timeoutS = 30) => {
  for (let t = 0; t < timeoutS * 4; t++) { try { const v = await js(expr); if (v) return v; } catch {} await sleep(250); }
  throw new Error(`timeout waiting for ${what}`);
};
const shot = (name) => browser.shot(`${name}.png`);
// the filter label once it matches re, else what it shows after timeoutS
const labelWhen = (re, timeoutS = 10) => waitFor(`const l = fwt.label(); return ${re}.test(l) && l`, 'filter label', timeoutS).catch(() => js(`return fwt.label()`));

// helpers installed in the page
const HELPERS = `
  window.fwt = {
    all: () => sap.ui.core.Element.registry.filter(() => true),
    byId: (s) => fwt.all().find(c => c.getId() === s || c.getId().endsWith('--' + s)),
    evt: () => ['runInput', 'lumiInput', 'eventInput'].map(n => fwt.byId(n)?.getValue()).join(':'),
    // the filter label in the toolbar: "2/5 passed [Success]", or "(hidden)"
    label: () => { const l = fwt.byId('filterLabel'); return l && l.getVisible() ? l.getText() + ' [' + l.getState() + ']' : '(hidden)'; },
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
  // the MET collection is "MET" in the miniAOD configuration and "Met" in the AOD one
  const met = await js(`const t = fwt.byId('Summary--tree');
    const n = t && t.getItems().map(i => i.getDomRef() && i.getDomRef().innerText.trim()).find(x => /^met$/i.test(x || ''));
    return n || 'MET';`);
  const expr = process.env.FW_FILTER || `$${met}.pt()>30`;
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
  // after ApplyFilters the server is on a selected event (the current one or the nearest)
  const lblOn = await labelWhen(/ passed \[/);
  const [kOn, nOn] = (lblOn.match(/^(\d+)\/(\d+) passed \[Success\]$/) || []).slice(1).map(Number);
  check('filter label after ApplyFilters: k/N passed (green) with the N selected events', kOn >= 1 && kOn <= nSel && nOn === nSel, lblOn);

  // with the filter on: first event, then next until the end, must visit exactly the selected events;
  // the client sets the event and the label in the same update, so the label is read with the event
  const cur0 = await js(`return fwt.evt()`);
  await js(`fwt.byId('beginEvent').firePress(); return true;`);
  const fseen = [await waitFor(`const e = fwt.evt(); return e !== ${JSON.stringify(cur0)} && e`, 'first filtered event', 20).catch(() => cur0)];
  const flabels = [await js(`return fwt.label()`)];
  for (let i = 0; i < nSel; i++) {
    const before = fseen[fseen.length - 1];
    await js(`fwt.byId('nextEvent').firePress(); return true;`);
    fseen.push(await waitFor(`const e = fwt.evt(); return e !== ${JSON.stringify(before)} && e`, 'filtered event change', 20).catch(() => before));
    flabels.push(await js(`return fwt.label()`));
  }
  const expected = (process.env.FW_EXPECT || '').split(',').filter(Boolean);
  const visited = [...new Set(fseen)].map(e => e.split(':')[2]);
  check(`filter on: first + next visit exactly the ${nSel} selected events`,
        visited.length === nSel && (!expected.length || visited.join() === expected.join()) && fseen[nSel] === fseen[nSel - 1],
        `${fseen.join(' -> ')}${expected.length ? ' (expected events ' + expected.join(', ') + ', then stay)' : ''}`);
  // 1/N .. N/N, and N/N again for the Next that stays on the last selected event
  const want = Array.from({ length: nSel || 0 }, (_, k) => `${k + 1}/${nSel} passed [Success]`).concat(`${nSel}/${nSel} passed [Success]`);
  check('filter label follows First + Next: 1/N passed .. N/N passed (green)', flabels.join() === want.join(), flabels.join(' -> '));
  await sleep(2000);
  await shot('3-filtered-events');

  // the user unticks EnableFilter: all events again. First Event + Next must also reach events the
  // filter rejected (from the first event: the selection may end on the last event of the file)
  await js(`const cb = fwt.byId('enableFilter'); cb.setSelected(false); cb.fireSelect({ selected: false }); return true;`);
  await sleep(2000);
  const lblOff = await labelWhen(/^\(hidden\)$/);
  check('filter label hidden after unticking EnableFilter', lblOff === '(hidden)', lblOff);
  const cur1 = await js(`return fwt.evt()`);
  await js(`fwt.byId('beginEvent').firePress(); return true;`);
  const useen = [await waitFor(`const e = fwt.evt(); return e !== ${JSON.stringify(cur1)} && e`, 'first event', 20).catch(() => cur1)];
  for (let i = 0; i < nSel + 2; i++) {
    const before = useen[useen.length - 1];
    await js(`fwt.byId('nextEvent').firePress(); return true;`);
    useen.push(await waitFor(`const e = fwt.evt(); return e !== ${JSON.stringify(before)} && e`, 'event change', 20).catch(() => before));
  }
  const rejected = [...new Set(useen)].filter(e => !fseen.includes(e));
  check('filter off: first + next also visit events the filter rejected', rejected.length > 0,
        `${useen.join(' -> ')}; rejected by the filter: ${rejected.join(', ')}`);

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

const errors = browser.errors();
console.log('\nbrowser errors:', errors.length ? '\n  ' + [...new Set(errors)].slice(0, 15).map(e => e.slice(0, 200)).join('\n  ') : 'none');
console.log(`\n${results.filter(r => r.ok).length}/${results.length} checks passed; screenshots in ${outdir}`);
await browser.close();
process.exit(results.every(r => r.ok) ? 0 : 1);
