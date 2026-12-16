// ==UserScript==
// @name           Baycat Per-Workspace Pins
// @description    Keeps the active workspace's pins contiguous at the
//                 front of the pinned region. See CHANGELOG.md for
//                 history and rationale.
// @author         Conor
// @license        MPL-2.0
// @include        main
// @version        0.1.11
// ==/UserScript==

(() => {
    "use strict";
    if (window.__baycatPins) return;
    window.__baycatPins = true;

    const TAG = "[Baycat][Pins]";
    const HIDDEN = "baycat-workspace-hidden";
    const SETTLE_MS = 150;

    const log = (...a) => { if (window.BaycatDebug?.()) console.log(TAG, ...a); };

    const workspaceOf = tab =>
        window.BaycatWorkspaces ?
        (tab.getAttribute(BaycatWorkspaces.ATTR) || BaycatWorkspaces.defaultWorkspace) :
        (tab.getAttribute("baycat-workspace-id") || "default");

    let manualDrag = false;
    let settleUntil = 0;
    let settleTimer = null;

    // During a tab drag the strip's drag math slices the drag list at
    // gBrowser.pinnedTabCount, but foreign pins are native-hidden and so
    // absent from dragAndDropElements - the slice boundary no longer lines
    // up with the real list and unpinned drags animate/drop against an
    // empty segment. While a drag is live we shadow the prototype getter
    // with an instance property counting only visible (own) pins; outside
    // a drag the getter is untouched. delete (not set back) restores the
    // prototype accessor exactly.
    let countOverrideArmed = false;
    const armPinnedCountOverride = () => {
        if (countOverrideArmed) return;
        try {
            const visiblePins =
                gBrowser.tabs.filter(t => t.pinned && t.visible).length;
            Object.defineProperty(gBrowser, "pinnedTabCount", {
                configurable: true,
                get: () => visiblePins,
            });
            countOverrideArmed = true;
        } catch (e) { log("pinnedTabCount override failed:", e); }
    };
    const disarmPinnedCountOverride = () => {
        if (!countOverrideArmed) return;
        try { delete gBrowser.pinnedTabCount; } catch (e) {}
        countOverrideArmed = false;
    };

    // Insertion paths clamp the new tab's index at pinnedTabCount against
    // dragAndDropElements (the VISIBLE-only list) - with foreign pins
    // native-hidden, count=26 exceeds the ~13-element list and every new
    // tab appends far right (pinnedTabCount probe, open-link repro).
    // Wrapping addTab arms the visible-pin override for the duration of
    // the call only: #insertTabAtIndex's clamp then indexes the list it
    // actually operates on, while this.tabs-coordinate consumers
    // (moveTabTo, moveTabBefore/After, adoptTab) never run under the
    // shadow because they are not reached from addTab. Nested addTab
    // calls (bulk/session-restore opens) re-arm harmlessly via the flag.
    const nativeAddTab = gBrowser.addTab;
    gBrowser.addTab = function (...args) {
        armPinnedCountOverride();
        try { return nativeAddTab.apply(this, args); }
        finally { disarmPinnedCountOverride(); }
    };

    const scheduleSettlePass = () => {
        settleUntil = Date.now() + SETTLE_MS;
        if (settleTimer) clearTimeout(settleTimer);
        settleTimer = setTimeout(() => {
            settleTimer = null;
            repair(false);
        }, SETTLE_MS + 10);
    };

    const isTabElement = e => {
        // Grabbing a tab by its label yields a TEXT node target (p4 probe:
        // #text > label > vbox > hbox > stack), which the old ELEMENT_NODE
        // gate rejected - the drag arm never fired for label grabs and
        // count stayed un-overridden. Climb text nodes to their element
        // ancestor before the closest() test; element targets pass through.
        let t = e.target;
        while (t && t.nodeType !== Node.ELEMENT_NODE) t = t.parentElement;
        if (!t) return false;
        return t.tagName === "tab" || !!t.closest?.("tab");
    };

    const endManualDrag = () => {
        disarmPinnedCountOverride();
        if (!manualDrag) return;
        manualDrag = false;
        scheduleSettlePass();
    };

    // Classify + conditional repair. Idempotent: safe to run on every change.
    const repair = (duringDrag = false) => {
        // Off-switch audit hardening: feature disabled (or absent), or zero
        // or one workspace in the registry - nothing to classify or repair.
        if (!window.BaycatWorkspaces ||
            !Services.prefs.getBoolPref("baycat.workspaces.enabled", true) ||
            window.BaycatWorkspaces.listWorkspaces().length <= 1) return;
        const ws = window.BaycatWorkspaces?.currentWorkspace || "default";

        // Pass 1: classification only. Own pins un-hidden, foreign pins hidden.
        // Foreign pins now use the NATIVE hidden attribute: the CSS-only
        // hide collapsed the strip's drag geometry in pinned-only
        // workspaces (drag dead until an unpinned tab appeared), and
        // Gecko's own drag code already accounts for native-hidden tabs.
        for (const tab of gBrowser.tabs) {
            if (!tab.pinned) continue;
            const mine = workspaceOf(tab) === ws;
            tab.toggleAttribute(HIDDEN, !mine);
            tab.toggleAttribute("hidden", !mine);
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
            // Deferred (v0.12.4 pattern): the manager's visibility pass
            // writes attributes synchronously during a workspace switch;
            // an immediate repair races that burst and its writes can land
            // before the manager's final ones. Deferring one tick puts
            // repair past the whole notification cycle - last writer wins.
            new MutationObserver(() => setTimeout(() => repair(false), 0))
                .observe(tabsList, {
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
            if (isTabElement(ev)) {
                manualDrag = true;
                armPinnedCountOverride();
            }
        }, true);
        // End signals are DEFERRED one tick: capture-phase document
        // listeners run BEFORE the strip's own drop handler, so an
        // immediate disarm (v0.1.8) pulled the pinnedTabCount override
        // out from under the native drop path and its slice at
        // pinnedTabCount came back empty (TypeError at handle_drop).
        // dragend always trails drop; drop/mouseup precede it - deferring
        // all three lets the native handlers finish against the armed
        // count, then cleans up. A new drag cannot begin within the same
        // tick, so the window is safe.
        const endManualDragDeferred = () => setTimeout(endManualDrag, 0);
        document.addEventListener("dragend", endManualDragDeferred, true);
        document.addEventListener("drop", endManualDragDeferred, true);
        document.addEventListener("mouseup", endManualDragDeferred, true);

        // Switch-triggered repair, deterministically: a workspace switch often
        // produces NO observable strip mutation (unchanged toggleAttribute
        // values don't fire the MutationObserver), so DOM-watching alone
        // left stale native-hidden stamps on the entered workspace's own
        // pins. Observe the ACTIVE pref, which the manager always writes on
        // a switch; defer one tick past the manager's sync (0.12.4 rule).
        const onWsChange = () => setTimeout(() => repair(false), 0);
        Services.prefs.addObserver("baycat.workspaces.active", onWsChange);
        window.addEventListener("unload", () => {
            Services.prefs.removeObserver("baycat.workspaces.active", onWsChange);
        }, { once: true });

        repair(false);
    };

    startObservers();
})();
