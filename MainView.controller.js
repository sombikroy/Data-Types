sap.ui.define([
    "jquery.sap.global",
    "sap/dm/dme/podfoundation/controller/PluginViewController",
    "sap/ui/model/json/JSONModel",
    "sap/m/MessageToast",
    "sap/m/MessageBox"
], function (jQuery, PluginViewController, JSONModel, MessageToast, MessageBox) {
    "use strict";

    var DATA_TYPE_LIST_PATH = "dataType/v1/dataTypes";
    var DATA_TYPE_POST_PATH = "dataType/v1/dataTypes";

    var CATEGORY_STATE_MAP = {
        "ASSEMBLY":          "Success",
        "NC":                "Error",
        "PACKING_CONTAINER": "Warning",
        "PACKING_SFC":       "Warning"
    };

    return PluginViewController.extend("sb.custom.plugins.datatypetransport.controller.MainView", {

        onInit: function () {
            PluginViewController.prototype.onInit.apply(this, arguments);

            this._oModel = new JSONModel({
                types:          [],
                typesFull:      [],
                selectedType:   {},
                importFile:     null,
                importFileName: "",
                importPlant:    ""
            });
            this.getView().setModel(this._oModel, "dtModel");

            this._sPlant        = "";
            this._sPublicApiUri = "";
            this._sSearchQuery  = "";
            this._sCategoryFilter = "";
            this._oFileInput    = null;
        },

        onAfterRendering: function () {
            var oConfig = this.getConfiguration();
            this.getView().byId("backButton").setVisible(oConfig.backButtonVisible);
            this.getView().byId("closeButton").setVisible(oConfig.closeButtonVisible);
            this.getView().byId("headerTitle").setText(oConfig.title || this._getText("appTitle"));

            try {
                this._sPlant = this.getPodController().getUserPlant() || "";
            } catch (e) {
                jQuery.sap.log.warning("DataType Transport: getUserPlant failed - " + e.message);
            }

            try {
                this._sPublicApiUri = this.getPublicApiRestDataSourceUri() || "";
                if (this._sPublicApiUri && this._sPublicApiUri.slice(-1) !== "/") {
                    this._sPublicApiUri += "/";
                }
                jQuery.sap.log.info("DataType Transport: public API URI = " + this._sPublicApiUri);
            } catch (e) {
                jQuery.sap.log.warning("DataType Transport: getPublicApiRestDataSourceUri failed - " + e.message);
            }

            this._loadTypes();
        },

        onBeforeRenderingPlugin: function () {},

        // --- Load Data Types ---

        _loadTypes: function () {
            if (!this._sPublicApiUri) {
                jQuery.sap.log.warning("DataType Transport: no Public API URI");
                return;
            }

            var oPanel = this.getView().byId("typeListPanel");
            oPanel.setBusy(true);

            var sUrl = this._sPublicApiUri + DATA_TYPE_LIST_PATH
                + "?plant=" + encodeURIComponent(this._sPlant)
                + "&size=200"
                + "&sort=dataType,asc";

            this.ajaxGetRequest(
                sUrl,
                null,
                function (oData) {
                    oPanel.setBusy(false);
                    var aTypes = (oData && oData.content) || [];
                    this._oModel.setProperty("/typesFull", aTypes);
                    this._clearSelection();
                    this._oModel.setProperty("/types",     aTypes);
                    jQuery.sap.log.info("DataType Transport: loaded " + aTypes.length + " types");
                }.bind(this),
                function (oError, sMsg) {
                    oPanel.setBusy(false);
                    jQuery.sap.log.error("DataType Transport: load failed - " + sMsg);
                    MessageToast.show(this._getText("msg.loadError"));
                }.bind(this)
            );
        },

        // --- Export ---

        onExportPress: function () {
            var aSelected = this._oModel.getProperty("/selectedTypes") || [];
            if (!aSelected.length) {
                MessageToast.show(this._getText("validation.noSelection"));
                return;
            }

            var aPayload = aSelected.map(function (oType) {
                return {
                    plant:         oType.plant,
                    dataType:      oType.dataType,
                    category:      oType.category,
                    description:   oType.description,
                    dataFieldList: (oType.dataFieldList || []).map(function (oEntry) {
                        return {
                            dataField: { fieldName: oEntry.dataField.fieldName },
                            sequence: oEntry.sequence,
                            required: oEntry.required
                        };
                    })
                };
            });

            var sJson     = JSON.stringify(aPayload, null, 2);
            var sFilename = aSelected.length === 1
                ? aSelected[0].dataType.replace(/[^a-zA-Z0-9_\-\.]/g, "_") + ".json"
                : "DataTypes_" + aSelected.length + ".json";
            var oBlob     = new Blob([sJson], { type: "application/json" });
            var sUrl      = URL.createObjectURL(oBlob);

            var oAnchor = document.createElement("a");
            oAnchor.href          = sUrl;
            oAnchor.download      = sFilename;
            oAnchor.style.display = "none";
            document.body.appendChild(oAnchor);
            oAnchor.click();
            document.body.removeChild(oAnchor);
            URL.revokeObjectURL(sUrl);

            MessageToast.show("Exported " + aPayload.length + " data type(s)");
        },

        // --- Import ---

        onImportPress: function () {
            var oFile  = this._oModel.getProperty("/importFile");
            var sPlant = (this._oModel.getProperty("/importPlant") || "").trim();

            if (!sPlant) {
                MessageToast.show(this._getText("validation.noImportPlant"));
                return;
            }
            if (!oFile) {
                MessageToast.show(this._getText("validation.noFile"));
                return;
            }

            var that   = this;
            var oPanel = this.getView().byId("importPanel");
            oPanel.setBusy(true);

            var oReader = new FileReader();
            oReader.onload = function (oEvent) {
                var aPayload;
                try {
                    aPayload = JSON.parse(oEvent.target.result);
                } catch (e) {
                    oPanel.setBusy(false);
                    MessageBox.error("Invalid JSON file: " + e.message);
                    return;
                }

                if (!Array.isArray(aPayload)) {
                    aPayload = [aPayload];
                }

                // Override plant with the target plant
                aPayload = aPayload.map(function (oItem) {
                    return jQuery.extend({}, oItem, { plant: sPlant });
                });

                var sUrl = that._sPublicApiUri + DATA_TYPE_POST_PATH;

                that.ajaxPostRequest(
                    sUrl,
                    aPayload,
                    function () {
                        oPanel.setBusy(false);
                        MessageToast.show(that._getText("msg.importSuccess", [sPlant]));
                        that._oModel.setProperty("/importFile",     null);
                        that._oModel.setProperty("/importFileName", "");
                        if (sPlant === that._sPlant) {
                            that._loadTypes();
                        }
                    },
                    function (oError, sHttpMsg) {
                        oPanel.setBusy(false);

                        // Parse SAP DME structured error response:
                        // { "error": { "code": "404", "message": "Plant X not found.", "details": [...] } }
                        var sCode    = "";
                        var sMessage = sHttpMsg || "";
                        var aDetails = [];

                        try {
                            var oResp = typeof oError === "string" ? JSON.parse(oError) : oError;
                            if (oResp && oResp.error) {
                                sCode    = oResp.error.code    || "";
                                sMessage = oResp.error.message || sMessage;
                                aDetails = oResp.error.details || [];
                            }
                        } catch (e) { /* use raw message */ }

                        jQuery.sap.log.error("DataType Transport: import failed " + sCode + " - " + sMessage);

                        // Build user-friendly message based on error code
                        var sDisplay = sMessage;
                        if (sCode === "404" && sMessage.toLowerCase().indexOf("plant") !== -1 &&
                            sMessage.toLowerCase().indexOf("not found") !== -1) {
                            sDisplay = "Plant '" + sPlant + "' was not found in the target system.\n" +
                                       "Please check the plant code and try again.";
                        } else if (sCode === "409" || sMessage.toLowerCase().indexOf("already exists") !== -1) {
                            sDisplay = "One or more data types already exist in plant " + sPlant + ".\n" +
                                       "To update, delete the existing data type first then re-import.";
                        } else if (aDetails.length > 0 && aDetails[0].message) {
                            sDisplay = sMessage + "\n\nDetail: " + aDetails[0].message;
                        }

                        MessageBox.error(sDisplay, { title: "Import Failed (HTTP " + sCode + ")" });
                    }
                );
            };
            oReader.readAsText(oFile);
        },

        // --- File picker ---

        onBrowsePress: function () {
            this._getFileInput().click();
        },

        _getFileInput: function () {
            if (!this._oFileInput) {
                this._oFileInput = document.createElement("input");
                this._oFileInput.type          = "file";
                this._oFileInput.accept        = ".json,application/json";
                this._oFileInput.style.display = "none";
                document.body.appendChild(this._oFileInput);

                this._oFileInput.addEventListener("change", function (oEvent) {
                    var oFile = oEvent.target.files && oEvent.target.files[0];
                    if (oFile) {
                        this._oModel.setProperty("/importFile",     oFile);
                        this._oModel.setProperty("/importFileName", oFile.name);
                    }
                    this._oFileInput.value = "";
                }.bind(this));
            }
            return this._oFileInput;
        },

        // --- Event handlers ---

        onRefreshPress: function () {
            this._oModel.setProperty("/selectedType", {});
            this._sSearchQuery     = "";
            this._sCategoryFilter  = "";
            this.getView().byId("typeSearchField").setValue("");
            this.getView().byId("categoryFilter").setSelectedKey("");
            this._loadTypes();
            MessageToast.show(this._getText("msg.refreshed"));
        },

        onSelectAll: function (oEvent) {
            var bSelected = oEvent.getParameter("selected");
            this.getView().byId("typeList").getItems().forEach(function (oItem) { oItem.setSelected(bSelected); });
            this._updateSelection();
        },

        _updateSelection: function () {
            var oList     = this.getView().byId("typeList");
            var aAll      = this._oModel.getProperty("/types") || [];
            var aSelected = oList.getSelectedItems().map(function (oItem) {
                return aAll[oList.indexOfItem(oItem)];
            }).filter(Boolean);
            this._oModel.setProperty("/selectedTypes", aSelected);
            this._oModel.setProperty("/selectedCount", aSelected.length);
            var oBox = this.getView().byId("selectAllBox");
            if (oBox) { oBox.setSelected(aSelected.length > 0 && aSelected.length === oList.getItems().length); }
        },

        _clearSelection: function () {
            var oList = this.getView().byId("typeList");
            if (oList) { oList.removeSelections(true); }
            var oBox = this.getView().byId("selectAllBox");
            if (oBox) { oBox.setSelected(false); }
            this._oModel.setProperty("/selectedTypes", []);
            this._oModel.setProperty("/selectedCount", 0);
        },

        onTypeSelectionChange: function (oEvent) {
            var oItem = oEvent.getParameter("listItem");
            if (!oItem) { return; }
            var oType = oItem.getBindingContext("dtModel").getObject();
            this._oModel.setProperty("/selectedType", jQuery.extend(true, {}, oType));
        },

        onTypeSearchLive: function (oEvent) {
            this._sSearchQuery = (oEvent.getParameter("newValue") || "").toLowerCase().trim();
            this._applyFilters();
        },

        onTypeSearch: function (oEvent) {
            this._sSearchQuery = (oEvent.getParameter("query") || "").toLowerCase().trim();
            this._applyFilters();
        },

        onCategoryFilterChange: function (oEvent) {
            this._sCategoryFilter = oEvent.getParameter("selectedItem").getKey();
            this._applyFilters();
        },

        _applyFilters: function () {
            var aFull = this._oModel.getProperty("/typesFull") || [];
            var aFiltered = aFull.filter(function (oType) {
                var bText = !this._sSearchQuery || (
                    oType.dataType.toLowerCase().indexOf(this._sSearchQuery) !== -1 ||
                    (oType.description || "").toLowerCase().indexOf(this._sSearchQuery) !== -1
                );
                var bCat = !this._sCategoryFilter || oType.category === this._sCategoryFilter;
                return bText && bCat;
            }.bind(this));
            this._oModel.setProperty("/types", aFiltered);

            var oCurrent = this._oModel.getProperty("/selectedType");
            if (oCurrent && oCurrent.dataType) {
                var bVisible = aFiltered.some(function (t) { return t.dataType === oCurrent.dataType && t.category === oCurrent.category; });
                if (!bVisible) { this._oModel.setProperty("/selectedType", {}); }
            }
        },

        onBackPress:  function () { PluginViewController.prototype.onBackPress.apply(this, arguments); },
        onClosePress: function () { PluginViewController.prototype.onClosePress.apply(this, arguments); },

        // --- Formatters ---

        formatCategoryState: function (sCategory) {
            return CATEGORY_STATE_MAP[sCategory] || "None";
        },

        // --- Utilities ---

        _getText: function (sKey, aArgs) {
            try {
                return this.getView().getModel("i18n").getResourceBundle().getText(sKey, aArgs);
            } catch (e) {
                return sKey;
            }
        },

        onExit: function () {
            if (this._oFileInput) {
                document.body.removeChild(this._oFileInput);
                this._oFileInput = null;
            }
            PluginViewController.prototype.onExit.apply(this, arguments);
        }
    });
});
