// GUI test of the cmsShowWeb client: save the configuration with SaveConfig (FW2GUI::saveConfigurationAs,
// FWConfigurationManager::writeToFile) and restore it in a second cmsShowWeb started with
// --config-file (FWConfigurationManager::readFromFile).
//   1. changes in the GUI of the first server:
//      a. Add Collection: <module> (recoMET) as <name>
//      b. Jets: collection filter "i.pt() > 50" and color gold in the collection editor
//      c. Tracks hidden with its checkbox in the summary
//      d. event filter "$<name>.pt() > 30" as the only active filter, ApplyFilters
//   2. SaveConfig: the file dialog writes <outdir>/guitest.fwc, which has the changes of 1
//   3. common preferences: the theme opposite to the start one, Energy To Length 20 GeV/m
//   4. SaveConfig to the same file: the dialog asks to overwrite it, Ok; the file has 1 and 3
//   5. a second cmsShowWeb with --config-file <outdir>/guitest.fwc: its GUI shows the changes of 1 and 3
// usage: node configuration.mjs <client url> <outdir> [module=pfMetPuppi] [name=PuppiMET]
// The second server needs the environment of fwwebGuiTest.sh (see server.mjs).
// Exits with 0 only if all checks pass.
import { openBrowser, sleep } from "./cdp.mjs";
import { startServer } from "./server.mjs";
import { existsSync, readFileSync, rmSync, statSync } from "node:fs";
import { join, resolve } from "node:path";

const [url, outArg, acModule = "pfMetPuppi", acName = "PuppiMET"] = process.argv.slice(2);
if (!url || !outArg) { console.error("usage: node configuration.mjs <client url> <outdir> [module] [name]"); process.exit(2); }
const out = resolve(outArg);
const cfgName = "guitest.fwc", cfgPath = join(out, cfgName);
const jetsFilter = "i.pt() > 50", jetsColor = "gold", evFilter = `$${acName}.pt() > 30`, valToH = 20;

const t0 = Date.now(), el = () => ((Date.now() - t0) / 1000).toFixed(1) + "s";
let failures = 0;
const check = (ok, what, detail = "") => { if (!ok) failures++; console.log(el(), ok ? "ok  " : "FAIL", what, detail); };

const H = `
  window.__ctl = (s) => sap.ui.core.Element.registry.filter(c => c.getId().endsWith(s))[0];
  window.__all = (cls) => sap.ui.core.Element.registry.filter(c => c.getMetadata().getName() == cls);
  window.__main = () => { let c = __ctl("--fileNav"); while (c && !(c.getController && c.getController())) c = c.getParent(); return c.getController(); };
  window.__open = (title) => __all("sap.m.Dialog").find(d => d.isOpen() && d.getTitle() == title);
  // summary, collection editor (GED) and the EVE elements of the collections
  window.__item = (name) => __ctl("--Summary--tree").getItems().find(i => i.getDomRef() && i.getDomRef().innerText.trim() == name);
  window.__names = () => __ctl("--Summary--tree").getItems().map(i => i.getDomRef() && i.getDomRef().innerText.trim()).filter(Boolean);
  window.__sumCheck = (name) => __all("sap.m.CheckBox").find(c => c.getDomRef() && __item(name).getDomRef().contains(c.getDomRef()));
  window.__gedFilter = () => __all("sap.m.Input").find(i => i.getDomRef() && i.getDomRef().closest("[id*=GED]")
                                                     && /FilterEx/.test(i.getDomRef().parentElement.innerText + (i.getParent().getDomRef()||{}).innerText));
  window.__gedColor = () => __all("rootui5.eve7.controller.EVEColorButton").find(b => b.getDomRef() && b.getDomRef().closest("[id*=GED]"));
  window.__gedOpen = (name) => !!__gedFilter() && document.body.innerText.includes(name + " Editor");
  window.__ged = (name) => { if (__gedOpen(name)) return; const it = __item(name);
     __all("sap.m.Button").find(b => b.getIcon() == "sap-icon://edit" && b.getDomRef() && it.getDomRef().contains(b.getDomRef())).firePress(); };
  window.__elem = (name) => Object.values(__main().mgr.map).find(e => e && e.fName == name && e._typename == "FWWebEventItem");
  window.__rgb = (i) => (globalThis.EVE && EVE.JSR ? EVE.JSR : JSROOT).getColor(i);
  window.__coll = (name) => { const e = __elem(name); return e ? { color: e.fMainColor, rgb: __rgb(e.fMainColor), visible: e.fRnrSelf } : null; };
  // event filter: rows of the filter dialog and the label in the toolbar
  window.__panelTable = (h) => { const p = __all("sap.m.Panel").find(p => p.getHeaderText() == h);
     return p.getContent().find(c => c.getMetadata().getName() == "sap.m.Table"); };
  window.__filters = () => ["Collection Filters", "HLT Filters"].flatMap(h => __panelTable(h).getItems().map(it => ({
     expr: it.getCells()[0].getValue(), on: it.getCells().find(c => c.getMetadata().getName() == "sap.m.CheckBox").getSelected() })));
  window.__label = () => { const l = __ctl("--filterLabel"); return { enable: __ctl("--enableFilter").getSelected(), label: l.getVisible() ? l.getText() : "(hidden)" }; };
  // common preferences
  window.__theme = () => ({ dark: __main().themeIsDark, theme: sap.ui.getCore().getConfiguration().getTheme() });
  window.__valToH = () => __all("sap.m.StepInput").find(s => /Energy To Length/.test(s.getDescription()));
  window.__prefs = () => ({ dark: __ctl("--bgChange").getSelected(), valToH: __valToH().getValue() });
  true`;

// the configuration file: <config name="..."> blocks, <string> values
function readConfig(path) {
  const text = readFileSync(path, "utf8");
  const ent = (s) => s.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, "&");
  const root = { children: {} }, stack = [root];
  for (const m of text.matchAll(/<config name="([^"]*)"[^>]*>|<\/config>|<string>([\s\S]*?)<\/string>/g)) {
    const top = stack[stack.length - 1];
    if (m[1] !== undefined) { const n = { children: {} }; top.children[ent(m[1])] = n; stack.push(n); }
    else if (m[2] !== undefined) top.value = ent(m[2]);
    else stack.pop();
  }
  const get = (...path) => path.reduce((n, k) => n && n.children[k], root.children.top);
  return { text, get, value: (...path) => get(...path)?.value };
}
const filtersOf = (cfg) => Object.values(cfg.get("EventNavigator", "EventFilters")?.children || {})
  .map((f) => ({ expr: f.children.expression?.value, on: f.children.enabled?.value == "1" }));
// "3/4 passed" -> [3, 4]
const parse = (label) => { const m = /^(\S+)\/(\d+) passed$/.exec(label); return m ? [+m[1], +m[2]] : [NaN, NaN]; };

let b, server2;
try {
  b = await openBrowser(out);
  const { ev, waitFor, shot } = b;
  const load = async (u) => {
    await b.navigate(u);
    await waitFor(`typeof sap != "undefined" && sap.ui.core.Element.registry.filter(c => c.getId().endsWith("--filterLabel")).length > 0`, 90000);
    await ev(H);
    await waitFor(`/\\d+\\/\\d+/.test(__ctl("--fileNav").getText()) && !!__elem("Jets")`, 90000);
    await sleep(4000);
  };
  const gedFilterOf = async (name) => {
    await ev(`__ged(${JSON.stringify(name)}); true`);
    await waitFor(`__gedOpen(${JSON.stringify(name)})`, 15000);
    await sleep(800);
    return ev(`__gedFilter().getValue()`);
  };
  const openPrefs = async () => {
    await ev(`__ctl("--fwedit").firePress(); true`);
    await waitFor(`!!__ctl("--prefDialog") && __ctl("--prefDialog").isOpen() && !!__valToH()`, 15000);
    await sleep(500);
  };
  const openFilters = async () => {
    await ev(`__ctl("--eventFilter").firePress(); true`);
    await waitFor(`__all("sap.m.Dialog").some(d => d.isOpen()) && !!__panelTable("Collection Filters")`, 15000);
    await sleep(1000);
  };
  // SaveConfig: the file dialog of the server, a file name, Ok (and Ok when it asks to overwrite)
  const save = async (step, overwrite) => {
    const before = existsSync(cfgPath) ? statSync(cfgPath).mtimeMs : 0;
    await ev(`__ctl("--saveConfig").firePress(); true`);
    const title = "Save Fireworks Configuration";
    // the server sends the directory and the default name, then the name can be changed
    await waitFor(`!!__open(${JSON.stringify(title)}) && __ctl("FileDialogFragment--breadcrumbs").getLinks().length > 0`, 30000);
    await sleep(1000);
    const dir = await ev(`(() => { const bc = __ctl("FileDialogFragment--breadcrumbs");
       return bc.getLinks().map(l => l.getText()).concat(bc.getCurrentLocationText()).join("/"); })()`);
    const name0 = await ev(`__ctl("FileDialogFragment--SelectedFile").getValue()`);
    check(dir.endsWith(out), `${step} SaveConfig: the file dialog opens in the directory of the server`, `${dir}, name ${name0}`);
    await ev(`(() => { const i = __ctl("FileDialogFragment--SelectedFile"); i.setValue(${JSON.stringify(cfgName)});
       i.fireLiveChange({value: ${JSON.stringify(cfgName)}}); return true; })()`);
    await sleep(500);
    await shot(`${step}-save-dialog.png`);
    await ev(`__open(${JSON.stringify(title)}).getEndButton().firePress(); true`);
    if (overwrite) {
      const warned = await waitFor(`!!__open("Warning")`, 15000).then(() => true, () => false);
      check(warned, `${step} SaveConfig to an existing file: the dialog asks to overwrite it`);
      if (warned) {
        await shot(`${step}-overwrite-warning.png`);
        await ev(`__open("Warning").getEndButton().firePress(); true`);
      }
    }
    await waitFor(`!__open(${JSON.stringify(title)})`, 15000).catch(() => {});
    let written = false;
    for (let t = 0; t < 60 && !written; t++) {
      written = existsSync(cfgPath) && statSync(cfgPath).mtimeMs > before;
      if (!written) await sleep(250);
    }
    await sleep(1000);
    check(written && !(await ev(`!!__open(${JSON.stringify(title)})`)), `${step} SaveConfig: ${cfgPath} written, dialog closed`);
    return written ? readConfig(cfgPath) : null;
  };

  rmSync(cfgPath, { force: true });
  await load(url);

  // ---- 0. the values of the configuration the server started with
  const d0 = {
    names: await ev(`__names()`), jetsFilter: await gedFilterOf("Jets"), jets: await ev(`__coll("Jets")`),
    tracks: await ev(`__coll("Tracks")`), theme: await ev(`__theme()`), label: await ev(`__label()`),
  };
  console.log(el(), "start", JSON.stringify(d0));
  // Step 3 switches to the other theme, so the test does not depend on the default one.
  const dark0 = !!d0.theme.dark, dark3 = !dark0, themeName = (d) => (d ? "dark" : "bright");
  check(!d0.names.includes(acName) && d0.jetsFilter != jetsFilter && d0.tracks?.visible && !d0.label.enable,
        `0 start: no ${acName}, Jets filter "${d0.jetsFilter}", Tracks shown, ${themeName(dark0)} theme, event filter off`);
  await shot("0-start.png");

  // ---- 1a. add a collection
  await ev(`__ctl("--addCollection").firePress(); true`);
  await waitFor(`!!__ctl("--ctable") && __ctl("--ctable").getItems().length > 0 && __ctl("--acdialog").isOpen()`, 120000);
  await ev(`__ctl("--csr").setValue(${JSON.stringify(acModule)}); __ctl("--csr").fireSearch({query: ${JSON.stringify(acModule)}}); true`);
  await sleep(800);
  const picked = await ev(`(() => { const t = __ctl("--ctable");
     const it = t.getItems().find(i => { const o = i.getBindingContext().getObject(); return o.purpose == "recoMET" && o.moduleLabel == ${JSON.stringify(acModule)}; });
     if (!it) return false; t.setSelectedItem(it, true); __ctl("--nameInput").setValue(${JSON.stringify(acName)}); return true; })()`);
  if (!picked) throw new Error("no recoMET row for " + acModule);
  await ev(`__ctl("--addAndCloseButton").firePress(); true`);
  await waitFor(`!__ctl("--acdialog").isOpen() && !!__item(${JSON.stringify(acName)}) && !!__elem(${JSON.stringify(acName)})`, 60000);
  await sleep(2000);
  check(true, `1a ${acModule} added as ${acName}`);

  // ---- 1b. Jets: filter and color in the collection editor
  await gedFilterOf("Jets");
  await ev(`(() => { const i = __gedFilter(); i.setValue(${JSON.stringify(jetsFilter)}); i.fireChange({value: ${JSON.stringify(jetsFilter)}}); return true; })()`);
  await sleep(1500);
  await ev(`__gedColor().firePress(); true`);
  await waitFor(`__all("rootui5.eve7.controller.EVEColorPopup").length > 0`, 10000);
  await sleep(500);
  await ev(`(() => { const p = __all("rootui5.eve7.controller.EVEColorPopup").pop(); p.fireColorSelect({value: ${JSON.stringify(jetsColor)}, defaultAction: false});
     p.close(); return true; })()`);
  await waitFor(`__coll("Jets").color != ${d0.jets.color}`, 15000).catch(() => {});
  await sleep(1500);
  const jets1 = await ev(`__coll("Jets")`);
  const jf1 = await gedFilterOf("Jets");
  check(jf1 == jetsFilter && jets1.color != d0.jets.color, `1b Jets: filter "${jetsFilter}", color ${jetsColor}`,
        `filter "${jf1}", color ${d0.jets.color} ${d0.jets.rgb} -> ${jets1.color} ${jets1.rgb}`);

  // ---- 1c. hide Tracks with the checkbox of the summary
  await ev(`(() => { const c = __sumCheck("Tracks"); c.setSelected(false); c.fireSelect({selected: false}); return true; })()`);
  await waitFor(`__coll("Tracks").visible === false`, 15000).catch(() => {});
  const tracks1 = await ev(`__coll("Tracks")`);
  check(tracks1.visible === false, "1c Tracks hidden in the summary", JSON.stringify(tracks1));

  // ---- 1d. event filter on the new collection, the only active one
  await openFilters();
  await ev(`(() => { for (const h of ["Collection Filters", "HLT Filters"]) for (const it of __panelTable(h).getItems()) {
       const cb = it.getCells().find(c => c.getMetadata().getName() == "sap.m.CheckBox"); cb.setSelected(false); cb.fireSelect({selected:false}); }
     const p = __all("sap.m.Panel").find(p => p.getHeaderText() == "Collection Filters");
     p.getContent().find(c => c.getIcon && c.getIcon() == "sap-icon://sys-add").firePress(); return true; })()`);
  await sleep(500);
  await ev(`(() => { const items = __panelTable("Collection Filters").getItems(); const row = items[items.length - 1];
     row.getCells()[0].setValue(${JSON.stringify(evFilter)}); row.getCells()[1].setSelected(true); row.getCells()[1].fireSelect({selected:true}); return true; })()`);
  await ev(`__all("sap.m.Button").find(b => b.getText() == "ApplyFilters").firePress(); true`);
  await waitFor(`/passed|withdrawn/.test(__label().label)`, 600000);
  await sleep(2000);
  const f1 = await ev(`__filters()`), l1 = await ev(`__label()`);
  const [, nSel] = parse(l1.label);
  await ev(`__all("sap.m.Dialog").find(d => d.isOpen()).close(); true`);
  await sleep(1000);
  check(nSel > 0 && l1.enable && f1.filter((f) => f.on).map((f) => f.expr).join() == evFilter,
        `1d event filter "${evFilter}" the only active one, on`, `${l1.label}; ${f1.length} rows`);
  await shot("1-changed.png");

  // ---- 2. save: the file has the changes
  const c2 = await save("2", false);
  if (c2) {
    const it = c2.get("EventItems", acName);
    check(!!it && it.children.moduleLabel?.value == acModule, `2 file: collection ${acName} of ${acModule}`,
          it ? `type ${it.children.type?.value}, purpose ${it.children.purpose?.value}` : "missing");
    check(c2.value("EventItems", "Jets", "filterExpression") == jetsFilter && c2.value("EventItems", "Jets", "color") == String(jets1.color),
          "2 file: Jets filter and color", `"${c2.value("EventItems", "Jets", "filterExpression")}", color ${c2.value("EventItems", "Jets", "color")}`);
    check(c2.value("EventItems", "Tracks", "isVisible") == "f", "2 file: Tracks not visible", c2.value("EventItems", "Tracks", "isVisible"));
    const ff = filtersOf(c2);
    check(ff.filter((f) => f.on).map((f) => f.expr).join() == evFilter && c2.value("EventNavigator", "EventFilter_enabled") == "1",
          "2 file: the event filter, the only enabled one, filtering on", JSON.stringify(ff));
    check(c2.value("CommonPreferences", "BlackBg") == (dark0 ? "1" : "0"), `2 file: ${themeName(dark0)} background (not changed yet)`,
          c2.value("CommonPreferences", "BlackBg"));
  }

  // ---- 3. common preferences: the other theme, energy scale
  await openPrefs();
  await ev(`(() => { const c = __ctl("--bgChange"); c.setSelected(${dark3}); c.fireSelect({selected: ${dark3}}); return true; })()`);
  await waitFor(`__theme().dark === ${dark3}`, 15000).catch(() => {});
  await ev(`(() => { const s = __valToH(); s.setValue(${valToH}); s.fireChange({value: ${valToH}}); return true; })()`);
  await sleep(2000);
  const t3 = await ev(`__theme()`), p3 = await ev(`__prefs()`);
  check(t3.dark === dark3 && p3.dark === dark3 && p3.valToH == valToH,
        `3 preferences: Dark Mode ${dark3 ? "on" : "off"}, Energy To Length ${valToH}`, JSON.stringify({ ...t3, ...p3 }));
  await shot("3-preferences.png");
  await ev(`__ctl("--prefDialog").close(); true`);
  await sleep(500);

  // ---- 4. save again to the same file
  const c4 = await save("4", true);
  if (c4) {
    check(c4.value("CommonPreferences", "BlackBg") == (dark3 ? "1" : "0") && +c4.value("CommonPreferences", "EnergyToLength [GeV/m]") == valToH,
          `4 file: ${themeName(dark3)} background, Energy To Length`,
          `BlackBg ${c4.value("CommonPreferences", "BlackBg")}, EnergyToLength ${c4.value("CommonPreferences", "EnergyToLength [GeV/m]")}`);
    check(c4.value("EventItems", "Jets", "filterExpression") == jetsFilter && !!c4.get("EventItems", acName)
          && filtersOf(c4).filter((f) => f.on).map((f) => f.expr).join() == evFilter, "4 file: the changes of 1 are still there");
  }

  // ---- 5. a second server restores the saved configuration
  server2 = await startServer({ args: ["--config-file", cfgPath], cwd: out, log: "server-restored.log" });
  console.log(el(), "restore:", server2.command, "(pid", server2.pid + ")");
  await load(server2.url);
  const log2 = server2.text();
  check(log2.includes(`Config ${cfgPath}`) && !/Unable to load configuration/.test(log2), `5 server reads ${cfgName}`,
        (log2.match(/^.*(Config|configuration).*$/gm) || []).join("; "));
  const names5 = await ev(`__names()`);
  check(names5.includes(acName), `5 restored: collection ${acName}`, names5.join(" | "));
  const jf5 = await gedFilterOf("Jets"), jets5 = await ev(`__coll("Jets")`);
  check(jf5 == jetsFilter, "5 restored: Jets filter in the collection editor", `"${jf5}"`);
  check(jets5.rgb == jets1.rgb, `5 restored: Jets color ${jetsColor}`, `saved ${jets1.color} ${jets1.rgb}, restored ${jets5.color} ${jets5.rgb}`);
  const tracks5 = await ev(`__coll("Tracks")`), tcb5 = await ev(`__sumCheck("Tracks").getSelected()`);
  check(tracks5.visible === false && tcb5 === false, "5 restored: Tracks hidden, unticked in the summary", JSON.stringify({ ...tracks5, checkbox: tcb5 }));
  await waitFor(`/passed|withdrawn/.test(__label().label)`, 600000).catch(() => {});
  await sleep(2000);
  const l5 = await ev(`__label()`);
  const [, n5] = parse(l5.label);
  check(l5.enable && n5 == nSel, `5 restored: event filter on, ${nSel} events pass`, l5.label);
  await openFilters();
  const f5 = await ev(`__filters()`);
  check(f5.filter((f) => f.on).map((f) => f.expr).join() == evFilter, `5 restored: "${evFilter}" the only active row of the filter dialog`,
        JSON.stringify(f5.filter((f) => f.on)));
  await shot("5-restored-filters.png");
  await ev(`__all("sap.m.Dialog").find(d => d.isOpen()).close(); true`);
  await sleep(500);
  const t5 = await ev(`__theme()`);
  await openPrefs();
  const p5 = await ev(`__prefs()`);
  check(t5.dark === dark3 && p5.dark === dark3 && p5.valToH == valToH,
        `5 restored: ${themeName(dark3)} theme, Dark Mode ${dark3 ? "on" : "off"}, Energy To Length ${valToH}`, JSON.stringify({ ...t5, ...p5 }));
  await shot("5-restored-preferences.png");
  await ev(`__ctl("--prefDialog").close(); true`);
  await sleep(1000);
  await shot("5-restored.png");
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
if (server2) await server2.stop();
console.log(failures ? `${failures} CHECK(S) FAILED` : "ALL CHECKS PASSED", "- screenshots in", out);
process.exit(failures ? 1 : 0);
