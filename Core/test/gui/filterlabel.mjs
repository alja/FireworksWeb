// GUI test of the cmsShowWeb client: the event filter label in the toolbar (next to EnableFilter).
//   0. Add Collection: <module> (recoMET) as <name>; the label is hidden while the filter is off
//   1. FilterDialog: only "$<name>.pt() > 50" active, ApplyFilters: "filtering..." while it runs
//      (if it can be caught), then "1/N passed" (green)
//   2. Next Event: "2/N passed", "3/N passed", ...
//   2b-2d. collection filter "i.pt() > <ptCut>" on the first collection of the summary (collection
//      editor, FilterExpr): the Table view flags exactly the items above the cut, the label does
//      not change, and on the next filtered event both still hold; then the config filter restored
//   3. the first event of the file, if it does not pass: "-/N passed" (orange)
//   4. a click on the label opens FilterDialog
//   5. a cut no event passes: "withdrawn" (red)
//   6. EnableFilter unticked: the label is hidden
// usage: node filterlabel.mjs <client url> <outdir> [module=pfMetPuppi] [name=PuppiMET] [ptCut=10]
// Exits with 0 only if all checks pass.
import { openBrowser, sleep } from "./cdp.mjs";

const [url, out, acModule = "pfMetPuppi", acName = "PuppiMET", ptCut = "10"] = process.argv.slice(2);
if (!url || !out) { console.error("usage: node filterlabel.mjs <client url> <outdir> [module] [name] [ptCut]"); process.exit(2); }

const t0 = Date.now(), el = () => ((Date.now() - t0) / 1000).toFixed(1) + "s";
let failures = 0;
const check = (ok, what, detail = "") => { if (!ok) failures++; console.log(el(), ok ? "ok  " : "FAIL", what, detail); };

const H = `
  window.__ctl = (s) => sap.ui.core.Element.registry.filter(c => c.getId().endsWith(s))[0];
  window.__all = (cls) => sap.ui.core.Element.registry.filter(c => c.getMetadata().getName() == cls);
  window.__main = () => { let c = __ctl("--fileNav"); while (c && !(c.getController && c.getController())) c = c.getParent(); return c.getController(); };
  window.__panelTable = (h) => { const p = __all("sap.m.Panel").find(p => p.getHeaderText() == h);
     return p.getContent().find(c => c.getMetadata().getName() == "sap.m.Table"); };
  window.__state = () => { const l = __ctl("--filterLabel");
     return { nav: __ctl("--fileNav").getText(), event: __ctl("--eventInput").getValue(), enable: __ctl("--enableFilter").getSelected(),
              label: l.getVisible() ? l.getText() : "(hidden)", color: l.getState(), tip: l.getTooltip() }; };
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
  window.__bad = (cut, tol) => __rows().filter(x => Math.abs(+x.pt - cut) > tol && (x.Filtered == 1) != (+x.pt > cut)).length;
  true`;
const applyF = `__all("sap.m.Button").find(b => b.getText() == "ApplyFilters").firePress(); true`;
const setExpr = (expr) => `(() => { const row = __panelTable("Collection Filters").getItems().find(it => it.getCells()[0].getValue().startsWith("$${acName}."));
     row.getCells()[0].setValue(${JSON.stringify(expr)}); return true; })()`;
// "3/4 passed" -> [3, 4]; "–/4 passed" -> [NaN, 4]
const parse = (label) => { const m = /^(\S+)\/(\d+) passed$/.exec(label); return m ? [+m[1], +m[2]] : [NaN, NaN]; };

let b;
try {
  b = await openBrowser(out);
  const { ev, waitFor, shot } = b;
  const state = () => ev(`__state()`);
  const log = async (what) => { const s = await state(); console.log(el(), what, JSON.stringify(s)); return s; };
  // the toolbar strip with the navigation, the filter label and the counter
  const toolbar = async (name) => {
    const r = await ev(`(() => { const b = __ctl("--fileNav").getDomRef().closest(".sapMTB").getBoundingClientRect(); return [b.x, b.y, b.width, b.height]; })()`);
    await shot(name, { x: r[0], y: r[1], width: r[2], height: r[3] });
  };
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
  const next = async () => {
    const nav = await ev(`__ctl("--fileNav").getText()`);
    await ev(`__ctl("--nextEvent").firePress(); true`);
    await waitFor(`__ctl("--fileNav").getText() != ${JSON.stringify(nav)}`, 30000).catch(() => {});
    await sleep(3000);
  };

  await b.navigate(url);
  await waitFor(`typeof sap != "undefined" && sap.ui.core.Element.registry.filter(c => c.getId().endsWith("--filterLabel")).length > 0`, 90000);
  await ev(H);
  await waitFor(`/\\d+\\/\\d+/.test(__ctl("--fileNav").getText())`, 90000);
  await sleep(4000);
  const s0 = await log("start");
  const start = await ev(`["--runInput", "--lumiInput", "--eventInput"].map(s => __ctl(s).getValue())`);
  check(s0.label == "(hidden)" && !s0.enable, "0 filter off: label hidden");

  // ---- add the collection
  await ev(`__ctl("--addCollection").firePress(); true`);
  await waitFor(`!!__ctl("--ctable") && __ctl("--ctable").getItems().length > 0 && __ctl("--acdialog").isOpen()`, 120000);
  await ev(`__ctl("--csr").setValue(${JSON.stringify(acModule)}); __ctl("--csr").fireSearch({query: ${JSON.stringify(acModule)}}); true`);
  await sleep(800);
  const ok = await ev(`(() => { const t = __ctl("--ctable");
     const it = t.getItems().find(i => { const o = i.getBindingContext().getObject(); return o.purpose == "recoMET" && o.moduleLabel == ${JSON.stringify(acModule)}; });
     if (!it) return false; t.setSelectedItem(it, true); __ctl("--nameInput").setValue(${JSON.stringify(acName)}); return true; })()`);
  if (!ok) throw new Error("no recoMET row for " + acModule);
  await ev(`__ctl("--addAndCloseButton").firePress(); true`);
  await waitFor(`!__ctl("--acdialog").isOpen() && document.getElementById(__ctl("--Summary--tree").getId()).innerText.includes(${JSON.stringify(acName)})`, 60000);
  await sleep(2000);
  console.log(el(), "added", acName);

  // ---- 1. filter on the new collection; catch "filtering..." while it runs
  await ev(`__ctl("--eventFilter").firePress(); true`);
  await waitFor(`__all("sap.m.Dialog").some(d => d.isOpen())`);
  await sleep(1000);
  await ev(`(() => { for (const h of ["Collection Filters", "HLT Filters"]) for (const it of __panelTable(h).getItems()) {
       const cb = it.getCells().find(c => c.getMetadata().getName() == "sap.m.CheckBox"); cb.setSelected(false); cb.fireSelect({selected:false}); }
     const p = __all("sap.m.Panel").find(p => p.getHeaderText() == "Collection Filters");
     p.getContent().find(c => c.getIcon && c.getIcon() == "sap-icon://sys-add").firePress(); return true; })()`);
  await sleep(500);
  await ev(`(() => { const items = __panelTable("Collection Filters").getItems(); const row = items[items.length - 1];
     row.getCells()[0].setValue("$${acName}.pt() > 50"); row.getCells()[1].setSelected(true); row.getCells()[1].fireSelect({selected:true}); return true; })()`);
  await ev(`__all("sap.m.Dialog").find(d => d.isOpen()).close(); true`);   // see the toolbar while the filter runs
  await ev(applyF);
  try {
    await waitFor(`__state().label.startsWith("filtering")`, 8000);
    const sb = await log("busy");
    check(sb.color == "Warning" && sb.enable, "1 label while the filter runs: filtering... (orange)");
    await toolbar("t0-filtering.png");
  } catch (e) { console.log(el(), "     the filtering state was too short to catch"); }
  await waitFor(`/passed|withdrawn/.test(__state().label)`, 600000);
  await sleep(2500);
  const s1 = await log("1 filter on");
  const [pos1, nSel] = parse(s1.label);
  check(pos1 == 1 && nSel > 0 && s1.color == "Success" && s1.enable, "1 filter on: 1/N passed (green)", s1.label);
  const firstPassing = await ev(`["--runInput", "--lumiInput", "--eventInput"].map(s => __ctl(s).getValue())`);
  await shot("1-filter-on.png");
  await toolbar("t1-filter-on.png");

  // ---- 2. step through the filtered events
  let pos = pos1;
  for (let k = 0; k < 2 && pos < nSel; k++) {
    await next();
    const s = await log("next");
    const [p, n] = parse(s.label);
    check(p == pos + 1 && n == nSel && s.color == "Success", `2 next filtered event: ${pos + 1}/${nSel} passed`, s.label);
    pos = p;
  }
  await shot("2-next-filtered.png");
  await toolbar("t2-next-filtered.png");

  // ---- 2b. collection filter on the first collection while the event filter is on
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
  const label0 = (await state()).label;
  console.log(el(), "2b first collection:", first, "| config FilterExpr:", JSON.stringify(config), JSON.stringify(await ev(`__summary()`)));

  await setCollFilter(first, `i.pt() > ${ptCut}`);
  await verifyColl(`2b ${first}: i.pt() > ${ptCut}`, +ptCut, 0.05);
  const s2b = await state();
  check(s2b.label == label0, "2b filter label unchanged by the collection filter", s2b.label);
  await shot("2b-collection-filter.png");
  await toolbar("t2b-collection-filter.png");

  // 2c. next filtered event (back to the first one after the last)
  await next();
  await verifyColl(`2c ${first}: i.pt() > ${ptCut}, next filtered event`, +ptCut, 0.05);
  const s2c = await state();
  const [p2c] = parse(s2c.label), [p2b] = parse(label0);
  check(/passed$/.test(s2c.label) && (p2c == p2b + 1 || (p2b == nSel && p2c == 1)), "2c filter label moved to the next passing event", s2c.label);
  await shot("2c-collection-filter-next-event.png");
  await toolbar("t2c-collection-filter-next-event.png");

  // 2d. back to the filter of the configuration (checked when it is a plain pt cut)
  await setCollFilter(first, config);
  const m = /^\s*i\.pt\(\)\s*>\s*([\d.]+)\s*$/.exec(config);
  if (m) await verifyColl(`2d ${first}: restored ${config}`, +m[1], 0.15);
  else console.log(el(), "2d restored", JSON.stringify(config), JSON.stringify(await ev(`__summary()`)));

  // ---- 3. go to the first event of the file, if it does not pass
  if (firstPassing.join(":") == start.join(":")) {
    console.log(el(), "     3 skipped: the first event of the file passes the filter");
  } else {
    await ev(`(() => { const v = ${JSON.stringify(start)}; ["--runInput", "--lumiInput", "--eventInput"].forEach((s, i) => __ctl(s).setValue(v[i]));
       __main().goToEvent(); return true; })()`);
    await waitFor(`__ctl("--eventInput").getValue() == ${JSON.stringify(start[2])} && __ctl("--fileNav").getText().startsWith("1/")`, 20000).catch(() => {});
    await sleep(2500);
    const s3 = await log("3 go to " + start.join(":"));
    const [p3, n3] = parse(s3.label);
    check(isNaN(p3) && s3.label.startsWith("–/") && n3 == nSel && s3.color == "Warning",
          `3 event that does not pass: –/${nSel} passed (orange)`, s3.label);
    await shot("3-goto-not-passing.png");
    await toolbar("t3-goto-not-passing.png");
  }

  // ---- 4. the filter dialog, opened from the label
  await ev(`__ctl("--filterLabel").firePress(); true`);
  const opened = await waitFor(`__all("sap.m.Dialog").some(d => d.isOpen())`, 15000).catch(() => false);
  check(opened, "4 a click on the label opens the filter dialog");
  await sleep(1500);
  await shot("4-dialog-from-label.png");

  // ---- 5. a cut no event passes: withdrawn
  await ev(setExpr(`$${acName}.pt() > 100000`));
  await ev(applyF);
  await waitFor(`__state().label == "withdrawn"`, 600000).catch(() => {});
  await sleep(2500);
  await ev(`__all("sap.m.Dialog").find(d => d.isOpen()).close(); true`);
  await sleep(1000);
  const s5 = await log("5 no event passes");
  check(s5.label == "withdrawn" && s5.color == "Error" && s5.enable, "5 no event passes: withdrawn (red), EnableFilter stays ticked", s5.label);
  await shot("5-withdrawn.png");
  await toolbar("t5-withdrawn.png");

  // ---- 6. filter off
  await ev(`(() => { const c = __ctl("--enableFilter"); c.setSelected(false); c.fireSelect({selected:false}); return true; })()`);
  await waitFor(`__state().label == "(hidden)"`, 20000).catch(() => {});
  await sleep(1500);
  const s6 = await log("6 filter off");
  check(s6.label == "(hidden)" && !s6.enable, "6 EnableFilter unticked: label hidden");
  await toolbar("t6-filter-off.png");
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
