// ==UserScript==
// @name           Baycat Workspace Keys
// @description    Keyboard cycling: Alt+Shift+ArrowLeft / ArrowRight switch
//                 to the previous / next workspace. Uses the native
//                 BaycatWorkspaces API; order-independent (defers if the
//                 manager has not loaded yet).
// @author         Conor
// @license        MPL-2.0
// @include        main
// @version        0.1.0
// ==/UserScript==

(() => {
  "use strict";
  if (window.__baycatKeys) return;
  window.__baycatKeys = true;

  const cycle = dir => {
    const BW = window.BaycatWorkspaces;
    if (!BW) return;
    const list = BW.listWorkspaces();
    if (list.length < 2) return;
    const idx = list.findIndex(w => w.id === BW.currentWorkspace);
    const next = list[(idx + dir + list.length) % list.length];
    BW.switchWorkspace(next.id);
  };

  window.addEventListener("keydown", ev => {
    if (!ev.altKey || !ev.shiftKey || ev.ctrlKey || ev.metaKey) return;
    if (ev.key === "ArrowRight") { cycle(+1); ev.preventDefault(); }
    else if (ev.key === "ArrowLeft") { cycle(-1); ev.preventDefault(); }
  }, true);
})();
