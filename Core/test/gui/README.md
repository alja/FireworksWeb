# GUI test of the cmsShowWeb client

`fwguitest.mjs` drives the cmsShowWeb web client in headless Chrome and uses the UI5
controls the way a user does:

1. **Next Event** five times: every press must show a new event.
2. **Event filter**: open FilterDialog, add a collection filter and make it the only active
   one, press ApplyFilters. The status must show a subset of events selected and the
   toolbar EnableFilter must be ticked. First Event + Next must visit only the selected
   events; unticking EnableFilter must give all events again.
3. **Add Collections**: the dialog must open and list collections.

It prints PASS/FAIL per check and the browser console errors, saves a screenshot per step
in the output directory, and exits with 0 only if all checks pass.

## Requirements

On the machine that runs the test (a desktop is fine): Node >= 22 (built-in WebSocket),
Chrome or Chromium, and ssh access to the host that runs cmsShowWeb.

## Running

The test needs a fresh cmsShowWeb session: a session keeps its event position and filters
between client connections. `run-guitest.sh` starts one on a free port (10084-10099) in the
given CMSSW area, tunnels to it, runs the test, and stops the server again:

```bash
Core/test/gui/run-guitest.sh vocms0101 /home/viz/CMSSW_20_1_window_manager \
    /data2/CMSSW_20_1_relval-samples/RelValZMM_14_noPU_MINIAODSIM_CMSSW_20_0_0.root
```

The environment of the area is taken from its `.SCRAM` files, so this works for any area
(e.g. a CMSSW_17 one with a CMSSW_17 data file).

Against a server you started yourself (and a tunnel to it):

```bash
node Core/test/gui/fwguitest.mjs https://localhost:10084/win1/ guitest-out
```

## Options (environment)

| variable    | meaning                                                           | default          |
|-------------|-------------------------------------------------------------------|------------------|
| `FW_FILTER` | filter expression used in step 2                                  | `$MET.pt()>30`   |
| `FW_EXPECT` | comma separated event numbers the filter must select, e.g. `2,8`  | not checked      |
| `CHROME`    | Chrome/Chromium binary                                            | first one found  |

For `RelValZMM_14_noPU_MINIAODSIM_CMSSW_20_0_0.root` (10 events) `$MET.pt()>30` selects
events 2 and 8, so `FW_EXPECT=2,8` makes step 2 an exact check.
