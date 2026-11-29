// ==UserScript==
// @name           Baycat Per-Workspace Pins
// @description    Keeps the active workspace's pins contiguous at the front
//                 of the pinned region: classification NEVER reorders; repair
//                 only fires on a genuine front-contiguity violation;
//                 compaction walks the strip in current DOM order so drag arrangements survive;
//                 repairs are suspended during pinned-tab drags plus a
//                 settle window. Runs only when two or more workspaces'
//                 pins are actually interleaved. Depends on
//                 BaycatWorkspaces (workspace-manager.js) for attribution;
//                 falls back to the default workspace if it is absent.
// @author         Conor
// @license        MPL-2.0
// @include        main
// @version        0.1.0
// ==/UserScript==

(() => {
  "use strict";
  if (window.__baycatPins) return;
  window.__baycatPins = true;

  const TAG       = "[Baycat][Pins]";
  const HIDDEN    = "baycat-workspace-hidden";
  const SETTLE_MS = 150;

  const log = (...a) => console.log(TAG, ...a);

  const workspaceOf = tab =>
    window.BaycatWorkspaces
      ? (tab.getAttribute(BaycatWorkspaces.ATTR) || BaycatWorkspaces.defaultWorkspace)
      : (tab.getAttribute("baycat-workspace-id") || "default");

  let manualDrag  = false;
  let settleUntil = 0;
  let settleTimer = null;

  const scheduleSettlePass = () => {
    settleUntil = Date.now() + SETTLE_MS;
    if (settleTimer) clearTimeout(settleTimer);
    settleTimer = setTimeout(() => {
      settleTimer = null;
      repair(false);
    }, SETTLE_MS + 10);
  };

  const isTabElement = e => {
    const t = e.target;
    if (!t || t.nodeType !== Node.ELEMENT_NODE) return false;
    return t.tagName === "tab" || !!t.closest?.("tab");
  };

  const endManualDrag = () => {
    if (!manualDrag) return;
    manualDrag = false;
    scheduleSettlePass();
  };

  // Classify + conditional repair. Idempotent: safe to run on every change.
  const repair = (duringDrag = false) => {
    const ws = window.BaycatWorkspaces?.currentWorkspace || "default";

    // Pass 1: classification only. Own pins un-hidden, foreign pins hidden.
    // (During drags, foreign pins are also given the native `hidden`
    // attribute so Firefox's own drag code never fights the strip.)
    for (const tab of gBrowser.tabs) {
      if (!tab.pinned) continue;
      const mine = workspaceOf(tab) === ws;
      tab.toggleAttribute(HIDDEN, !mine);
      if (!mine && (duringDrag || manualDrag)) tab.setAttribute("hidden", "true");
      else if (!mine) tab.removeAttribute("hidden");
    }

    // Pass 2: repair front-contiguity only when actually violated, and
    // never while a drag is busy or settling.
    const dragBusy = duringDrag || manualDrag || Date.now() < settleUntil;
    if (!dragBusy) {
      let foreignSeen = false;
      let needsRepair = false;
      for (const tab of gBrowser.tabs) {
        if (!tab.pinned) continue;
        if (workspaceOf(tab) === ws) {
          if (foreignSeen) { needsRepair = true; break; }
        } else {
          foreignSeen = true;
        }
      }
      if (needsRepair) {
        let shown = 0;
        for (const tab of gBrowser.tabs) {
          if (!tab.pinned) continue;
          if (workspaceOf(tab) !== ws) continue;
          try { gBrowser.moveTabTo(tab, { elementIndex: shown++ }); }
          catch (e) { shown++; }
        }
        log("Repaired own-pin front contiguity in workspace", ws);
      }
    }

    try { gBrowser.tabContainer._invalidateCachedVisibleTabs(); } catch (e) {}
  };

  const startObservers = () => {
    const tabsList = document.getElementById("tabbrowser-arrowscrollbox");
    if (tabsList) {
      new MutationObserver(() => repair(false)).observe(tabsList, {
        attributes: true, childList: true, subtree: true,
      });
    } else {
      log("#tabbrowser-arrowscrollbox not found - observers not attached.");
    }

    // Manual drag detection (covers horizontal layouts with no dragActive
    // attribute); mouseup is a belt-and-braces end signal.
    document.addEventListener("dragstart", ev => {
      if (isTabElement(ev)) manualDrag = true;
    }, true);
    document.addEventListener("dragend", endManualDrag, true);
    document.addEventListener("drop", endManualDrag, true);
    document.addEventListener("mouseup", endManualDrag, true);

    repair(false);
  };

  startObservers();
})();
