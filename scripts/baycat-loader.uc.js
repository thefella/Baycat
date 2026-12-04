// ==UserScript==
// @name           Baycat Suite Loader
// @description    Single auto-loaded entry point for the Baycat suite.
//                 Loads an EXPLICIT list of suite scripts, in dependency
//                 order, with per-file error isolation. There is NO
//                 directory enumeration or fallback auto-loading: if a
//                 script is not named in LOAD_ORDER, it does not load.
//                 This makes "is it loaded?" a matter of reading one list
//                 and one log line, never an accident of filename sorting.
//                 Adding a script to the suite is a deliberate one-line
//                 edit to LOAD_ORDER below.
//
//                 Dependency model (mirrors the suite's layering):
//                   1. workspace-manager.js  - substrate; defines
//                      window.BaycatWorkspaces (registry, attribution,
//                      visibility, persistence). No suite dependencies.
//                   2. workspace-pins.js     - consumes BaycatWorkspaces.
//                   3. workspace-keys.js     - consumes BaycatWorkspaces.
//                 If the manager fails to load, the consumers are SKIPPED
//                 (not loaded into a broken environment) with a logged
//                 reason; if a consumer fails, the remaining scripts still
//                 load - failure isolation per file.
//
//                 fx-autoconfig auto-loads only top-level chrome/JS/ files;
//                 the subfolder files are served via
//                 chrome://userscripts/content/baycat/ and injected here
//                 with loadSubScript, preserving classic-script semantics
//                 (window/gBrowser/document/Services resolve as usual).
//                 The loader itself needs the usual header (@include main)
//                 to be invoked once per browser window.
// @author         Conor
// @license        MPL-2.0
// @include        main
// @version        0.2.3
// ==/UserScript==

/*
 * NOTES
 *
 *  - LOAD_ORDER IS THE CONTRACT. Suite scripts load strictly in the listed
 *    order, top to bottom. Consumers are written to tolerate absence
 *    (lazy resolution of window.BaycatWorkspaces), but ordering here makes
 *    that a safety net rather than a load-time assumption. New standalone
 *    scripts append at the end unless they are consumed by others.
 *  - SUBFOLDER: chrome/JS/baycat/ under the profile root, resolved via
 *    the "ProfD" directory service; content served by fx-autoconfig's
 *    chrome registry (chrome://userscripts/content/baycat/).
 *  - FAILURE SEMANTICS:
 *      * Manager fails  -> dependents skipped, loud log, suite down but
 *        Firefox unaffected.
 *      * Consumer fails -> error logged, remainder of LOAD_ORDER still
 *        processed. Every outcome is visible in the log: one "Loaded <n>"
 *        line per script, or a "SKIPPED"/"FAILED" line with a reason.
 *  - NO ENUMERATION, BY DESIGN: files in the subfolder that are not in
 *    LOAD_ORDER are inert. The installer refreshes the folder wholesale,
 *    so stale copies cannot resurrect themselves either.
 */

(() => {
  if (window.__baycatSuiteLoader) return;
  window.__baycatSuiteLoader = true;

  const TAG      = "[Baycat][Loader]";
  const DIR_NAME = "baycat";
  const BASE_URL = "chrome://userscripts/content/" + DIR_NAME + "/";

  // The suite, in dependency order. Consumers depend on the manager.
  const LOAD_ORDER = [
    "workspace-manager.js",   // 1. defines window.BaycatWorkspaces
    "workspace-pins.js",      // 2. depends on workspace-manager
    "workspace-keys.js",      // 3. depends on workspace-manager
    "i18n.js",                // 4. defines window.BaycatI18n (async fetch)
    "icon-pack.js",           // 5. defines icons
    "workspace-ui.js",        // 6. depends on the workspace-manager + i18n
    "side-panel-manager.js",  // 7. side panel subsystem manager (web panels);
    "tab-resources.js",       // 8. tab hover preview resources (standalone)
    "history-expiry.js",      // 9. Places history retention (standalone)
    "settings.js",            // 10. about:preferences pane
  ];

  try {
    const managerIndex = LOAD_ORDER.indexOf("workspace-manager.js");

    let loaded = 0, failed = 0;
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
