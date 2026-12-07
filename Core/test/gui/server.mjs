// A cmsShowWeb.exe started by a test, for tests that need more than the server fwwebGuiTest.sh
// starts, e.g. a second one that reads the configuration the first one saved.
//
//   const s = await startServer({ args: ["--config-file", "saved.fwc"], cwd: outdir, log: "server2.log" });
//   await browser.navigate(s.url);
//   ...
//   await s.stop();
//
// It reads the same data file as the server of fwwebGuiTest.sh, which exports
//   FWWEB_GUITEST_FILE             the data file
//   FWWEB_GUITEST_LD_LIBRARY_PATH  the library path of the area (Node itself runs with another one)
// The port is a free one in 10100-10399; the server is killed when the test ends.
import { spawn, spawnSync } from "node:child_process";
import { openSync, closeSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { sleep } from "./cdp.mjs";

export async function startServer({ args = [], cwd = ".", log = "server2.log", timeoutS = 300 } = {}) {
  const file = process.env.FWWEB_GUITEST_FILE;
  if (!file) throw new Error("FWWEB_GUITEST_FILE is not set: run the test with fwwebGuiTest.sh");

  const listening = spawnSync("ss", ["-ltn"]).stdout?.toString() || "";
  const free = [];
  for (let p = 10100; p < 10400; p++) if (!listening.includes(`:${p} `)) free.push(p);
  if (!free.length) throw new Error("no free port in 10100-10399");
  const port = free[Math.floor(Math.random() * free.length)];

  const env = { ...process.env };
  if (process.env.FWWEB_GUITEST_LD_LIBRARY_PATH !== undefined) env.LD_LIBRARY_PATH = process.env.FWWEB_GUITEST_LD_LIBRARY_PATH;
  const logPath = join(cwd, log);
  const fd = openSync(logPath, "w");
  const cmd = ["--port", String(port), ...args, file];
  const srv = spawn("cmsShowWeb.exe", cmd, { cwd, env, stdio: ["ignore", fd, fd] });
  closeSync(fd);
  let exited = false, error = null;
  const done = new Promise((r) => srv.once("exit", () => { exited = true; r(); }));
  srv.once("error", (e) => { exited = true; error = e; });
  process.once("exit", () => { try { srv.kill("SIGKILL"); } catch (e) {} });

  const text = () => { try { return readFileSync(logPath, "utf8"); } catch (e) { return ""; } };
  for (let t = 0; !text().includes("Starting HTTP server"); t++) {
    if (exited || t > timeoutS * 4) {
      const tail = text().split("\n").slice(-30).join("\n");
      try { srv.kill("SIGKILL"); } catch (e) {}
      throw new Error(`cmsShowWeb.exe ${cmd.join(" ")} ${error ? error.message : exited ? "exited" : "did not start"}:\n${tail}`);
    }
    await sleep(250);
  }
  return {
    url: `https://localhost:${port}/win1/`, port, pid: srv.pid, log: logPath, command: "cmsShowWeb.exe " + cmd.join(" "),
    text,
    async stop() {
      if (exited) return;
      srv.kill("SIGTERM");
      await Promise.race([done, sleep(5000)]);
      if (!exited) srv.kill("SIGKILL");
    },
  };
}
