#!/bin/bash
# Runs one GUI test of the cmsShowWeb client (a script in gui/) for "scram b runtests":
# starts a fresh cmsShowWeb.exe on a free port, runs the test with Node in headless Chrome
# against https://localhost:<port>/win1/, and stops the server again.
#
# usage: fwwebGuiTest.sh <test script in gui/> [test arguments after <url> <outdir>]
#
# Output (screenshots, server.log) goes to $CMSSW_BASE/tmp/$SCRAM_ARCH/src/FireworksWeb/Core/test/<test>/,
# next to the testing.log of scram. The test is skipped (exit 0, "SKIPPED" in testing.log) when
# Node >= 22, Chrome or the data file are not found.
#
# env: FWWEB_GUITEST_FILE     data file (default: the TTBar relval of /data2 that fits the release)
#      NODE                   Node >= 22 (default: node on the PATH, else the newest LCG one on cvmfs)
#      CHROME                 Chrome/Chromium (default: on the PATH, else the one of gui/install-chrome.sh)
#      FWWEB_GUITEST_TIMEOUT  seconds for the test (default 900)
set -u
here=$(cd "$(dirname "$0")" && pwd)
script=${1:?usage: fwwebGuiTest.sh <test script in gui/> [arguments]}; shift
name=${SCRAM_TEST_NAME:-${script%.mjs}}
skip() { echo "SKIPPED $name: $*"; exit 0; }

[ -n "${CMSSW_BASE:-}" ] || { echo "no CMSSW environment: run it with scram b runtests"; exit 1; }
rel=${here#"$CMSSW_BASE"/}
[ "$rel" != "$here" ] || rel=fwweb-guitest
out=$CMSSW_BASE/tmp/$SCRAM_ARCH/$rel/$name

# ---- data file: CMSSW_20 and later read the io_v1 data formats
major=$(echo "${CMSSW_VERSION:-}" | sed -n 's/^CMSSW_\([0-9]*\)_.*/\1/p')
if [ "${major:-0}" -ge 20 ]; then file=/data2/CMSSW_20_1_relval-samples/RelValTTBar_CMSSW_20_1_X.root
else file=/data2/CMSSW_12_5_relval-samples/RelValTTBarReco.root; fi
file=${FWWEB_GUITEST_FILE:-$file}
[ -r "$file" ] || skip "data file $file not found (set FWWEB_GUITEST_FILE)"

# ---- Node >= 22; the LCG builds need a newer libstdc++ than the system one, the one of the
# release's gcc is fine (and nothing else from the release is put on the library path)
gcclib=$(dirname "$(g++ -print-file-name=libstdc++.so.6 2>/dev/null)" 2>/dev/null)
node_ok() { [ -x "$1" ] && LD_LIBRARY_PATH=$gcclib "$1" -e 'process.exit(+process.versions.node.split(".")[0] >= 22 && typeof WebSocket == "function" ? 0 : 1)' 2>/dev/null; }
if [ -z "${NODE:-}" ]; then
  for n in $(command -v node) $(ls -d /cvmfs/sft.cern.ch/lcg/releases/nodejs/*/x86_64-el*-opt/bin/node 2>/dev/null | sort -V -r); do
    node_ok "$n" && { NODE=$n; break; }
  done
fi
[ -n "${NODE:-}" ] && node_ok "$NODE" || skip "no Node >= 22 found (set NODE)"

# ---- Chrome
if [ -z "${CHROME:-}" ]; then
  CHROME=$(command -v google-chrome chromium-browser chromium chrome-headless-shell 2>/dev/null | head -1)
  c=${FWWEB_GUITEST_CHROME_DIR:-$HOME/.cache/fwweb-guitest}/chrome-headless-shell-linux64/chrome-headless-shell
  [ -n "$CHROME" ] || [ ! -x "$c" ] || CHROME=$c
fi
[ -n "${CHROME:-}" ] && [ -x "$CHROME" ] || skip "no Chrome found: run $here/gui/install-chrome.sh once, or set CHROME"
export CHROME

# ---- a fresh cmsShowWeb: a session keeps its event, filters and collections between connections
mkdir -p "$out" && rm -f "$out"/*.png "$out"/server*.log "$out"/*.fwc
cd "$out" || exit 1
port=
for p in $(shuf -i 10100-10399); do ss -ltn | grep -q ":$p " || { port=$p; break; }; done
[ -n "$port" ] || { echo "no free port"; exit 1; }
cmsShowWeb.exe --port "$port" "$file" > server.log 2>&1 < /dev/null &
pid=$!
trap 'kill $pid 2>/dev/null; for i in 1 2 3 4 5; do kill -0 $pid 2>/dev/null || break; sleep 1; done; kill -9 $pid 2>/dev/null' EXIT
for i in $(seq 300); do
  grep -q "Starting HTTP server" server.log && break
  kill -0 $pid 2>/dev/null || { echo "cmsShowWeb.exe exited:"; tail -30 server.log; exit 1; }
  sleep 1
done
grep -q "Starting HTTP server" server.log || { echo "cmsShowWeb.exe did not start in 5 minutes:"; tail -30 server.log; exit 1; }

echo "test     $here/gui/$script $*"
echo "server   cmsShowWeb.exe --port $port $file (pid $pid)"
echo "node     $NODE"
echo "chrome   $CHROME"
echo "output   $out"
# for a test that starts more servers (gui/server.mjs): the data file and the library path of the area
export FWWEB_GUITEST_FILE=$file FWWEB_GUITEST_LD_LIBRARY_PATH=${LD_LIBRARY_PATH:-}
LD_LIBRARY_PATH=$gcclib timeout "${FWWEB_GUITEST_TIMEOUT:-900}" "$NODE" "$here/gui/$script" "https://localhost:$port/win1/" "$out" "$@"
rc=$?
[ $rc -eq 124 ] && echo "test timed out after ${FWWEB_GUITEST_TIMEOUT:-900} s"
exit $rc
