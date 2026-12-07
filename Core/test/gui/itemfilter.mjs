// GUI test of the cmsShowWeb client: collection filter of FWWebEventItem (REveDataCollection
// FilterExpr) on Jets, and on a jets collection added with a filter in the Add Collection dialog.
//   1. Jets with the filter of the configuration: no jet below 30 GeV passes
//   2. "i.pt() > 100" set in the collection editor
//   3. the filter cleared: every jet passes
//   4. Add Collection: <module> (Jets) as <name>, with "i.pt() > 50" from the filter button
// Each step checks the Table view: Filtered == 1 exactly for the rows that pass the cut.
// usage: node itemfilter.mjs <client url> <outdir> [module=ak4PFJetsPuppi] [name=PuppiJets]
// Exits with 0 only if all checks pass.
import { openBrowser, sleep } from "./cdp.mjs";

const [url, out, acModule = "ak4PFJetsPuppi", acName = "PuppiJets"] = process.argv.slice(2);
if (!url || !out) { console.error("usage: node itemfilter.mjs <client url> <outdir> [module] [name]"); process.exit(2); }

const t0 = Date.now(), el = () => ((Date.now() - t0) / 1000).toFixed(1) + "s";
let failures = 0;
const check = (ok, what, detail = "") => { if (!ok) failures++; console.log(el(), ok ? "ok  " : "FAIL", what, detail); };

const H = `
  window.__ctl = (s) => sap.ui.core.Element.registry.filter(c => c.getId().endsWith(s))[0];
  window.__all = (cls) => sap.ui.core.Element.registry.filter(c => c.getMetadata().getName() == cls);
  window.__item = (name) => __ctl("--Summary--tree").getItems().find(i => i.getDomRef() && i.getDomRef().innerText.trim() == name);
  window.__gedOpen = (name) => !!__gedFilter() && document.body.innerText.includes(name + " Editor");
  window.__ged = (name) => { if (__gedOpen(name)) return; const it = __item(name);
     __all("sap.m.Button").find(b => b.getIcon() == "sap-icon://edit" && b.getDomRef() && it.getDomRef().contains(b.getDomRef())).firePress(); };
  window.__gedFilter = () => __all("sap.m.Input").find(i => i.getDomRef() && i.getDomRef().closest("[id*=GED]")
                                                     && /FilterEx/.test(i.getDomRef().parentElement.innerText + (i.getParent().getDomRef()||{}).innerText));
  window.__table = () => __ctl("--table");
  window.__tableColl = () => __all("sap.m.ComboBox").find(c => c.getDomRef() && c.getDomRef().closest("[id*=EveViewer]"));
  window.__rows = () => { const b = __table().getBinding("rows"); return b.getContexts(0, b.getLength()).map(c => c.getObject()); };
  window.__summary = () => { const r = __rows(), p = r.filter(x => x.Filtered == 1), f = r.filter(x => x.Filtered != 1);
     return { coll: __tableColl().getSelectedKey(), n: r.length, pass: p.length,
              minPassPt: p.length ? Math.min(...p.map(x => +x.pt)) : null, maxFailPt: f.length ? Math.max(...f.map(x => +x.pt)) : null }; };
  true`;

let b;
try {
  b = await openBrowser(out);
  const { ev, waitFor, shot } = b;
  // a row passes "pt > cut" (the table rounds pt to 0.1, so rows within 0.05 of the cut are not checked)
  const verify = async (what, cut) => {
    const s = await ev(`__summary()`);
    const bad = cut === null ? s.n - s.pass
      : await ev(`__rows().filter(x => Math.abs(+x.pt - ${cut}) > 0.05 && (x.Filtered == 1) != (+x.pt > ${cut})).length`);
    check(!bad && s.n > 0, what, JSON.stringify(s) + (bad ? ` ${bad} rows disagree with the cut` : ""));
  };
  const setGedFilter = async (name, expr) => {
    await ev(`__ged(${JSON.stringify(name)}); true`);
    await waitFor(`!!__gedFilter()`, 15000);
    await sleep(800);
    await ev(`(() => { const i = __gedFilter(); i.setValue(${JSON.stringify(expr)}); i.fireChange({value: ${JSON.stringify(expr)}}); return true; })()`);
  };
  const waitTable = (pass) => waitFor(`__summary().pass ${pass}`, 30000).catch(() => {});

  await b.navigate(url);
  await waitFor(`typeof sap != "undefined" && sap.ui.core.Element.registry.filter(c => c.getId().endsWith("--fileNav")).length > 0`, 90000);
  await ev(H);
  await waitFor(`/\\d+\\/\\d+/.test(__ctl("--fileNav").getText()) && !!__table() && __rows().length > 0`, 90000);
  await sleep(3000);

  // ---- 1. Jets with the filter of the configuration, shown in the Table view
  await ev(`(() => { const c = __tableColl(); c.setSelectedKey("Jets"); c.fireChange({value: "Jets", selectedItem: c.getSelectedItem()}); return true; })()`);
  await waitFor(`__summary().coll == "Jets" && __rows().length > 0`, 30000);
  await sleep(2000);
  await ev(`__ged("Jets"); true`);
  await waitFor(`!!__gedFilter()`, 15000);
  await sleep(1000);
  console.log(el(), "Jets FilterExpr from the config:", JSON.stringify(await ev(`__gedFilter().getValue()`)));
  // the config cut has more terms than pt, so only check that nothing below 30 GeV passes
  const s1 = await ev(`__summary()`);
  const low = await ev(`__rows().filter(x => x.Filtered == 1 && +x.pt < 29.95).length`);
  check(!low && s1.n > 0, "1 config filter: no jet below 30 GeV passes", JSON.stringify(s1) + (low ? ` ${low} rows with pt < 30 pass` : ""));
  await shot("1-jets-config-filter.png");

  // ---- 2. change the filter in the collection editor
  await setGedFilter("Jets", "i.pt() > 100");
  await waitTable(`!= ${s1.pass}`);
  await sleep(2500);
  await verify("2 editor: i.pt() > 100", 100);
  await shot("2-jets-pt100.png");

  // ---- 3. clear the filter: every jet passes
  await setGedFilter("Jets", "");
  await waitTable(`== __summary().n`);
  await sleep(2500);
  await verify("3 editor: no filter, every jet passes", null);
  await shot("3-jets-no-filter.png");

  // ---- 4. a new jets collection, filter set at load time in the Add Collection dialog
  await ev(`__ctl("--addCollection").firePress(); true`);
  await waitFor(`!!__ctl("--ctable") && __ctl("--ctable").getItems().length > 0 && __ctl("--acdialog").isOpen()`, 120000);
  await ev(`__ctl("--csr").setValue(${JSON.stringify(acModule)}); __ctl("--csr").fireSearch({query: ${JSON.stringify(acModule)}}); true`);
  await sleep(800);
  const row = await ev(`(() => { const t = __ctl("--ctable");
     const it = t.getItems().find(i => { const o = i.getBindingContext().getObject(); return o.purpose == "Jets" && o.moduleLabel == ${JSON.stringify(acModule)} && !o.bad; });
     if (!it) return null; t.setSelectedItem(it, true); __ctl("--nameInput").setValue(${JSON.stringify(acName)});
     const o = it.getBindingContext().getObject(); return [o.purpose, o.moduleLabel, o.productInstanceLabel, o.processName, o.type].join(" | "); })()`);
  if (!row) throw new Error("no Jets row for " + acModule);
  console.log(el(), "selected", row);
  await ev(`__ctl("--filterButton").firePress(); true`);
  await waitFor(`__all("sap.m.Dialog").some(d => d.isOpen() && d.getTitle() == "EDM Filter Expression")`, 10000);
  await ev(`(() => { const d = __all("sap.m.Dialog").find(d => d.isOpen() && d.getTitle() == "EDM Filter Expression");
     d.getContent()[0].setValue("i.pt() > 50"); return true; })()`);
  await sleep(800);
  await shot("4a-add-collection-filter.png");
  await ev(`__all("sap.m.Dialog").find(d => d.isOpen() && d.getTitle() == "EDM Filter Expression").getEndButton().firePress(); true`);
  await sleep(500);
  await ev(`__ctl("--addAndCloseButton").firePress(); true`);
  await waitFor(`!__ctl("--acdialog").isOpen() && !!__item(${JSON.stringify(acName)})`, 60000);
  await sleep(2000);
  // show the new collection in the Table view
  await ev(`(() => { const c = __tableColl(); c.setSelectedKey(${JSON.stringify(acName)});
     c.fireChange({value: ${JSON.stringify(acName)}, selectedItem: c.getSelectedItem()}); return true; })()`);
  await waitFor(`__summary().coll == ${JSON.stringify(acName)}`, 20000).catch(() => {});
  await sleep(3000);
  await verify(`4 ${acName} added with i.pt() > 50`, 50);
  await ev(`__ged(${JSON.stringify(acName)}); true`);
  await sleep(1500);
  const fe = await ev(`__gedFilter() && __gedFilter().getValue()`);
  check(/^\s*i\.pt\(\)\s*>\s*50\s*$/.test(fe || ""), `4 ${acName} editor shows the load-time filter`, JSON.stringify(fe));
  await shot("4b-new-collection-filtered.png");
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
