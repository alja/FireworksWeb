// GUI test of the cmsShowWeb client: event filter on a collection added in the Add Collection
// dialog, and a collection filter while the event filter is on.
//   0. Add Collection: search <module>, select its recoMET row, add it as <name>
//   1. FilterDialog: switch off the filters of the configuration, add "$<name>.pt() > <metCut>",
//      ApplyFilters: the filter must select a subset of the events
//   2. Next Event twice: the event changes with the filter on
//   3. "$<name>.pt() > 0": every event passes
//   4. collection filter (FWWebEventItem / REveDataCollection FilterExpr) "i.pt() > <ptCut>" on the
//      first collection of the summary, set in its editor: the Table view must flag exactly the
//      items above the cut, also after the next (filtered) event; then the config filter restored
// usage: node eventfilter.mjs <client url> <outdir> [metCut=50] [module=pfMetPuppi] [name=PuppiMET] [ptCut=10]
// Exits with 0 only if all checks pass.
import { openBrowser, sleep } from "./cdp.mjs";

const [url, out, cut = "50", acModule = "pfMetPuppi", acName = "PuppiMET", ptCut = "10"] = process.argv.slice(2);
if (!url || !out) { console.error("usage: node eventfilter.mjs <client url> <outdir> [metCut] [module] [name] [ptCut]"); process.exit(2); }

const t0 = Date.now(), el = () => ((Date.now() - t0) / 1000).toFixed(1) + "s";
let failures = 0;
const check = (ok, what, detail = "") => { if (!ok) failures++; console.log(el(), ok ? "ok  " : "FAIL", what, detail); };

const H = `
  window.__ctl = (s) => sap.ui.core.Element.registry.filter(c => c.getId().endsWith(s))[0];
  window.__all = (cls) => sap.ui.core.Element.registry.filter(c => c.getMetadata().getName() == cls);
  window.__panelTable = (h) => { const p = __all("sap.m.Panel").find(p => p.getHeaderText() == h);
     return p.getContent().find(c => c.getMetadata().getName() == "sap.m.Table"); };
  window.__state = () => { const os = __all("sap.m.ObjectStatus").find(o => /Filter/.test(o.getText()));
     const pi = __all("sap.m.ProgressIndicator")[0];
     return { nav: __ctl("--fileNav").getText(), event: __ctl("--eventInput").getValue(), enable: __ctl("--enableFilter").getSelected(),
              status: os && os.getText(), progress: pi && pi.getDisplayValue() }; };
  window.__filters = () => __panelTable("Collection Filters").getItems().map(it => [it.getCells()[0].getValue(), it.getCells()[1].getSelected(), it.getCells()[2].getText()]);
  // collection filter: summary tree, collection editor (GED) and Table view
  window.__first = () => __ctl("--Summary--tree").getItems()[0].getDomRef().innerText.trim();
  window.__item = (name) => __ctl("--Summary--tree").getItems().find(i => i.getDomRef() && i.getDomRef().innerText.trim() == name);
  window.__gedFilter = () => __all("sap.m.Input").find(i => i.getDomRef() && i.getDomRef().closest("[id*=GED]")
                                                     && /FilterEx/.test(i.getDomRef().parentElement.innerText + (i.getParent().getDomRef()||{}).innerText));
  window.__gedOpen = (name) => !!__gedFilter() && document.body.innerText.includes(name + " Editor");
  window.__ged = (name) => { if (__gedOpen(name)) return; const it = __item(name);
     __all("sap.m.Button").find(b => b.getIcon() == "sap-icon://edit" && b.getDomRef() && it.getDomRef().contains(b.getDomRef())).firePress(); };
  window.__table = () => __ctl("--table");
  window.__tableColl = () => __all("sap.m.ComboBox").find(c => c.getDomRef() && c.getDomRef().closest("[id*=EveViewer]"));
  window.__rows = () => { const b = __table().getBinding("rows"); return b.getContexts(0, b.getLength()).map(c => c.getObject()); };
  window.__summary = () => { const r = __rows(), p = r.filter(x => x.Filtered == 1), f = r.filter(x => x.Filtered != 1);
     return { coll: __tableColl().getSelectedKey(), event: __ctl("--eventInput").getValue(), n: r.length, pass: p.length,
              minPassPt: p.length ? Math.min(...p.map(x => +x.pt)) : null, maxFailPt: f.length ? Math.max(...f.map(x => +x.pt)) : null }; };
  // rows whose Filtered flag disagrees with "pt > cut"; rows within tol of the cut (table rounding) are not counted
  window.__bad = (cut, tol) => __rows().filter(x => Math.abs(+x.pt - cut) > tol && (x.Filtered == 1) != (+x.pt > cut)).length;
  true`;
const applyF = `__all("sap.m.Button").find(b => b.getText() == "ApplyFilters").firePress(); true`;
const selected = (s) => (/(\d+) of (\d+)/.exec(s.progress || "") || []).slice(1).map(Number);

let b;
try {
  b = await openBrowser(out);
  const { ev, waitFor, shot } = b;
  const verifyColl = async (what, cut, tol) => {
    const s = await ev(`__summary()`), bad = await ev(`__bad(${cut}, ${tol})`);
    check(!bad, what, JSON.stringify(s) + (bad ? ` ${bad} rows disagree with pt > ${cut}` : ""));
  };
  const setCollFilter = async (name, expr) => {
    await ev(`__ged(${JSON.stringify(name)}); true`);
    await waitFor(`!!__gedFilter()`, 15000);
    await sleep(500);
    const before = await ev(`__summary().pass`);
    await ev(`(() => { const i = __gedFilter(); i.setValue(${JSON.stringify(expr)}); i.fireChange({value: ${JSON.stringify(expr)}}); return true; })()`);
    await waitFor(`__summary().pass != ${before}`, 20000).catch(() => {});
    await sleep(2500);
  };

  await b.navigate(url);
  await waitFor(`typeof sap != "undefined" && sap.ui.core.Element.registry.filter(c => c.getId().endsWith("--eventFilter")).length > 0`, 90000);
  await ev(H);
  await waitFor(`/\\d+\\/\\d+/.test(__ctl("--fileNav").getText())`, 90000);
  await sleep(4000);
  console.log(el(), "start", JSON.stringify(await ev(`({ nav: __ctl("--fileNav").getText(), event: __ctl("--eventInput").getValue() })`)));

  // ---- 0. Add Collection dialog: search for the module, select the recoMET row, give it a name
  await ev(`__ctl("--addCollection").firePress(); true`);
  await waitFor(`!!__ctl("--ctable") && __ctl("--ctable").getItems().length > 0 && __ctl("--acdialog").isOpen()`, 120000);
  await sleep(1000);
  console.log(el(), "add collection dialog", await ev(`__ctl("--ctab").getCount()`), "EDM collections");
  await ev(`__ctl("--csr").setValue(${JSON.stringify(acModule)}); __ctl("--csr").fireSearch({query: ${JSON.stringify(acModule)}}); true`);
  await sleep(800);
  const picked = await ev(`(() => { const t = __ctl("--ctable");
     const it = t.getItems().find(i => { const o = i.getBindingContext().getObject(); return o.purpose == "recoMET" && o.moduleLabel == ${JSON.stringify(acModule)}; });
     if (!it) return null; t.setSelectedItem(it, true); it.getDomRef() && it.getDomRef().scrollIntoView();
     __ctl("--nameInput").setValue(${JSON.stringify(acName)});
     const o = it.getBindingContext().getObject(); return { shown: t.getItems().length, row: [o.purpose, o.moduleLabel, o.processName, o.type].join(" | ") }; })()`);
  if (!picked) throw new Error("no recoMET row for " + acModule);
  console.log(el(), "selected", JSON.stringify(picked));
  await sleep(800);
  await shot("0-add-collection-dialog.png");
  await ev(`__ctl("--addAndCloseButton").firePress(); true`);
  await waitFor(`!__ctl("--acdialog").isOpen() && document.getElementById(__ctl("--Summary--tree").getId()).innerText.includes(${JSON.stringify(acName)})`, 60000);
  check(true, "0 added " + acName + " to the summary");
  await sleep(3000);
  await shot("0b-new-collection-in-summary.png");

  // ---- 1. switch off the example filters of the configuration, add the MET filter, apply
  await ev(`__ctl("--eventFilter").firePress(); true`);
  await waitFor(`__all("sap.m.Dialog").some(d => d.isOpen())`);
  await sleep(1000);
  await ev(`(() => { for (const h of ["Collection Filters", "HLT Filters"]) for (const it of __panelTable(h).getItems()) {
       const cb = it.getCells().find(c => c.getMetadata().getName() == "sap.m.CheckBox"); cb.setSelected(false); cb.fireSelect({selected:false}); }
     const p = __all("sap.m.Panel").find(p => p.getHeaderText() == "Collection Filters");
     p.getContent().find(c => c.getIcon && c.getIcon() == "sap-icon://sys-add").firePress(); return true; })()`);
  await sleep(500);
  const expr = `$${acName}.pt() > ${cut}`;
  await ev(`(() => { const items = __panelTable("Collection Filters").getItems(); const row = items[items.length - 1];
     row.getCells()[0].setValue(${JSON.stringify(expr)}); row.getCells()[1].setSelected(true); row.getCells()[1].fireSelect({selected:true}); return true; })()`);
  await ev(applyF);
  await waitFor(`__state().status == "Filter Enabled" || __state().status == "Filter Withdrawn"`, 600000);
  await sleep(2500);
  const s1 = await ev(`__state()`), [nSel, nAll] = selected(s1);
  const row1 = (await ev(`__filters()`)).find((f) => f[0] == expr && f[1]);
  check(s1.status == "Filter Enabled" && s1.enable && nSel > 0 && nSel < nAll && row1 && +row1[2] == nSel,
        `1 ${expr} selects a subset`, JSON.stringify(s1) + " filter row " + JSON.stringify(row1));
  await shot("1-met-filter-dialog.png");

  // ---- 2. close the dialog, step forward twice
  await ev(`__all("sap.m.Dialog").find(d => d.isOpen()).close(); true`);
  for (let k = 0; k < 2 && k < nSel - 1; k++) {
    const nav = await ev(`__ctl("--fileNav").getText()`);
    await ev(`__ctl("--nextEvent").firePress(); true`);
    const moved = await waitFor(`__ctl("--fileNav").getText() != ${JSON.stringify(nav)}`, 20000).catch(() => false);
    await sleep(3000);
    const s2 = await ev(`__state()`);
    check(moved && s2.enable, `2 next event with the filter on: ${nav} -> ${s2.nav}`, JSON.stringify(s2));
  }
  await shot("2-filtered-navigation.png");

  // ---- 3. a cut that every event passes
  await ev(`__ctl("--eventFilter").firePress(); true`);
  await sleep(1000);
  await ev(`(() => { const row = __panelTable("Collection Filters").getItems().find(it => it.getCells()[0].getValue() == ${JSON.stringify(expr)});
     row.getCells()[0].setValue(${JSON.stringify(`$${acName}.pt() > 0`)}); return true; })()`);
  await ev(applyF);
  await waitFor(`/^(\\d+) of \\1 events/.test(__state().progress) && true`, 600000).catch(() => {});
  await sleep(2500);
  const s3 = await ev(`__state()`), [nSel3, nAll3] = selected(s3);
  check(s3.status == "Filter Enabled" && nSel3 == nAll3 && nAll3 == nAll, `3 $${acName}.pt() > 0: every event passes`, JSON.stringify(s3));
  await shot("3-all-events-pass.png");

  // ---- 4. collection filter on the first collection, with the event filter still on
  await ev(`__all("sap.m.Dialog").find(d => d.isOpen()).close(); true`);
  await waitFor(`!!__table() && !!__tableColl()`, 30000);
  const first = await ev(`__first()`);
  await ev(`(() => { const c = __tableColl(); c.setSelectedKey(${JSON.stringify(first)});
     c.fireChange({value: ${JSON.stringify(first)}, selectedItem: c.getSelectedItem()}); return true; })()`);
  await waitFor(`__tableColl().getSelectedKey() == ${JSON.stringify(first)} && __rows().length > 0 && "pt" in __rows()[0]`, 30000);
  await sleep(2000);
  await ev(`__ged(${JSON.stringify(first)}); true`);
  await waitFor(`!!__gedFilter()`, 15000);
  await sleep(1000);
  const config = await ev(`__gedFilter().getValue()`);
  console.log(el(), "4 first collection:", first, "| config FilterExpr:", JSON.stringify(config), JSON.stringify(await ev(`__summary()`)));

  await setCollFilter(first, `i.pt() > ${ptCut}`);
  await verifyColl(`4 ${first}: i.pt() > ${ptCut}`, +ptCut, 0.05);
  await shot("4-collection-filter.png");

  const nav4 = await ev(`__ctl("--fileNav").getText()`);
  await ev(`__ctl("--nextEvent").firePress(); true`);
  await waitFor(`__ctl("--fileNav").getText() != ${JSON.stringify(nav4)}`, 30000).catch(() => {});
  await sleep(3500);
  console.log(el(), "5 next", nav4, "->", JSON.stringify(await ev(`__state()`)));
  await verifyColl(`5 ${first}: i.pt() > ${ptCut}, next filtered event`, +ptCut, 0.05);
  await shot("5-collection-filter-next-event.png");

  // back to the filter of the configuration (checked when it is a plain pt cut)
  await setCollFilter(first, config);
  const m = /^\s*i\.pt\(\)\s*>\s*([\d.]+)\s*$/.exec(config);
  if (m) await verifyColl(`6 ${first}: restored ${config}`, +m[1], 0.15);
  else console.log(el(), "6 restored", JSON.stringify(config), JSON.stringify(await ev(`__summary()`)));
} catch (e) {
  failures++;
  console.log(el(), "FAIL test aborted:", e.message);
  try { await b.shot("fail.png"); } catch (e2) {}
}
if (b) {
  const errs = b.errors();
  console.log("browser errors:", errs.length ? JSON.stringify(errs.slice(0, 10)) : "none");
  await b.close();
}
console.log(failures ? `${failures} CHECK(S) FAILED` : "ALL CHECKS PASSED", "- screenshots in", out);
process.exit(failures ? 1 : 0);
