// Shared helpers of the cmsShowWeb GUI tests: headless Chrome driven over the Chrome
// DevTools protocol (CDP), with Node >= 22 (built-in fetch and WebSocket).
//
//   const b = await openBrowser(outdir);
//   await b.navigate(url);
//   await b.ev("1 + 1");                  // evaluate an expression in the page
//   await b.waitFor("cond", 30000);       // poll an expression until it is truthy
//   await b.shot("name.png"[, clip]);     // screenshot into outdir
//   b.errors()                            // console errors and exceptions of the page
//   await b.close();
//
// Chrome: $CHROME, else the first of google-chrome, chromium-browser, chromium and
// chrome-headless-shell on the PATH. Chrome picks a free debugging port itself, so several
// tests can run at the same time. $CHROME_FLAGS adds flags, $CHROME_LOG names a file for the
// output of Chrome. The page is 1600x1000 whatever the window does (ROOT resizes it).
//
// WebGL without a GPU: with $CHROME_GL=gl-egl (the default when Mesa's EGL is installed) ANGLE
// renders with Mesa (llvmpipe), with $CHROME_GL=swiftshader with Chrome's SwiftShader. On vocms0101
// SwiftShader's Vulkan driver crashes the GPU process on the EVE RenderCore shaders, Mesa works.
import { spawn, spawnSync } from "node:child_process";
import { writeFileSync, mkdtempSync, mkdirSync, readFileSync, rmSync, openSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export function chromeBinary() {
  return process.env.CHROME ||
    ["google-chrome", "chromium-browser", "chromium", "chrome-headless-shell"].find((b) => spawnSync("which", [b]).status === 0);
}

export async function openBrowser(outdir) {
  mkdirSync(outdir, { recursive: true });
  const bin = chromeBinary();
  if (!bin) throw new Error("no Chrome/Chromium found, set CHROME");
  const prof = mkdtempSync(join(tmpdir(), "fwweb-guitest-"));
  const mesa = ["/usr/lib64/libEGL_mesa.so.0", "/usr/lib/x86_64-linux-gnu/libEGL_mesa.so.0"].some((f) => existsSync(f));
  const glFlags = (process.env.CHROME_GL || (mesa ? "gl-egl" : "swiftshader")) == "gl-egl"
    ? ["--use-angle=gl-egl", "--ignore-gpu-blocklist"] : ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"];
  const extra = (process.env.CHROME_FLAGS || "").split(/\s+/).filter(Boolean);
  const log = process.env.CHROME_LOG ? openSync(process.env.CHROME_LOG, "a") : "ignore";
  // Chrome brings its own libraries: keep the library path of Node (e.g. a newer libstdc++) away from it
  const env = { ...process.env };
  delete env.LD_LIBRARY_PATH;
  const chrome = spawn(bin, ["--headless", "--remote-debugging-port=0", "--user-data-dir=" + prof, "--no-first-run",
    "--ignore-certificate-errors", ...glFlags, "--window-size=1600,1000", ...extra, "about:blank"],
    { stdio: ["ignore", log, log], env });
  const exited = new Promise((r) => chrome.once("exit", r));
  // no Chrome left behind when the test ends early (an exception, or timeout killing Node)
  process.once("exit", () => { try { chrome.kill("SIGKILL"); rmSync(prof, { recursive: true, force: true }); } catch (e) {} });
  for (const s of ["SIGTERM", "SIGINT", "SIGHUP"]) process.once(s, () => process.exit(128 + { SIGTERM: 15, SIGINT: 2, SIGHUP: 1 }[s]));

  // Chrome writes the port it listens on into the profile directory
  let port, target;
  for (let i = 0; i < 150 && !target; i++) {
    try {
      port ||= readFileSync(join(prof, "DevToolsActivePort"), "utf8").split("\n")[0];
      target = (await (await fetch(`http://127.0.0.1:${port}/json`)).json()).find((t) => t.type == "page");
    } catch (e) {}
    if (!target) await sleep(200);
  }
  if (!target) { chrome.kill(); throw new Error(`Chrome (${bin}) did not start`); }

  const ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((r, j) => { ws.onopen = r; ws.onerror = j; });
  let id = 0;
  const pending = new Map(), logs = [];
  ws.onmessage = (m) => {
    const d = JSON.parse(m.data);
    if (d.id && pending.has(d.id)) { pending.get(d.id)(d.result || d); pending.delete(d.id); }
    else if (d.method == "Runtime.consoleAPICalled" && d.params.type == "error")
      logs.push(d.params.args.map((a) => a.value || a.description).join(" "));
    else if (d.method == "Runtime.exceptionThrown")
      logs.push("EXC " + (d.params.exceptionDetails.exception?.description || d.params.exceptionDetails.text));
  };
  const send = (method, params = {}) => new Promise((res) => {
    const i = ++id; pending.set(i, res); ws.send(JSON.stringify({ id: i, method, params }));
  });
  await send("Runtime.enable");
  await send("Page.enable");
  await send("Emulation.setDeviceMetricsOverride", { width: 1600, height: 1000, deviceScaleFactor: 1, mobile: false });

  const b = {
    send, logs,
    async navigate(url) { await send("Page.navigate", { url }); },
    async ev(e) {
      const r = await send("Runtime.evaluate", { expression: e, awaitPromise: true, returnByValue: true });
      if (r.exceptionDetails) throw new Error("eval: " + JSON.stringify(r.exceptionDetails).slice(0, 500));
      return r.result.value;
    },
    async waitFor(e, ms = 30000) {
      const t0 = Date.now();
      while (Date.now() - t0 < ms) { try { if (await b.ev(e)) return true; } catch (x) {} await sleep(250); }
      throw new Error("timeout: " + e);
    },
    async shot(name, clip) {
      const r = await send("Page.captureScreenshot", clip ? { format: "png", clip: { ...clip, scale: 1 } } : { format: "png" });
      writeFileSync(join(outdir, name), Buffer.from(r.data, "base64"));
    },
    // console errors, without the known harmless UI5 messages
    errors: () => logs.filter((l) => !/Component-preload|Defining the object type/.test(l)),
    async close() {
      try { ws.close(); } catch (e) {}
      chrome.kill();
      await Promise.race([exited, sleep(5000)]);
      try { rmSync(prof, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); } catch (e) {}
    },
  };
  return b;
}
