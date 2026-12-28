// ==UserScript==
// @name           Baycat Keyboard Shortcuts
// @description    Chord-driven shortcuts for the whole suite: panel and
//                 Quick Panel actions, plus workspace switching (cycle,
//                 jump 1-9). One chord pref (baycat.workspaces.
//                 shortcutModifiers) for every binding. Gated by
//                 baycat.keys.enabled. Absorbed workspace-keys.js.
// @author         Conor
// @license        MPL-2.0
// @include        main
// @version        0.4.1
// ==/UserScript==

(() => {
    "use strict";
    if (window.__baycatKeyboardShortcuts) return;
    window.__baycatKeyboardShortcuts = true;

    const TAG = "[Baycat][Keys]";
    const log = (...a) => { if (window.BaycatDebug?.()) console.log(TAG, ...a); };

    const ENABLED_PREF = "baycat.keys.enabled";
    const CHORD_PREF = "baycat.workspaces.shortcutModifiers";
    const QUICKPANEL_PREF = "baycat.sidePanel.quickPanel";
    const QUICKNOTES_PREF = "baycat.sidePanel.quickNotes";
    const SIDE_PANEL_PREF = "baycat.sidePanel.enabled";

    // Key bindings - edit here, nowhere else. The Key* constants are the
    // single source of truth for which physical key (KeyXxx = ev.code name)
    // triggers each action.
    const KEYS = {
        quickPanelOpen: "KeyO",   // open/toggle the Quick Panel
        quickPanelSend: "KeyQ",   // send current page to the Quick Panel
        quickNotesOpen: "KeyN",   // open/toggle the Quick Notes panel
        bookmarks:      "KeyB",
        history:        "KeyH",
        downloads:      "KeyD",
        syncedTabs:     "KeyS",
        openTabs:       "KeyT",
        splitNext:      "BracketRight",
        splitPrev:      "BracketLeft",
        splitSeparate:  "Backslash",
        splitReverse:   "Quote",
    };

    const keysEnabled = () =>
        Services.prefs.getBoolPref(ENABLED_PREF, true);

    const quickPanelEnabled = () =>
        Services.prefs.getBoolPref(QUICKPANEL_PREF, true) &&
        Services.prefs.getBoolPref(SIDE_PANEL_PREF, true);

    const quickNotesEnabled = () =>
        Services.prefs.getBoolPref(QUICKNOTES_PREF, true) &&
        Services.prefs.getBoolPref(SIDE_PANEL_PREF, true);

    // Same chord parsing + normalisation as the retired workspace-keys.js,
    // reading the same pref. Parsed once at boot, re-parsed only when the
    // pref changes (per keydown cost == 0).
    const ALIASES = { opt: "alt", option: "alt", command: "cmd", control: "ctrl" };
    const chordTokens = () => {
        const raw = Services.prefs.getStringPref(CHORD_PREF, "opt+shift")
            .toLowerCase().split("+").map(s => ALIASES[s.trim()] || s.trim())
            .filter(m => ["alt", "shift", "ctrl", "cmd"].includes(m));
        return raw.length ? raw : ["alt", "shift"];
    };

    let cachedChord = chordTokens();
    const onChordPrefChange = () => { cachedChord = chordTokens(); };
    Services.prefs.addObserver(CHORD_PREF, onChordPrefChange);
    window.addEventListener("unload", () => {
        Services.prefs.removeObserver(CHORD_PREF, onChordPrefChange);
    }, { once: true });

    const KEY_OF = { alt: "altKey", shift: "shiftKey", ctrl: "ctrlKey", cmd: "metaKey" };

    // Tooltip surface for side-panel-manager's rail buttons: one label
    // function for panels (key code) and workspaces (1-based position).
    const MAC_GLYPH = { alt: "⌥", shift: "⇧", ctrl: "⌃", cmd: "⌘" };
    const TEXT_LABEL = { alt: "Alt+", shift: "Shift+", ctrl: "Ctrl+", cmd: "Cmd+" };
    const shortcutLabel = x => {
        if (!keysEnabled()) return "";
        const glyphs = ["ctrl", "alt", "shift", "cmd"]
            .filter(m => cachedChord.includes(m))
            .map(m => Services.appinfo.OS === "Darwin" ?
                MAC_GLYPH[m] : TEXT_LABEL[m])
            .join("");
        if (typeof x === "number") return glyphs + " " + x;
        return glyphs + " " + String(x).replace(/^Key/, "");
    };
    window.BaycatShortcutKeys = { shortcutLabel };

    // Panels API surface; every action routes through the public API -
    // openPanelId / openPanel / closePanel / listStockPanels /
    // sendToDynamicPanel - so this module adds no seams to the manager.
    const panels = () => window.BaycatSidePanels;

    const apiLive = () => {
        const P = panels();
        // Existence check only - never evaluate openPanelId here: it is a
        // getter whose VALUE is null while no panel is open, and `!null`
        // suppressed every keypress from a closed panel (v0.1.1).
        if (!P || typeof P.openPanel !== "function" ||
            typeof P.closePanel !== "function") {
            log("side panel API unavailable - key actions suppressed.");
            return false;
        }
        return true;
    };

    // Toggle semantics: pressing the key for the open panel closes it;
    // any other key opens/swaps. Hidden stock panels are NEVER resurrected:
    // the key is dead for them (debug log), honouring the user's surfacing
    // choice.
    const toggleStock = id => {
        const P = panels();
        const stock = P.listStockPanels?.().find(s => s.id === id);
        if (!stock) {
            log("stock panel", id, "hidden or unknown - key dead.");
            return;
        }
        if (P.openPanelId === id) P.closePanel();
        else P.openPanel(id);
    };

    const quickPanelId = () => "dynamic";

    const toggleQuickPanel = () => {
        if (!quickPanelEnabled()) {
            log("quick panel disabled - key dead.");
            return;
        }
        const P = panels();
        const id = quickPanelId();
        if (P.openPanelId === id) P.closePanel();
        else P.openPanel(id);
    };

    const quickNotesId = () => "quick-notes";

    const toggleQuickNotes = () => {
        if (!quickNotesEnabled()) {
            log("quick notes disabled - key dead.");
            return;
        }
        const P = panels();
        const id = quickNotesId();
        if (P.openPanelId === id) P.closePanel();
        else P.openPanel(id);
    };

    // Sends the current page to the Quick Panel, mirroring quick-panel.js's
    // urlbar action: same isWebURL gate, same sendToDynamicPanel call. The
    // manager's own normaliseURL rejects bad URLs with a log, no throw.
    const isWebURL = spec => /^https?:/.test(spec || "");

    const currentSpec = () => {
        try {
            return window.gBrowser?.selectedTab?.linkedBrowser?.currentURI?.spec || "";
        } catch (e) { return ""; }
    };

    const sendToQuickPanel = () => {
        if (!quickPanelEnabled()) {
            log("quick panel disabled - key dead.");
            return;
        }
        const P = panels();
        const spec = currentSpec();
        if (!isWebURL(spec)) {
            log("send ignored - not a web page.");
            return;
        }
        P.sendToDynamicPanel(spec);
        P.openPanel(quickPanelId());
    };

    // ---------------- workspace actions (absorbed from workspace-keys.js) ----------------

    // Returns true only when a switch actually happened, so the dispatcher
    // can reserve preventDefault for real actions.
    const cycle = dir => {
        const BW = window.BaycatWorkspaces;
        if (!BW) return false;
        const list = BW.listWorkspaces();
        if (list.length < 2) return false;
        const idx = list.findIndex(w => w.id === BW.currentWorkspace);
        const next = list[(idx + dir + list.length) % list.length];
        BW.switchWorkspace(next.id);
        return true;
    };

    // 1 = first registry entry (Default unless reordered). Nine keys is
    // the keyboard's ceiling, not the registry's. Matching uses ev.code
    // (physical key), not ev.key: with modifiers held, ev.key is the
    // layout's mapped character (e.g. Alt+Shift+1 -> "¡" on Mac layouts),
    // so it never matches a digit.
    const jump = n => {
        const BW = window.BaycatWorkspaces;
        if (!BW) return false;
        const list = BW.listWorkspaces();
        if (n >= list.length) return false;
        BW.switchWorkspace(list[n].id);
        return true;
    };

    // Split view with the neighbouring splittable tab in the strip. Native
    // addTabSplitView silently drops pinned tabs, so pinned/hidden/foreign
    // neighbours are skipped here; no wrap, no-op at the ends.
    const splitWithNeighbour = dir => {
        const gB = window.gBrowser;
        const BW = window.BaycatWorkspaces;
        const sel = gB?.selectedTab;
        // A pinned selected tab can never join a split (addTabs bails on
        // the first pinned tab) - proceeding would flash an empty splitview.
        if (!sel || sel.pinned || !gB.tabs) return false;
        const tabs = [...gB.tabs];
        const start = tabs.indexOf(sel);
        if (start < 0) return false;
        const eligible = t => {
            if (t === sel || t.closing || t.hidden || t.pinned) return false;
            if (BW) {
                const ws = t.getAttribute(BW.ATTR) || BW.defaultWorkspace;
                if (ws !== BW.currentWorkspace) return false;
            }
            return true;
        };
        let neighbour = null;
        for (let i = start + dir; i >= 0 && i < tabs.length; i += dir) {
            if (eligible(tabs[i])) { neighbour = tabs[i]; break; }
        }
        if (!neighbour) return false;
        try {
            return !!gB.addTabSplitView([sel, neighbour], { insertBefore: sel });
        } catch (e) { log("split view failed:", e); return false; }
    };

    const separateSplit = () => {
        const sv = window.gBrowser?.selectedTab?.splitview;
        if (!sv) return;
        try { sv.unsplitTabs(); } catch (e) { log("separate failed:", e); }
    };

    const reverseSplit = () => {
        const sv = window.gBrowser?.selectedTab?.splitview;
        if (!sv) return;
        try { sv.reverseTabs(); } catch (e) { log("reverse failed:", e); }
    };

    // Single window-level capture listener: no per-family stacking, and
    // capture phase wins races with page-level keydown handlers.
    window.addEventListener("keydown", ev => {
        if (ev.repeat || !keysEnabled()) return;
        const need = { altKey: false, shiftKey: false, ctrlKey: false, metaKey: false };
        for (const m of cachedChord) need[KEY_OF[m]] = true;
        if (ev.altKey !== need.altKey || ev.shiftKey !== need.shiftKey ||
            ev.ctrlKey !== need.ctrlKey || ev.metaKey !== need.metaKey) return;

        if (ev.key === "ArrowRight") { if (cycle(+1)) ev.preventDefault(); return; }
        if (ev.key === "ArrowLeft") { if (cycle(-1)) ev.preventDefault(); return; }
        if (ev.code === KEYS.splitNext) { if (splitWithNeighbour(+1)) ev.preventDefault(); return; }
        if (ev.code === KEYS.splitPrev) { if (splitWithNeighbour(-1)) ev.preventDefault(); return; }
        if (ev.code === KEYS.splitSeparate) { separateSplit(); ev.preventDefault(); return; }
        if (ev.code === KEYS.splitReverse) { reverseSplit(); ev.preventDefault(); return; }

        const n = /^Digit([1-9])$/.exec(ev.code)?.[1] ??
                  /^Numpad([1-9])$/.exec(ev.code)?.[1];
        if (n) { if (jump(Number(n) - 1)) ev.preventDefault(); return; }

        if (!apiLive()) return;

        switch (ev.code) {
            case KEYS.quickPanelOpen: toggleQuickPanel(); break;
            case KEYS.quickPanelSend: sendToQuickPanel(); break;
            case KEYS.quickNotesOpen: toggleQuickNotes(); break;
            case KEYS.bookmarks:      toggleStock("bookmarks"); break;
            case KEYS.history:        toggleStock("history"); break;
            case KEYS.downloads:      toggleStock("downloads"); break;
            case KEYS.syncedTabs:     toggleStock("syncedtabs"); break;
            case KEYS.openTabs:       toggleStock("opentabs"); break;
            default: return;
        }
        ev.preventDefault();
    }, true);

    log("Ready. Bindings:", Object.entries(KEYS).map(([k, v]) => k + "=" + v).join(" "));
})();
