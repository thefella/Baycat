// ==UserScript==
// @name           Baycat Suite Loader
// @description    Loads the Baycat suite scripts in dependency order
//                 from an explicit list, with per-file error isolation.
// @author         Conor
// @license        MPL-2.0
// @include        main
// @version        0.2.18
// ==/UserScript==

(() => {
    if (window.__baycatSuiteLoader) return;
    window.__baycatSuiteLoader = true;

    const TAG = "[Baycat][Loader]";

    const DEBUG_PREF = "baycat.debug";
    window.BaycatDebug = () => Services.prefs.getBoolPref(DEBUG_PREF, false);
    console.log(TAG, "Debug - baycat.debug:", window.BaycatDebug() ? "on" : "off");

    const DIR_NAME = "baycat";
    const BASE_URL = "chrome://userscripts/content/" + DIR_NAME + "/";

    // The suite, in dependency order. Consumers depend on the manager.
    const LOAD_ORDER = [
        "workspace-manager.js",     // 1. defines window.BaycatWorkspaces
        "workspace-pins.js",        // 2. depends on workspace-manager
                                    // 3. retired into keyboard-shortcuts.js
        "i18n.js",                  // 4. defines window.BaycatI18n (async fetch)
        "icon-pack.js",             // 5. defines icons
        "workspace-ui.js",          // 6. depends on the workspace-manager + i18n
        "side-panel-manager.js",    // 7. side panel subsystem manager (web panels)
        "tab-resources.js",         // 8. tab hover preview resources (standalone)
        "history-expiry.js",        // 9. Places history retention (standalone)
        "settings.js",              // 10. about:preferences pane
        "backup.js",                // 11. workspace registry + pins backup (depends on workspace-manager)
        "containers.js",            // 12. defines window.BaycatContainers (container catalogue + fill)
        "third-party-signin.js",    // 13. cancels third-party sign-in prompt requests (standalone)
        "search-engines.js",        // 14. native OpenSearch engine installs (standalone)
        "quick-panel.js",           // 15. depends on side-panel-manager
        "quick-notes.js",           // 16. depends on side-panel-manager (registers rail entry + header actions)
        "keyboard-shortcuts.js",    // 17. depends on side-panel-manager (reads public API only)
        "link-no-container.js",     // 18. add new tab link to container tabs context menu
        "font-whitelist.js",        // 19. prevent font fingerprinting
    ];

    try {
        const managerIndex = LOAD_ORDER.indexOf("workspace-manager.js");

        let loaded = 0,
            failed = 0;
        let managerFailed = false;

        for (let i = 0; i < LOAD_ORDER.length; i++) {
            const name = LOAD_ORDER[i];

            if (managerFailed && i > managerIndex) {
                console.error(TAG, `SKIPPED ${name} - workspace-manager failed to load.`);
                continue;
            }

            try {
                Services.scriptloader.loadSubScript(BASE_URL + name, window);
                loaded++;
                console.log(TAG, "Loaded", name);
            } catch (e) {
                failed++;
                if (name === "workspace-manager.js" && !window.BaycatWorkspaces) {
                    managerFailed = true;
                }
                console.error(TAG, "FAILED to load", name, e);
            }
        }

        console.log(
            TAG,
            `Suite loaded: ${loaded} script(s).` +
            (failed ? `, ${failed} FAILED` : "") +
            (managerFailed ? " (dependents skipped)" : "")
        );
    } catch (e) {
        console.error(TAG, "Loader failed:", e);
    }
})();
