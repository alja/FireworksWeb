sap.ui.define(['rootui5/eve7/controller/Summary.controller',
   'rootui5/eve7/lib/EveManager',
   "sap/ui/layout/SplitterLayoutData",
   "rootui5/eve7/controller/Ged.controller",
   "sap/ui/core/mvc/XMLView",
   "sap/ui/model/json/JSONModel",
   "sap/m/CustomTreeItem",
   "sap/m/FlexBox",
   "sap/m/CheckBox",
   "sap/m/Text",
   "sap/m/Button",
   "sap/ui/core/HTML"
], function (SummaryController, EveManager, SplitterLayoutData, GedController, XMLView, JSONModel, CustomTreeItem,
   FlexBox, mCheckBox, mText, mButton, HTML) {
   "use strict";

   // Tree item that shows the table of a collection's items. It has an elementId
   // property because the base Summary controller calls getElementId() on every
   // tree item when it handles highlight and selection.
   let FWSumTableItem = CustomTreeItem.extend('fw.FWSumTableItem', {
      renderer: {},
      metadata: { properties: { elementId: 'string' } }
   });

   function escapeHtml(s) {
      return String(s).replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
   }

   let FWSummaryCustomItem = CustomTreeItem.extend('rootui5.eve7.lib.EveSummaryCustomItem', {
      renderer: {},

      metadata: {
         properties: {
            elementId: 'string',
            background: 'string',
            mainColor: 'string',
            showCheckbox: 'boolean',
            showRnrChildren: 'boolean'
         }
      },

      onAfterRendering: function () {
         let flex = this.getContent()[0].getItems()[1];
         let btn = flex.getItems()[1]; // set color on the second button
         btn.$().css('background-color', this.getMainColor());
      }

   });


   return SummaryController.extend("fw.FireworksSummary", {

      onInit: function () {

         let data = [{ fName: "Event" }];

         this.summaryElements = {}; // object with all elements, used for fast access to elements by id

         let oTree = this.getView().byId("tree");

         let oModel = new JSONModel();
         oModel.setData([]);
         oModel.setSizeLimit(10000);
         oModel.setDefaultBindingMode("OneWay");
         this.getView().setModel(oModel, "treeModel");

         let oItemTemplate = new FWSummaryCustomItem({
            content: [
               new FlexBox({
                  width: "100%",
                  alignItems: "Start",
                  justifyContent: "SpaceBetween",
                  items: [
                     new FlexBox({
                        alignItems: "Start",
                        items: [
                           new mCheckBox({ visible: "{treeModel>fShowCheckbox}", selected: "{treeModel>fSelected}", select: this.clickItemSelected.bind(this) }),
                           new mText({ text: " {treeModel>fName}", tooltip: "{treeModel>fTitle}", renderWhitespace: true, wrapping: false })
                        ]
                     }),
                     new FlexBox({
                        alignItems: "End",
                        items: [
                           new mButton({ id: "errBtn", visible: "{treeModel>has_error}", icon: "sap-icon://alert", type: "Transparent", press: this.showError.bind(this) }),
                           new mButton({ id: "detailBtn", visible: "{treeModel>fShowButton}", icon: "sap-icon://edit", type: "Transparent", tooltip: "Show editor", press: this.pressGedButton.bind(this), tooltip: "Show Collection Editor" }),
                           new mButton({ id: "childs", visible: "{treeModel>fShowButton}", icon: "sap-icon://arrow-down", type: "Transparent", press: this.pressItemsGedButton.bind(this), tooltip:"Show Collection Items Editor" })
                        ]
                     })
                  ]
               })
            ],

            elementId: "{treeModel>fElementId}",
            mainColor: "{treeModel>fMainColor}",
            showCheckbox: "{treeModel>fShowCheckbox}",
            showRnrChildren: "{treeModel>fShowRnrChildren}"
         });

         oItemTemplate.addStyleClass("eveSummaryItem");
         oItemTemplate.attachBrowserEvent("mouseenter", this.onMouseEnter, this);
         oItemTemplate.attachBrowserEvent("mouseleave", this.onMouseLeave, this);

         this.template = oItemTemplate;
         this.bindTreeItems();

         this.rebuild = false;
         this.expandLevel = 0;
      },

      /** Bind the tree with a factory: collection tables get their own item type. */
      bindTreeItems: function () {
         let oTree = this.getView().byId("tree");
         oTree.unbindItems();
         oTree.bindItems({ path: "treeModel>/", factory: this.treeItemFactory.bind(this) });
      },

      treeItemFactory: function (sId, oContext) {
         if (!oContext.getProperty("fSumTable"))
            return this.template.clone(sId);

         let item = new FWSumTableItem(sId, {
            elementId: "{treeModel>fElementId}",
            content: [new HTML({ content: "{treeModel>fSumTableHtml}", sanitizeContent: false })]
         });
         item.addStyleClass("fwSumTableItem");
         item.attachBrowserEvent("click", this.onSumTableClick, this);
         return item;
      },

      /** Item list of a collection: the child that streams the items. */
      getItemList: function (coll) {
         return coll && coll.childs ? coll.childs.find(c => c.items) : null;
      },

      /** HTML for the table of a collection: first three Table-view columns, from the
        * collection's sumTable, with a visibility checkbox, colour and name per item. */
      makeSumTableHtml: function (coll) {
         let st = coll.sumTable;
         let itemList = this.getItemList(coll);
         let items = itemList ? itemList.items : [];

         // item name as on the server: Tracks -> Track
         let name = coll.fName;
         if (name.length > 1 && name.endsWith("s"))
            name = name.slice(0, -1);

         let selected = this.selectedIndices(itemList);

         let html = '<div class="fwSumTable"><table><thead><tr><th></th>';
         for (let c of st.cols)
            html += "<th>" + escapeHtml(c) + "</th>";
         html += "</tr></thead><tbody>";

         st.rows.forEach((row, i) => {
            let it = items[i] || {};
            let color = EVE.JSR.getColor(it.fColor !== undefined ? it.fColor : coll.fMainColor);
            let cls = [it.fFiltered ? "fwFiltered" : "", selected.has(i) ? "fwSelected" : ""].join(" ").trim();
            html += '<tr data-idx="' + i + '"' + (cls ? ' class="' + cls + '"' : '') + '><td class="fwRowHead">' +
                    '<input type="checkbox" data-idx="' + i + '"' + (it.fRnrSelf !== false ? ' checked' : '') + '>' +
                    '<span class="fwSwatch" style="background:' + color + '"></span>' +
                    escapeHtml(name + " " + i) + "</td>";
            for (let v of row)
               html += "<td>" + escapeHtml(v) + "</td>";
            html += "</tr>";
         });

         if (!st.rows.length)
            html += '<tr><td class="fwRowHead" colspan="' + (st.cols.length + 1) + '">no items</td></tr>';

         return html + "</tbody></table></div>";
      },

      /** Indices of the items of a collection's item list in the global selection,
        * as recorded from SelectElement/UnselectElement. The selection's own sel_list
        * cannot be used later: EveManager empties it once the change is dispatched. */
      selectedIndices: function (itemList) {
         return (itemList && this.sumSelected && this.sumSelected[itemList.fElementId]) || new Set();
      },

      /** A row checkbox toggles the item's visibility, as in the collection editor;
        * a click anywhere else in a row selects the item (Ctrl adds to the selection),
        * as a row selection in the Table view does. */
      onSumTableClick: function (oEvent) {
         let target = oEvent.target;
         if (!target)
            return;
         let isCheckbox = target.tagName === "INPUT" && target.dataset.idx !== undefined;
         let row = isCheckbox ? null : target.closest("tbody tr[data-idx]");
         if (!isCheckbox && !row)
            return;

         let item = sap.ui.getCore().byId(oEvent.currentTarget.id);
         let collId = item && item.getBindingContext("treeModel").getProperty("collectionId");
         // SetItemVisible is a method of the collection's item list, not of the collection
         let itemList = this.getItemList(collId !== undefined ? this.mgr.GetElement(collId) : null);
         if (!itemList)
            return;

         if (isCheckbox) {
            this.mgr.SendMIR("SetItemVisible(" + target.dataset.idx + ", " + target.checked + ")", itemList.fElementId, itemList._typename);
            return;
         }

         let multi = oEvent.ctrlKey || oEvent.metaKey ? true : false;
         this.mgr.SendMIR("ProcessSelectionStr(" + this.mgr.global_selection_id + ", " + multi + ", true, \" " + row.dataset.idx + " \")",
                          itemList.fElementId, itemList._typename);
      },

      /** Refresh the table of the collection that element_id (the collection or its
        * item list) belongs to. Returns true if there is one. */
      refreshSumTable: function (element_id) {
         let collId = this.sumTableNodes && this.sumTableNodes[element_id] ? element_id
                                                                           : (this.itemListToCollection || {})[element_id];
         let tnode = collId !== undefined ? this.sumTableNodes[collId] : null;
         let coll = tnode ? this.mgr.GetElement(collId) : null;
         if (!coll || !coll.sumTable)
            return false;
         tnode.fSumTableHtml = this.makeSumTableHtml(coll);
         return true;
      },

      /** Refresh a collection's table in place when the collection or its item list
        * changes, so expanded collections stay expanded. */
      sceneElementChange: function (msg) {
         SummaryController.prototype.sceneElementChange.apply(this, arguments);
         if (this.refreshSumTable(msg.fElementId))
            this.any_changed = true;
      },

      /** Selection changed: record the selected items of a collection's item list and
        * refresh its table. */
      SelectElement: function (selection_obj, element_id, sec_idcs) {
         SummaryController.prototype.SelectElement.apply(this, arguments);
         if (selection_obj && selection_obj.fElementId == this.mgr.global_selection_id) {
            this.sumSelected = this.sumSelected || {};
            this.sumSelected[element_id] = new Set((sec_idcs || []).map(Number));
            if (this.refreshSumTable(element_id))
               this.getView().getModel("treeModel").refresh();
         }
      },

      UnselectElement: function (selection_obj, element_id) {
         SummaryController.prototype.UnselectElement.apply(this, arguments);
         if (selection_obj && selection_obj.fElementId == this.mgr.global_selection_id && this.sumSelected) {
            delete this.sumSelected[element_id];
            if (this.refreshSumTable(element_id))
               this.getView().getModel("treeModel").refresh();
         }
      },

      /** The base class rebuilds the tree with a fixed template; rebuild with the
        * factory instead, and keep the expanded collections expanded. */
      endChanges: function () {
         if (!this.rebuild) {
            SummaryController.prototype.endChanges.apply(this, arguments);
            return;
         }

         let oTree = this.getView().byId("tree");
         let expandedIds = new Set();
         for (let item of oTree.getItems())
            if (item.getExpanded() && item.getLevel() === 0)
               expandedIds.add(item.getBindingContext("treeModel").getProperty("id"));

         let model = this.getView().getModel("treeModel");
         model.setData(this.createModel());
         model.refresh();
         this.bindTreeItems();
         oTree.expandToLevel(this.expandLevel);

         // one call with all indices: expanding one at a time lets the tree re-render in between
         let indices = [];
         oTree.getItems().forEach((item, k) => {
            if (item.getLevel() === 0 && expandedIds.has(item.getBindingContext("treeModel").getProperty("id")))
               indices.push(k);
         });
         if (indices.length)
            oTree.expand(indices);

         if (this.ged_visible)
            this.ged.getController().buildEditor();

         this.rebuild = false;
         this.any_changed = false;
      },

      createSummaryModel: function (tgt, src, path) {
         for (let n = 0; n < src.length; ++n) {
            let elem = src[n];

            let newelem = { fName: elem.fName, fTitle: elem.fTitle || elem.fName, id: elem.fElementId, fHighlight: "None", fBackground: "", fMainColor: "", fSelected: false };

            newelem.has_error = false;
            if (typeof elem.err != 'undefined' && elem.err !== "")
               newelem.has_error = true;

            this.setElementsAttributes(newelem, elem);

            newelem.path = path + n;
            newelem.masterid = elem.fMasterId || elem.fElem

            // console.log("newelem.fName = ", newelem.fName);
            tgt.push(newelem);

            this.summaryElements[newelem.id] = newelem;

            // do not show items as children; a collection gets one child that shows
            // its items as a table
            if (elem.sumTable) {
               let tnode = { fSumTable: true, fName: "", collectionId: elem.fElementId,
                             path: newelem.path + "/childs/0", fSumTableHtml: this.makeSumTableHtml(elem) };
               newelem.childs = [tnode];
               this.sumTableNodes[elem.fElementId] = tnode;
               for (let c of (elem.childs || []))
                  this.itemListToCollection[c.fElementId] = elem.fElementId;
            }
         }

         return tgt;
      },

      showError: function (oEvent) {
         let item = oEvent.getSource().getParent().getParent().getParent();
         let ee = this.mgr.GetElement(item.getElementId());
         sap.m.MessageBox.error(ee.err);
      },

      pressGedButton: function (oEvent) {
         let item = oEvent.getSource().getParent().getParent().getParent();
         this.showGedEditor(item.getElementId(), true);
      },

      pressItemsGedButton: function (oEvent) {
         let item = oEvent.getSource().getParent().getParent().getParent();
         let elem = this.mgr.GetElement(item.getElementId());
         this.showGedEditor(elem.childs[0].fElementId, false);
      },

      createModel: function () {
         this.sumTableNodes = {};          // collection id -> its table node
         this.itemListToCollection = {};   // item list id -> collection id

         let debug = 0;

         if (debug) {
            this.summaryElements = {};
            let src = this.mgr.childs;
            let result = this.createSummaryModel([], src, "/");
            return result;
         }
         else {
            this.summaryElements = {};

            let tgt = [];

            var src = this.mgr.childs[0].childs[2].childs;
            for (var i = 0; i < src.length; i++) {
               if (src[i].fName == "Collections") {
                  let x = src[i].childs;
                  this.createSummaryModel(tgt, x, "/");

                  this.mgr.RegisterSceneReceiver(src[i].fElementId, this);
               }
               if (src[i].fName == "Associations") {
                  if (src[i].childs)
                     this.createSummaryModel(tgt, src[i].childs, "/");
                  this.mgr.RegisterSceneReceiver(src[i].fElementId, this);
               }
            }

            return tgt;
         }
      },
      addCollection: function (evt) {
         var world = this.mgr.childs[0].childs;
         var last = world.length - 1;
         var fw2gui = (world[last]);

         if (!this.acGUI) {
            this.mgr.SendMIR("RequestAddCollectionTable()", fw2gui.fElementId, "FW2GUI");
            let btn = this.byId("addCollection");
            btn.setEnabled(false);
            btn.setText("Add Collections Processing ...");
         }
         else {
            this.acGUI.open();
         }
      },

      initAddCollectionEditor: function (msg, fw2gui) {
         let pthis = this;
         let btn = this.byId("addCollection");
         XMLView.create({
            viewName: "fw.view.AddCollection",
            viewData: { d: msg.arr, sumCtrl: pthis }
         }).then(function (oView) {
            pthis.acGUI = oView.getController().dialog;
            pthis.acGUI.open();
         });
         btn.setText("Add Collections");
         btn.setEnabled(true);
      },

      sendAddCollectionMIR(isEDM, obj) {
         //console.log("Send add collection MIR");
         var fcall = "AddCollection(" + isEDM + ",\"" + obj.purpose + "\", \"" + obj.moduleLabel + "\", \"" + obj.productInstanceLabel + "\", \"" +
                     obj.processName + "\", \"" + obj.type + "\", \"" + obj.customDisplayName + "\", \"" + obj.collectionFilter + "\")";

         let elObj = this.summaryElements;
         let isDuplicate = false;

         Object.entries(elObj).forEach(([key, value]) => {
         let elName = value.fName;
         
         if ( elName == obj.customDisplayName && isDuplicate === false) {
            isDuplicate = true;
            sap.m.MessageBox.error("Collection with this name has already been added!");
         }
         });

         if (isDuplicate === false) {
            console.log("sendibnfg add collection MIR");
            var world = this.mgr.childs[0].childs;
            var last = world.length - 1;
            var fw2gui = (world[last]);
            this.mgr.SendMIR(fcall, fw2gui.fElementId, "FW2GUI");

            this.rebuild = true;
         }
      },

      showGedEditor: function (elementId, showEDMInfo) {

         var sumSplitter = this.byId("sumSplitter");

         if (!this.ged) {
            var pthis = this;

            XMLView.create({
               viewName: "fw.view.FireworksGed",
               layoutData: new SplitterLayoutData("sld", { size: "30%" }),
               height: "100%"
            }).then(function (oView) {
               pthis.ged = oView;
               pthis.ged.getController().setManager(pthis.mgr);
               pthis.ged.getController().showFWGedEditor(sumSplitter, elementId, showEDMInfo);
            });
         } else {
            this.ged.getController().showFWGedEditor(sumSplitter, elementId, showEDMInfo);
         }
      }
   });
});
