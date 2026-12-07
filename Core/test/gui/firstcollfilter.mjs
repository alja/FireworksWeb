// GUI test of the cmsShowWeb client: collection filter (FWWebEventItem / REveDataCollection
// FilterExpr) on the FIRST collection of the summary, set in its collection editor:
//   1. the filter of the configuration, 2. an et cut (also after the next event), 3. a pt cut,
//   4. a cut nothing passes, 5. the filter of the configuration restored.
// Each step checks the Table view: Filtered == 1 exactly for the rows that pass the cut. The table
// shows et if the collection has it, else pt (for candidates et is close to pt).
// usage: node firstcollfilter.mjs <client url> <outdir> [etCut=5] [ptCut=10]
// Exits with 0 only if all checks pass.
import { openBrowser, sleep } from "./cdp.mjs";

const [url, out, etCut = "5", ptCut = "10"] = process.argv.slice(2);
if (!url || !out) { console.error("usage: node firstcollfilter.mjs <client url> <outdir> [etCut] [ptCut]"); process.exit(2); }

const t0 = Date.now(), el = () => ((Date.now() - t0) / 1000).toFixed(1) + "s";
let failures = 0, COL = "et";
const check = (ok, what, detail = "") => { if (!ok) failures++; console.log(el(), ok ? "ok  " : "FAIL", what, detail); };

const H = `
  window.__ctl = (s) => sap.ui.core.Element.registry.filter(c => c.getId().endsWith(s))[0];
  window.__all = (cls) => sap.ui.core.Element.registry.filter(c => c.getMetadata().getName() == cls);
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
  window.__summary = (col) => { const r = __rows(), p = r.filter(x => x.Filtered == 1), f = r.filter(x => x.Filtered != 1);
     return { coll: __tableColl().getSelectedKey(), event: __ctl("--eventInput").getValue(), n: r.length, pass: p.length,
              ["minPass_" + col]: p.length ? Math.min(...p.map(x => +x[col])) : null,
              ["maxFail_" + col]: f.length ? Math.max(...f.map(x => +x[col])) : null }; };
  // rows whose Filtered flag disagrees with "col > cut"; rows within tol of the cut are not counted
  window.__bad = (col, cut, tol) => __rows().filter(x => Math.abs(+x[col] - cut) > tol && (x.Filtered == 1) != (+x[col] > cut)).length;
  true`;

let b;
try {
  b = await openBrowser(out);
  const { ev, waitFor, shot } = b;
  const verify = async (what, col, cut, tol) => {
    const s = await ev(`__summary(${JSON.stringify(col)})`);
    const bad = await ev(`__bad(${JSON.stringify(col)}, ${cut}, ${tol})`);
    check(!bad && s.n > 0, what, JSON.stringify(s) + (bad ? ` ${bad} rows disagree with ${col} > ${cut}` : ""));
    return s;
  };
  const setFilter = async (name, expr) => {
    await ev(`__ged(${JSON.stringify(name)}); true`);
    await waitFor(`!!__gedFilter()`, 15000);
    await sleep(500);
    const before = await ev(`__summary(${JSON.stringify(COL)})`);
    await ev(`(() => { const i = __gedFilter(); i.setValue(${JSON.stringify(expr)}); i.fireChange({value: ${JSON.stringify(expr)}}); return true; })()`);
    await waitFor(`__summary(${JSON.stringify(COL)}).pass != ${before.pass}`, 20000).catch(() => {});
    await sleep(2500);
  };
  const nextEvent = async () => {
    const e = await ev(`__ctl("--eventInput").getValue()`);
    await ev(`__ctl("--nextEvent").firePress(); true`);
    await waitFor(`__ctl("--eventInput").getValue() != ${JSON.stringify(e)}`, 30000);
    await sleep(3500);
  };

  await b.navigate(url);
  await waitFor(`typeof sap != "undefined" && sap.ui.core.Element.registry.filter(c => c.getId().endsWith("--fileNav")).length > 0`, 90000);
  await ev(H);
  await waitFor(`/\\d+\\/\\d+/.test(__ctl("--fileNav").getText()) && !!__table() && __rows().length > 0`, 90000);
  await sleep(3000);

  // the first collection, shown in the Table view and in its editor
  const first = await ev(`__first()`);
  await ev(`(() => { const c = __tableColl(); c.setSelectedKey(${JSON.stringify(first)});
     c.fireChange({value: ${JSON.stringify(first)}, selectedItem: c.getSelectedItem()}); return true; })()`);
  await waitFor(`__tableColl().getSelectedKey() == ${JSON.stringify(first)} && __rows().length > 0`, 30000);
  await sleep(2000);
  COL = await ev(`"et" in __rows()[0] ? "et" : "pt"`);
  const cols = await ev(`Object.keys(__rows()[0]).join(", ")`);
  await ev(`__ged(${JSON.stringify(first)}); true`);
  await waitFor(`!!__gedFilter()`, 15000);
  await sleep(1000);
  const config = await ev(`__gedFilter().getValue()`);
  console.log(el(), "first collection:", first, "| table columns:", cols, "| config FilterExpr:", JSON.stringify(config));
  // the config filter is checked when it is a plain pt cut
  const m = /^\s*i\.pt\(\)\s*>\s*([\d.]+)\s*$/.exec(config);
  const verifyConfig = (what) => m ? verify(what + " " + config, COL, +m[1], 0.15)
                                   : ev(`__summary(${JSON.stringify(COL)})`).then((s) => console.log(el(), what, JSON.stringify(config), JSON.stringify(s)));

  // 1. the config filter
  await verifyConfig("1 config");
  await shot("1-config-filter.png");

  // 2. et cut, also on the next event
  await setFilter(first, `i.et() > ${etCut}`);
  await verify(`2 i.et() > ${etCut}`, COL, +etCut, 0.05);
  await shot("2-et-cut.png");
  await nextEvent();
  await verify(`2 i.et() > ${etCut}, next event`, COL, +etCut, 0.05);

  // 3. pt cut (with the et column, a 3% band around the cut is not checked)
  await setFilter(first, `i.pt() > ${ptCut}`);
  await verify(`3 i.pt() > ${ptCut}`, COL, +ptCut, COL == "pt" ? 0.05 : 0.03 * ptCut);
  await shot("3-pt-cut.png");

  // 4. nothing passes
  await setFilter(first, `i.et() > 100000`);
  const s4 = await ev(`__summary(${JSON.stringify(COL)})`);
  check(s4.pass == 0 && s4.n > 0, "4 i.et() > 100000: nothing passes", JSON.stringify(s4));
  await shot("4-nothing-passes.png");

  // 5. back to the config filter
  await setFilter(first, config);
  await verifyConfig("5 restored");
  await shot("5-config-restored.png");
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
