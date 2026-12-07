#!/bin/bash
# Download the headless shell of Chrome for Testing (linux64, Stable channel) for the
# cmsShowWeb GUI tests, into ${FWWEB_GUITEST_CHROME_DIR:-$HOME/.cache/fwweb-guitest}.
# fwwebGuiTest.sh looks for it there when no Chrome/Chromium is on the PATH and CHROME is
# not set. Run it again to update; remove the directory to uninstall.
set -eu
dir=${FWWEB_GUITEST_CHROME_DIR:-$HOME/.cache/fwweb-guitest}
mkdir -p "$dir"
index=https://googlechromelabs.github.io/chrome-for-testing/last-known-good-versions-with-downloads.json
url=$(curl -fsS "$index" | /usr/bin/python3 -c '
import json, sys
d = json.load(sys.stdin)["channels"]["Stable"]["downloads"]["chrome-headless-shell"]
print([x["url"] for x in d if x["platform"] == "linux64"][0])')
echo "downloading $url"
curl -fsSL -o "$dir/chrome-headless-shell.zip" "$url"
rm -rf "$dir/chrome-headless-shell-linux64"
(cd "$dir" && unzip -q chrome-headless-shell.zip && rm -f chrome-headless-shell.zip)
echo "installed $dir/chrome-headless-shell-linux64/chrome-headless-shell"
