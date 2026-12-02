#!/bin/bash
# Run the cmsShowWeb GUI test (fwguitest.mjs) from a desktop against a fresh cmsShowWeb
# started on a remote host.
#
# usage: run-guitest.sh <ssh host> <CMSSW area on the host> <data file on the host> [outdir]
#   e.g. run-guitest.sh vocms0101 /home/viz/CMSSW_20_1_window_manager \
#            /data2/CMSSW_20_1_relval-samples/RelValZMM_14_noPU_MINIAODSIM_CMSSW_20_0_0.root
#
# The environment of the area is set up from its own .SCRAM files (SCRAM_ARCH and the
# cmsset_default.sh of RELEASETOP), so the area needs no extra setup script.
# Extra environment for fwguitest.mjs (CHROME, FW_FILTER, FW_EXPECT) is passed through.
# Needs on the desktop: ssh access to the host, Node >= 22 and Chrome/Chromium.

set -u
host=${1:?ssh host}; area=${2:?CMSSW area}; file=${3:?data file}; outdir=${4:-guitest-out}
here=$(cd "$(dirname "$0")" && pwd)

# start a fresh server on a free port; print "<port> <pid> <log>"
read -r port pid log < <(ssh -o BatchMode=yes "$host" bash -s -- "$area" "$file" <<'EOF' 2>/dev/null
area=$1; file=$2
arch=$(ls "$area/.SCRAM" | grep -m1 _amd64_ || ls "$area/.SCRAM" | grep -m1 _)
top=$(sed -n 's/^RELEASETOP=//p' "$area/.SCRAM/$arch/Environment")
export SCRAM_ARCH=$arch
source "${top%%/$arch/*}/cmsset_default.sh"
cd "$area" && eval $(scram runtime -sh)
for p in $(seq 10084 10099); do ss -ltn | grep -q ":$p " || { port=$p; break; }; done
log=$(mktemp /tmp/fwguitest-server-XXXXXX.log)
setsid nohup cmsShowWeb.exe --port $port "$file" > "$log" 2>&1 < /dev/null &
echo "$port $! $log"
EOF
)
[ -n "${pid:-}" ] || { echo "could not start cmsShowWeb on $host"; exit 2; }
echo "cmsShowWeb on $host: port $port, pid $pid, log $log"

tunnel=
cleanup() {
  [ -n "$tunnel" ] && kill "$tunnel" 2>/dev/null
  ssh -o BatchMode=yes "$host" "kill $pid 2>/dev/null; rm -f $log" 2>/dev/null
}
trap cleanup EXIT

# wait for the server, up to 5 minutes (opening a file on EOS can be slow)
for i in $(seq 60); do
  ssh -o BatchMode=yes "$host" "grep -q 'Starting HTTP server' $log" 2>/dev/null && break
  ssh -o BatchMode=yes "$host" "kill -0 $pid" 2>/dev/null || { echo "cmsShowWeb exited:"; ssh "$host" "tail -20 $log" 2>/dev/null; exit 2; }
  sleep 5
done

ssh -o BatchMode=yes -N -L "$port:localhost:$port" "$host" 2>/dev/null &
tunnel=$!
sleep 2

node "$here/fwguitest.mjs" "https://localhost:$port/win1/" "$outdir"
