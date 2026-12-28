// ==UserScript==
// @name           Baycat Per-Workspace Pins
// @description    Keeps the active workspace's pins contiguous at the
//                 front of the pinned region. See CHANGELOG.md for
//                 history and rationale.
// @author         Conor
// @license        MPL-2.0
// @include        main
// @version        0.1.14
// ==/UserScript==

(() => {
    "use strict";
    if (window.__baycatPins) return;
    window.__baycatPins = true;

    const TAG = "[Baycat][Pins]";
    const HIDDEN = "baycat-workspace-hidden";
    const SETTLE_MS = 150;
    const ANCHOR_CLASS = "baycat-drag-anchor";

    const log = (...a) => { if (window.BaycatDebug?.()) console.log(TAG, ...a); };

    const workspaceOf = tab =>
        window.BaycatWorkspaces ?
        (tab.getAttribute(BaycatWorkspaces.ATTR) || BaycatWorkspaces.defaultWorkspace) :
        (tab.getAttribute("baycat-workspace-id") || "default");

    // Guarded read: a non-bool value for the pref must not throw inside the
    // MutationObserver callback on every strip change.
    const wsEnabled = () => {
        try { return Services.prefs.getBoolPref("baycat.workspaces.enabled", true); }
        catch (e) { return true; }
    };

    let manualDrag = false;
    let settleUntil = 0;
    let settleTimer = null;
    let anchorTab = null;
    let dragGrabPinned = false;

    const scheduleSettlePass = () => {
        settleUntil = Date.now() + SETTLE_MS;
        if (settleTimer) clearTimeout(settleTimer);
        settleTimer = setTimeout(() => {
            settleTimer = null;
            repair();
        }, SETTLE_MS + 10);
    };

    // Drag targets may be text nodes (label grabs); climb to the element
    // ancestor before testing for a tab.
    const tabFromEvent = e => {
        let t = e.target;
        if (!t) return null;
        if (t.nodeType === Node.TEXT_NODE) t = t.parentElement;
        if (!t || t.nodeType !== Node.ELEMENT_NODE) return null;
        if (t.tagName === "tab") return t;
        return t.closest?.("tab") || null;
    };

    // Anchor tab (v0.1.12): in a pinned-only view, the drag math slices
    // the visible list at pinnedTabCount, which counts foreign pins the
    // manager hides - the slice points past real elements and pinned drags
    // cannot settle. One real CSS-collapsed tab in the unpinned segment
    // gives the drop a valid clamp target.
    const hasForeignHiddenPins = () =>
        gBrowser.tabs.some(t => t.pinned && t.hasAttribute(HIDDEN));

    const hasVisibleUnpinnedTab = () =>
        // Exclude the anchor itself so this predicate stays stable if a
        // persistent variant ever returns.
        gBrowser.tabs.some(t => !t.pinned && !t.hidden &&
                                !t.classList.contains(ANCHOR_CLASS));

    const maybeInjectAnchor = tab => {
        if (anchorTab) return;
        if (!tab.pinned) return;
        if (!hasForeignHiddenPins()) return;
        if (hasVisibleUnpinnedTab()) return;
        try {
            anchorTab = gBrowser.addTab("about:blank", {
                inBackground: true,
                triggeringPrincipal: Services.scriptSecurityManager.getSystemPrincipal(),
            });
            anchorTab.classList.add(ANCHOR_CLASS);
            log("Drag anchor injected for pinned-only drag");
        } catch (e) {
            anchorTab = null;
            log("Drag anchor injection failed:", e.message);
        }
    };

    const removeAnchor = () => {
        // The native drop handler runs after capture-phase dragend/mouseup
        // and must finish against the strip that included the anchor; the
        // caller defers one tick (the v0.1.9 ordering lesson).
        if (!anchorTab) return;
        const t = anchorTab;
        anchorTab = null;
        if (!t.closing) {
            try { gBrowser.removeTab(t); } catch (e) { log("Anchor removal failed:", e.message); }
        }
    };

    const endManualDrag = () => {
        if (anchorTab) setTimeout(removeAnchor, 0);
        dragGrabPinned = false;
        if (!manualDrag) return;
        manualDrag = false;
        scheduleSettlePass();
    };

    // Classify + conditional repair. Idempotent: safe to run on every change.
    const repair = () => {
        // Off-switch audit hardening: feature disabled (or absent), or zero
        // or one workspace in the registry - nothing to classify or repair.
        if (!window.BaycatWorkspaces ||
            !wsEnabled() ||
            window.BaycatWorkspaces.listWorkspaces().length <= 1) return;
        const ws = window.BaycatWorkspaces?.currentWorkspace || "default";

        // Pass 1: classification only. Own pins un-hidden, foreign pins hidden.
        // Native-hiding during drags serves PINNED grabs only (dragGrabPinned,
        // the 0.1.5 fix); on unpinned grabs it evicts foreign pins from the
        // drag list mid-flight and crashes the drop (the v0.1.13 lesson).
        for (const tab of gBrowser.tabs) {
            if (!tab.pinned) continue;
            const mine = workspaceOf(tab) === ws;
            tab.toggleAttribute(HIDDEN, !mine);
            if (!mine && manualDrag && dragGrabPinned) tab.setAttribute("hidden", "true");
            else if (!mine) tab.removeAttribute("hidden");
        }

        // Pass 2: repair front-contiguity only when actually violated, and
        // never while a drag is busy or settling.
        const dragBusy = manualDrag || Date.now() < settleUntil;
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
                    try { gBrowser.moveTabTo(tab, { elementIndex: shown++ }); } catch (e) { shown++; }
                }
                log("Repaired own-pin front contiguity in workspace", ws);
            }
        }

        try { gBrowser.tabContainer._invalidateCachedVisibleTabs(); } catch (e) {}
    };

    const startObservers = () => {
        const tabsList = document.getElementById("tabbrowser-arrowscrollbox");
        if (tabsList) {
            new MutationObserver(() => repair()).observe(tabsList, {
                attributes: true,
                childList: true,
                subtree: true,
            });
        } else {
            log("#tabbrowser-arrowscrollbox not found - observers not attached.");
        }

        // Manual drag detection (covers horizontal layouts with no dragActive
        // attribute); mouseup is a belt-and-braces end signal.
        document.addEventListener("dragstart", ev => {
            const tab = tabFromEvent(ev);
            if (tab) {
                manualDrag = true;
                dragGrabPinned = tab.pinned;
                maybeInjectAnchor(tab);
            }
        }, true);
        document.addEventListener("dragend", endManualDrag, true);
        document.addEventListener("drop", endManualDrag, true);
        document.addEventListener("mouseup", endManualDrag, true);

        // Switch-triggered repair: a workspace switch often produces no DOM
        // mutation (unchanged toggleAttribute values fire no record), so the
        // active pref is the reliable trigger. Deferred one tick past the
        // manager's own sync (observer-order rule).
        const onWsChange = () => setTimeout(repair, 0);
        Services.prefs.addObserver("baycat.workspaces.active", onWsChange);
        window.addEventListener("unload", () => {
            Services.prefs.removeObserver("baycat.workspaces.active", onWsChange);
        }, { once: true });

        // Crash-mid-drag safety net: an anchor stranded by session restore
        // is swept at boot (its class is the marker).
        for (const t of gBrowser.tabs) {
            if (t.classList.contains(ANCHOR_CLASS) && !t.closing) {
                try { gBrowser.removeTab(t); } catch (e) {}
            }
        }

        repair();
    };

    startObservers();
})();
