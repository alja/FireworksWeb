# GUI tests of the cmsShowWeb client

The tests drive the cmsShowWeb web client in headless Chrome and use the UI5 controls the
way a user does. Each prints ok/FAIL (or PASS/FAIL) per check and the browser console
errors, saves screenshots, and exits with 0 only if all checks pass.

| scram test                      | script               | what it checks |
|---------------------------------|----------------------|----------------|
| `FWWebGuiNavigation`            | `fwguitest.mjs`      | Next Event; event filter on MET from FilterDialog: a subset selected, EnableFilter ticked, First + Next visit only the selected events while the filter label shows `1/N passed` .. `N/N passed`, unticked all events again and the label hidden; the Add Collections dialog lists collections |
| `FWWebGuiEventFilter`           | `eventfilter.mjs`    | Add Collection (`pfMetPuppi` as `PuppiMET`), event filter on it, filtered navigation, a cut every event passes, collection filter on the first collection while the event filter is on |
| `FWWebGuiFilterLabel`           | `filterlabel.mjs`    | the filter label in the toolbar: filtering..., `N/M passed` while stepping, unchanged by a collection filter, `–/M passed` on an event that does not pass, click opens FilterDialog, `withdrawn`, hidden when the filter is off |
| `FWWebGuiCollectionFilter`      | `itemfilter.mjs`     | collection filter (`FilterExpr`) of Jets in the collection editor: the config filter, `i.pt() > 100`, cleared; a jets collection added with a filter from the Add Collection dialog |
| `FWWebGuiFirstCollectionFilter` | `firstcollfilter.mjs`| collection filter on the first collection of the summary: the config filter, an et cut (also on the next event), a pt cut, a cut nothing passes, the config filter restored |
| `FWWebGuiConfiguration`         | `configuration.mjs`  | SaveConfig and restore: a collection added, Jets filter and color, Tracks hidden, an event filter, the theme switched to the other one and the energy scale; saved with the file dialog of SaveConfig (and saved again, over the same file), checked in the `.fwc` file, then a second cmsShowWeb started with `--config-file` must show all of it |

The collection-filter checks read the Table view: `Filtered` must be 1 exactly for the items
above the cut (items within the rounding of the table, 0.05, are not counted).

## Running with scram

```bash
scram b runtests                              # all tests of the area
scram b -j 6 runtests                         # in parallel (about 3 minutes)
scram b runtests_FWWebGuiFilterLabel          # one test
```

`fwwebGuiTest.sh` (in `Core/test`, called from `BuildFile.xml`) runs one test: it starts a
fresh `cmsShowWeb.exe` on a free port (10100-10399), runs the script against
`https://localhost:<port>/win1/`, and stops the server. A fresh server is needed because a
session keeps its event, filters and added collections between client connections.

The output of a test goes to the tmp directory of the area, next to the log of scram:

```
$CMSSW_BASE/tmp/$SCRAM_ARCH/src/FireworksWeb/Core/test/<test>/testing.log
$CMSSW_BASE/tmp/$SCRAM_ARCH/src/FireworksWeb/Core/test/<test>/*.png
$CMSSW_BASE/tmp/$SCRAM_ARCH/src/FireworksWeb/Core/test/<test>/server.log
```

`FWWebGuiConfiguration` also leaves the saved `guitest.fwc` and the log of the second server,
`server-restored.log`, there. A test that needs a server of its own uses `startServer()` of
`server.mjs`; it reads the same data file (`fwwebGuiTest.sh` exports `FWWEB_GUITEST_FILE` and the
library path of the area for it).

`scram b runtests` needs a release whose `config/BuildFile.xml` builds `test` directories
(`<classpath path="+Project/+SubSystem/+Package/test+test"/>`): the CMSSW_20_1 FWLITE release has
it, the CMSSW_17 FWLITE one does not. There, or to run a test without scram, call the wrapper
in the environment of the area:

```bash
SCRAM_TEST_NAME=FWWebGuiFilterLabel src/FireworksWeb/Core/test/fwwebGuiTest.sh filterlabel.mjs
```

### Requirements

- **Data file**: by default `/data2/CMSSW_20_1_relval-samples/RelValTTBar_CMSSW_20_1_X.root`
  for CMSSW_20 and later, `/data2/CMSSW_12_5_relval-samples/RelValTTBarReco.root` before
  (vocms0101). The checks use collections of the AOD configuration of these samples (e.g. `Jets`,
  `pfMetPuppi`, `ak4PFJetsPuppi`).
- **Node >= 22**: `node` on the PATH, else the newest LCG build on cvmfs
  (`/cvmfs/sft.cern.ch/lcg/releases/nodejs`), run with the libstdc++ of the release's gcc.
- **Chrome**: Chrome/Chromium on the PATH, else the headless shell of Chrome for Testing,
  installed once with
  ```bash
  Core/test/gui/install-chrome.sh      # into ~/.cache/fwweb-guitest (about 300 MB)
  ```

If one of these is missing the test is skipped: it passes with `SKIPPED <reason>` in its
`testing.log`.

WebGL without a GPU: when Mesa's EGL is installed Chrome renders with Mesa (llvmpipe), else
with its own SwiftShader. On vocms0101 SwiftShader's Vulkan driver crashes Chrome's GPU process
on the EVE RenderCore shaders (the views stay empty); Mesa works.

### Environment

| variable                    | meaning                                                   | default |
|-----------------------------|-----------------------------------------------------------|---------|
| `FWWEB_GUITEST_FILE`        | data file                                                 | see above |
| `FWWEB_GUITEST_TIMEOUT`     | seconds for one test                                      | 900 |
| `FWWEB_GUITEST_CHROME_DIR`  | where `install-chrome.sh` puts the headless shell         | `~/.cache/fwweb-guitest` |
| `NODE`                      | Node binary                                               | see above |
| `CHROME`                    | Chrome/Chromium binary                                    | see above |
| `CHROME_GL`                 | `gl-egl` (Mesa) or `swiftshader`                          | `gl-egl` if Mesa's EGL is there |
| `CHROME_FLAGS`              | extra Chrome flags                                        | |
| `CHROME_LOG`                | file for the output of Chrome                             | none |
| `FW_FILTER`                 | filter of `fwguitest.mjs`                                 | `$MET.pt()>30` (`$Met` with the AOD configuration) |
| `FW_EXPECT`                 | comma separated event numbers `FW_FILTER` must select     | not checked |

## Running by hand

Against a server you started yourself (and a tunnel to it), with Node >= 22 and Chrome:

```bash
node Core/test/gui/filterlabel.mjs https://localhost:10084/win1/ guitest-out
```

The scripts take `<client url> <outdir>` and then their own optional arguments (see the
comment at the top of each script). `cdp.mjs` has the common code: Chrome over the DevTools
protocol, screenshots, console errors. `configuration.mjs` starts its second server with
`server.mjs`, so it runs only with `fwwebGuiTest.sh` (or with `FWWEB_GUITEST_FILE` set and
`cmsShowWeb.exe` on the PATH).

From a desktop, `run-guitest.sh` starts a fresh cmsShowWeb on a remote host, tunnels to it and
runs `fwguitest.mjs`:

```bash
Core/test/gui/run-guitest.sh vocms0101 /home/viz/CMSSW_20_1_window_manager \
    /data2/CMSSW_20_1_relval-samples/RelValZMM_14_noPU_MINIAODSIM_CMSSW_20_0_0.root
```

For `RelValZMM_14_noPU_MINIAODSIM_CMSSW_20_0_0.root` (10 events) `$MET.pt()>30` selects
events 2 and 8, so `FW_EXPECT=2,8` makes the filter step an exact check.
