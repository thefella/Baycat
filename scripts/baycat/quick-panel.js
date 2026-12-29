// ==UserScript==
// @name           Baycat Quick Panel (Dynamic Web Panel)
// @description    Urlbar page action plus tab and page context-menu items
//                 that send the current page to the reserved "dynamic"
//                 side panel slot, replacing whatever it shows. Requires
//                 side-panel-manager v0.9.3+. Gated by
//                 baycat.sidePanel.quickPanel and the side panel itself
//                 being enabled. See CHANGELOG.md.
// @author         Conor
// @license        MPL-2.0
// @include        main
// @version        0.1.10
// ==/UserScript==

(() => {
    "use strict";
    if (window.__baycatQuickPanel) return;
    window.__baycatQuickPanel = true;

    const TAG = "[Baycat][QuickPanel]";
    const log = (...a) => { if (window.BaycatDebug?.()) console.log(TAG, ...a); };

    const msg = key => {
        const I = window.BaycatI18n;
        if (!I) return key;
        const out = I.format(key);
        if (out === key) {
            if (window.BaycatDebug?.()) {
                console.warn(TAG, "Unresolved i18n key:", key);
            }
        }
        return out;
    };

    const PREF = "baycat.sidePanel.quickPanel";
    const SP_PREF = "baycat.sidePanel.enabled";
    const ACTION_ID = "baycat-send-to-panel";
    const ICON_URL = "chrome://userChrome/content/baycat/icons/layout-columns.svg";
    const ICON_URLBAR = "chrome://userChrome/content/baycat/icons/layout-columns-urlbar.svg";

    const boolPref = (name, def) => {
        try {
            return Services.prefs.getBoolPref(name, def);
        } catch (e) {
            // Wrong-typed pref: treat as off (entry points hidden, not thrown).
            return false;
        }
    };

    // Composite gate (v0.1.6): the Quick Panel lives INSIDE the side
    // panel - every entry point vanishes when EITHER pref is off.
    const enabled = () => boolPref(PREF, true) && boolPref(SP_PREF, true);

    const isWebURL = spec => /^https?:/.test(spec || "");

    // Shortcut suffix for the urlbar tooltip, manager keySuffix shape.
    // Key code mirrors keyboard-shortcuts.js KEYS.quickPanelSend.
    const shortcutSuffix = code => {
        const K = window.BaycatShortcutKeys;
        if (!K || !code) return "";
        try {
            const label = K.shortcutLabel(code);
            return label ? ` (${label})` : "";
        } catch (e) {
            return "";
        }
    };

    const currentSpec = tab => {
        try { return tab?.linkedBrowser?.currentURI?.spec || ""; } catch (e) { return ""; }
    };

    const send = spec => {
        const api = window.BaycatSidePanels;
        if (!api?.sendToDynamicPanel) {
            log("sendToDynamicPanel unavailable - side-panel-manager too old?");
            return;
        }
        api.sendToDynamicPanel(spec);
    };

    // v0.1.1: guard registration on placed-DOM evidence, not the module
    // registry, so realms/script contexts that don't share PageActions
    // state cannot double-register.
    const oursPlaced = () => {
        for (const win of Services.wm.getEnumerator("navigator:browser")) {
            if (win.document.getElementById(
                    "pageAction-urlbar-" + ACTION_ID)) return true;
        }
        return false;
    };

    let action = null;

    // v0.1.2: re-entrancy guard. setDisabled() can trigger placement
    // machinery; never allow syncWindow to reenter itself through any
    // placement callback (that loop multiplied urlbar buttons in
    // v0.1.0/v0.1.1 - "too much recursion").
    let syncing = false;

    const syncWindow = win => {
        if (!action || syncing) return;
        syncing = true;
        try {
            const spec = currentSpec(win.gBrowser?.selectedTab);
            action.setDisabled(!enabled() || !isWebURL(spec), win);
        } catch (e) {
            log("setDisabled failed:", e.message || e);
        } finally {
            syncing = false;
        }
    };

    const boot = () => {
        // --- urlbar page action -----------------------------------------
        try {
            if (oursPlaced()) {
                log("Action already placed by another context - skipping.");
            } else {
                const { PageActions } = ChromeUtils.importESModule("resource:///modules/PageActions.sys.mjs");
                action = new PageActions.Action({
                    id: ACTION_ID,
                    title: msg("sendToPanelLabel"),
                    tooltip: msg("sendToPanelLabel") + shortcutSuffix("KeyQ"),
                    iconURL: ICON_URLBAR,
                    pinnedToUrlbar: true,
                    // v0.1.2: NO onBeforePlacedInWindow. Placement fires it, and a
                    // setDisabled inside placement loops: place -> hook ->
                    // setDisabled -> place... Later-opened windows are synced by
                    // onLocationChange (fires on their first navigation).
                    onLocationChange(win) { syncWindow(win); },
                    onCommand(event, buttonNode) {
                        const win = buttonNode?.ownerGlobal || window;
                        const spec = currentSpec(win.gBrowser?.selectedTab);
                        if (!isWebURL(spec)) {
                            log("command ignored - not a web page.");
                            return;
                        }
                        send(spec);
                    },
                });
                PageActions.addAction(action);
                log("Page action registered.");
            }
        } catch (e) {
            log("PageActions unavailable:", e.message || e);
            action = null;
        }

        for (const win of Services.wm.getEnumerator("navigator:browser")) {
            syncWindow(win);
        }

        // --- pref observer ----------------------------------------------
        const onPrefChange = () => {
            log("pref change ->", enabled() ? "on" : "off");
            for (const win of Services.wm.getEnumerator("navigator:browser")) {
                syncWindow(win);
            }
        };
        const watchedPrefs = [PREF, SP_PREF];
        for (const p of watchedPrefs) Services.prefs.addObserver(p, onPrefChange);
        // The prefs service holds STRONG references: unremoved observers
        // pin this window's closure (and its PageActions handle) past close.
        window.addEventListener("unload", () => {
            for (const p of watchedPrefs) {
                try { Services.prefs.removeObserver(p, onPrefChange); } catch (e) {}
            }
        }, { once: true });

        // --- tab context-menu item --------------------------------------
        const tabMenu = window.document.getElementById("tabContextMenu");
        if (tabMenu &&
            !window.document.getElementById("baycat-send-to-panel-item")) {
            const item = window.document.createXULElement("menuitem");
            item.id = "baycat-send-to-panel-item";
            item.setAttribute("label", msg("sendToPanelLabel"));
            tabMenu.appendChild(item);
            tabMenu.addEventListener("popupshowing", () => {
                const tab = window.TabContextMenu?.contextTab ||
                    window.gBrowser?.selectedTab || null;
                item.hidden = !(enabled() && isWebURL(currentSpec(tab)));
            });
            item.addEventListener("command", () => {
                const tab = window.TabContextMenu?.contextTab ||
                    window.gBrowser?.selectedTab || null;
                const spec = currentSpec(tab);
                if (!isWebURL(spec)) return;
                send(spec);
            });
            log("Tab context-menu item added.");
        }

        // --- page context-menu item -------------------------------------
        // Anchored next to Send Page to Device; gContextMenu.browser is
        // the embedder the click happened in, and inTabBrowser gates to
        // real tab content (side-panel browsers aren't gBrowser tabs).
        const pageMenu = window.document.getElementById("contentAreaContextMenu");
        if (pageMenu &&
            !window.document.getElementById("baycat-send-to-panel-page-item")) {
            const pageSpec = () => {
                try {
                    return window.gContextMenu?.browser?.currentURI?.spec || "";
                } catch (e) {
                    return "";
                }
            };
            const pageItem = window.document.createXULElement("menuitem");
            pageItem.id = "baycat-send-to-panel-page-item";
            pageItem.setAttribute("label", msg("sendToPanelLabel"));
            const sendDevice =
                window.document.getElementById("context-sendpagetodevice");
            if (sendDevice && sendDevice.parentNode === pageMenu) {
                sendDevice.after(pageItem);
            } else {
                pageMenu.appendChild(pageItem);
            }
            pageMenu.addEventListener("popupshowing", () => {
                pageItem.hidden = !(enabled() &&
                    window.gContextMenu?.inTabBrowser && isWebURL(pageSpec()));
            });
            pageItem.addEventListener("command", () => {
                const spec = pageSpec();
                if (!isWebURL(spec)) return;
                send(spec);
            });
            log("Page context-menu item added.");
        }

        log("Ready.", "pref:", enabled() ? "on" : "off", "; side panel API:", window.BaycatSidePanels ? "yes" : "MISSING");
    };

    if (window.BaycatI18n?.ready &&
        typeof window.BaycatI18n.ready.then === "function") {
        window.BaycatI18n.ready.then(boot, boot);
    } else {
        boot();
    }
})();
