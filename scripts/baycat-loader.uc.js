// ==UserScript==
// @name           Baycat Suite Loader
// @description    Loads the Baycat suite scripts in dependency order
//                 from an explicit list, with per-file error isolation.
// @author         Conor
// @license        MPL-2.0
// @include        main
// @version        0.2.20
// ==/UserScript==

(() => {
    "use strict";
    if (window.__baycatSuiteLoader) return;
    window.__baycatSuiteLoader = true;

    const TAG = "[Baycat][Loader]";
    const WELCOME_TAG = "[Baycat]";

    const DEBUG_PREF = "baycat.debug";
    window.BaycatDebug = () => {
        try { return Services.prefs.getBoolPref(DEBUG_PREF, false); } catch { return false; }
    };
    if (window.BaycatDebug()) console.log(TAG, "Debug - baycat.debug: on");

    const DIR_NAME = "baycat";
    const BASE_URL = "chrome://userscripts/content/" + DIR_NAME + "/";

    // The suite, in dependency order.
    const LOAD_ORDER = [
        "workspace-manager.js",     // defines window.BaycatWorkspaces
        "workspace-pins.js",        // depends on workspace-manager
        "i18n.js",                  // defines window.BaycatI18n (async fetch)
        "icon-pack.js",             // defines icons
        "workspace-ui.js",          // depends on workspace-manager + i18n
        "side-panel-manager.js",    // side panel subsystem manager (web panels)
        "tab-resources.js",         // tab hover preview resources (standalone)
        "history-expiry.js",        // Places history retention (standalone)
        "settings.js",              // about:preferences pane
        "backup.js",                // workspace registry + pins backup (depends on workspace-manager)
        "containers.js",            // defines window.BaycatContainers (container catalogue + fill)
        "third-party-signin.js",    // cancels third-party sign-in prompt requests (standalone)
        "search-engines.js",        // native OpenSearch engine installs (standalone)
        "quick-panel.js",           // depends on side-panel-manager
        "quick-notes.js",           // depends on side-panel-manager (registers rail entry + header actions)
        "keyboard-shortcuts.js",    // depends on side-panel-manager (reads public API only)
        "link-no-container.js",     // add new tab link to container tabs context menu
        "font-whitelist.js",        // prevent font fingerprinting
    ];

    // Only these hard-depend on the manager: a manager failure skips them and
    // nothing else. Index comparison would have skipped every standalone file.
    const MANAGER_DEPENDENTS = new Set([
        "workspace-pins.js",
        "workspace-ui.js",
        "backup.js",
    ]);

    try {
        let loaded = 0,
            failed = 0,
            skipped = 0;
        let managerFailed = false;

        for (let i = 0; i < LOAD_ORDER.length; i++) {
            const name = LOAD_ORDER[i];

            if (managerFailed && MANAGER_DEPENDENTS.has(name)) {
                skipped++;
                console.error(TAG, `SKIPPED ${name} - workspace-manager failed to load.`);
                continue;
            }

            try {
                Services.scriptloader.loadSubScript(BASE_URL + name, window);
                loaded++;
                if (window.BaycatDebug()) console.log(TAG, "Loaded", name);
            } catch (e) {
                failed++;
                if (name === "workspace-manager.js" && !window.BaycatWorkspaces) {
                    managerFailed = true;
                }
                console.error(TAG, "FAILED to load", name, e);
            }
        }

        console.log(WELCOME_TAG, "Welcome to Baycat!");
        console.log(
            TAG,
            `Suite loaded: ${loaded} script(s).` +
            (failed ? `, ${failed} FAILED` : "") +
            (skipped ? `, ${skipped} SKIPPED (workspace-manager failed)` : "")
        );
    } catch (e) {
        console.error(TAG, "Loader failed:", e);
    }
})();
