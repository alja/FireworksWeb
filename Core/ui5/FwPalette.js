// The Fireworks palette (FWColorManager on the server): the ROOT colors from paletteStart, whose RGB follow the
// background, as in desktop Fireworks. JSROOT knows only the standard ROOT colors, so the GUI defines these from the
// Common Preferences element (FWViewEnergyScale), before the views draw and again when the background changes.
sap.ui.define([], function () {
   "use strict";

   return {
      /** The Common Preferences element, the child of the FW2GUI element that carries the palette. */
      commonPreferences: function (mgr) {
         let world = (mgr.childs && mgr.childs[0] && mgr.childs[0].childs) || [];
         let gui = world.find(e => e && e._typename == "FW2GUI");
         return gui && (gui.childs || []).find(c => c && Array.isArray(c.palette));
      },

      /** Defines the palette of the Common Preferences element in JSROOT; true if a color changed. */
      define: function (prefs) {
         if (!prefs || !Array.isArray(prefs.palette) || !Number.isInteger(prefs.paletteStart))
            return false;
         let changed = false;
         prefs.palette.forEach((rgb, i) => {
            let idx = prefs.paletteStart + i;
            if (EVE.JSR.getColor(idx) !== rgb) {
               EVE.JSR.addColor(rgb, undefined, idx);
               changed = true;
            }
         });
         return changed;
      },

      /** Redraws the scenes from their cached render data, with the colors as JSROOT has them now. */
      redrawScenes: function (mgr) {
         for (let el of Object.values(mgr.map)) {
            if (!el || !el.$receivers)
               continue;
            for (let r of el.$receivers) {
               if (typeof r.redrawScene != "function")
                  continue;
               r.redrawScene();
               if (r.glctrl && r.glctrl.viewer)
                  r.glctrl.viewer.request_render();
            }
         }
      }
   };
});
