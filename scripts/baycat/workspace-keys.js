// ==UserScript==
// @name           Baycat Workspace Keys
// @description    Alt+Shift+ArrowLeft/ArrowRight cycles between
//                 workspaces via the native BaycatWorkspaces API.
// @author         Conor
// @license        MPL-2.0
// @include        main
// @version        0.1.2
// ==/UserScript==

(() => {
    "use strict";
    if (window.__baycatKeys) return;
    window.__baycatKeys = true;

    const cycle = dir => {
        const BW = window.BaycatWorkspaces;
        if (!BW || !Services.prefs.getBoolPref("baycat.workspaces.enabled", true)) return;
        const list = BW.listWorkspaces();
        if (list.length < 2) return;
        const idx = list.findIndex(w => w.id === BW.currentWorkspace);
        const next = list[(idx + dir + list.length) % list.length];
        BW.switchWorkspace(next.id);
    };

    window.addEventListener("keydown", ev => {
        if (!ev.altKey || !ev.shiftKey || ev.ctrlKey || ev.metaKey) return;
        if (ev.key === "ArrowRight") { cycle(+1);
            ev.preventDefault(); } else if (ev.key === "ArrowLeft") { cycle(-1);
            ev.preventDefault(); }
    }, true);
})();
