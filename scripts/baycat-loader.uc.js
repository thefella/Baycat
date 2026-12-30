// ==UserScript==
// @name           Baycat Suite Loader
// @description    Loads the Baycat suite scripts in dependency order
//                 from an explicit list, with per-file error isolation.
// @author         Conor
// @license        MPL-2.0
// @include        main
// @version        0.2.21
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

    // ---------------- first-run welcome pages ----------------
    // One-shot: baycat.firstRun.done is claimed synchronously before any
    // tab opens, so only the first window's notification does the work.
    const FIRST_RUN_DONE_PREF = "baycat.firstRun.done";
    const FIRST_RUN_PAGES_PREF = "baycat.firstRun.pages";

    const firstRunDone = () => {
        try {
            return Services.prefs.getBoolPref(FIRST_RUN_DONE_PREF, false);
        } catch (e) {
            return false; // wrong-typed reads as not-done: welcome shows once
        }
    };

    const claimFirstRunAndOpen = () => {
        if (firstRunDone()) return; // another window already claimed it
        let urls = [];
        try {
            const parsed = JSON.parse(
                Services.prefs.getStringPref(FIRST_RUN_PAGES_PREF, "[]"));
            if (Array.isArray(parsed)) {
                urls = parsed.filter(u =>
                    typeof u === "string" && /^https?:\/\//.test(u));
            }
        } catch (e) {
            console.error(TAG, "first-run pages: bad JSON in",
                FIRST_RUN_PAGES_PREF, e);
        }
        // Empty list: leave the claim unspent so a later boot can run it.
        if (!urls.length) return;
        try {
            Services.prefs.setBoolPref(FIRST_RUN_DONE_PREF, true);
        } catch (e) {
            if (window.BaycatDebug()) {
                console.warn(TAG, "first-run claim failed:", e);
            }
            return; // unclaimable (locked pref): don't reopen pages every boot
        }
        // Delayed startup can fire before session restore finishes, and
        // restore replaces the tab list — tabs added before it are wiped.
        const open = () => {
            urls.forEach((url, i) => {
                try {
                    window.gBrowser.addTrustedTab(url, { inBackground: i > 0 });
                } catch (e) {
                    console.error(TAG, "first-run page failed:", url, e);
                }
            });
            console.log(TAG, "Opened first-run page(s):", urls.length);
        };
        const restore = window.SessionStore?.promiseAllWindowsRestored;
        if (restore && typeof restore.then === "function") restore.then(open);
        else open();
    };

    const scheduleFirstRun = () => {
        if (firstRunDone()) return;
        if (window.gBrowserInit?.delayedStartupFinished) {
            claimFirstRunAndOpen();
            return;
        }
        const onDelayed = subject => {
            if (subject !== window) return;
            Services.obs.removeObserver(onDelayed, "browser-delayed-startup-finished");
            claimFirstRunAndOpen();
        };
        Services.obs.addObserver(onDelayed, "browser-delayed-startup-finished");
        window.addEventListener("unload", () => {
            try {
                Services.obs.removeObserver(onDelayed,
                    "browser-delayed-startup-finished");
            } catch (e) {}
        }, { once: true });
    };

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
        scheduleFirstRun();
    } catch (e) {
        console.error(TAG, "Loader failed:", e);
    }
})();
