// ==UserScript==
// @name           Baycat Workspaces
// @description    Workspace registry, per-tab attribution, tab strip
//                 visibility filtering, and session persistence. Normal
//                 tabs are hidden natively; pinned tabs are only ever
//                 CSS-hidden, never pinned/unpinned natively. Selection
//                 always stays inside the active workspace. See
//                 CHANGELOG.md for history and rationale.
// @author         Conor
// @license        MPL-2.0
// @include        main
// @version        0.2.7
// ==/UserScript==

(() => {
    "use strict";
    if (window.BaycatWorkspaces) return;

    const TAG = "[Baycat][Workspaces]";
    const ATTR = "baycat-workspace-id";
    const HIDDEN_ATTR = "baycat-workspace-hidden";
    const SS_KEY = "baycatWorkspace";
    const PREF_STORE = "baycat.workspaces.store";
    const PREF_ACTIVE = "baycat.workspaces.active";
    const KEEP_MS = 500;
    const MAX_WORKSPACES = 8;
    const ENABLED_PREF = "baycat.workspaces.enabled";
    const UI_BOOT_HOOK = "__baycatWsUIBoot";
    const UI_DISPOSE_HOOK = "__baycatWsUIDispose";

    const log = (...a) => { if (window.BaycatDebug?.()) console.log(TAG, ...a); };

    const enabled = () => {
        try { return Services.prefs.getBoolPref(ENABLED_PREF, true); }
        catch (e) { return true; }
    };

    // ---------------- registry (pref-backed JSON) -----------------------------

    // Entry-level validation: the pref may hold JSON that parses cleanly
    // but contains garbage entries (bad restore, hand edit). A usable
    // store has object entries with non-empty string id and string name;
    // defaultID falls back to a present default, else the first entry.
    const sanitizeStore = parsed => {
        if (!parsed || !Array.isArray(parsed.workspaces)) return null;
        const workspaces = parsed.workspaces.filter(
            w => w && typeof w === "object" &&
                 typeof w.id === "string" && w.id &&
                 typeof w.name === "string");
        if (!workspaces.length) return null;
        return {
            workspaces,
            defaultID: workspaces.some(w => w.id === parsed.defaultID)
                ? parsed.defaultID
                : (workspaces.some(w => w.id === "default")
                    ? "default" : workspaces[0].id),
        };
    };

    let store = (() => {
        try {
            const raw = Services.prefs.getStringPref(PREF_STORE, "");
            const parsed = raw ? JSON.parse(raw) : null;
            const safe = sanitizeStore(parsed);
            if (safe) {
                return safe;
            }
        } catch (e) { /* fall through to fresh store */ }
        const fresh = {
            workspaces: [{ id: "default", name: "Default" }],
            defaultID: "default",
        };
        Services.prefs.setStringPref(PREF_STORE, JSON.stringify(fresh));
        return fresh;
    })();

    const save = () => Services.prefs.setStringPref(PREF_STORE, JSON.stringify(store));
    const byId = id => store.workspaces.find(w => w.id === id) || null;
    const newId = () => "ws-" + Date.now().toString(36) + "-" + Math.round(Math.random() * 1e6).toString(36);

    // ---------------- current workspace ----------------------------------------
    let current = "";
    try { current = Services.prefs.getStringPref(PREF_ACTIVE, ""); } catch (e) {}
    if (!byId(current)) current = store.defaultID;

    // True until session restore has finished; TabOpen stamping is suppressed
    // during that window so restored tabs are attributed from their saved
    // custom tab values instead of being stamped with the active workspace.
    let restoring = true;

    // Close keep-alive state. v0.1.13 adds
    // removingTabs: on this build the successor TabSelect fires BEFORE the
    // TabClose dispatch and before any closing flag is recorded (probes:
    // "closing tabs: NONE"), so the keep-alive is armed at removeTab ENTRY
    // and the doomed tab is excluded from successor computations from
    // that instant.
    let keepWS = null;
    let keepUntil = 0;
    let correctionTimer = null;
    const removingTabs = new Set();

    const setCurrent = id => {
        current = byId(id) ? id : store.defaultID;
        Services.prefs.setStringPref(PREF_ACTIVE, current);
    };

    // ---------------- sessionstore custom tab values ----------------------------
    // Primary path: SessionStore custom tab values (extData), which persist
    // through save/restore. Fallbacks guard against API renames.
    const ssGet = tab => {
        const ss = window.SessionStore;
        try {
            if (ss?.getCustomTabValue) return ss.getCustomTabValue(tab, SS_KEY);
            if (ss?.getTabValue) return ss.getTabValue(tab, SS_KEY);
        } catch (e) { /* tab may be closing */ }
        return null;
    };
    const ssSet = (tab, value) => {
        const ss = window.SessionStore;
        try {
            if (ss?.setCustomTabValue) ss.setCustomTabValue(tab, SS_KEY, value);
            else if (ss?.setTabValue) ss.setTabValue(tab, SS_KEY, value);
        } catch (e) { log("could not persist workspace id:", e); }
    };

    // ---------------- attribution ------------------------------------------------
    const workspaceOf = tab => tab.getAttribute(ATTR) || store.defaultID;

    const setWorkspaceOf = (tab, id) => {
        if (!byId(id)) return false;
        tab.setAttribute(ATTR, id);
        ssSet(tab, id);
        return true;
    };

    const restoreAttribution = () => {
        // The flag is cleared BEFORE the disabled early-return: leaving it
        // true would suppress TabOpen stamping into the re-enabled future
        // and corrupt attribution on the flip-back.
        restoring = false;
        if (!enabled()) return; // boot-disabled: no stamping, no visibility work
        for (const tab of gBrowser.tabs) {
            if (tab.hasAttribute(ATTR) || tab.closing) continue;
            const id = ssGet(tab);
            if (id && byId(id)) {
                tab.setAttribute(ATTR, id);
            } else {
                // Unknown or unrecorded tab: attribute to the default workspace.
                tab.setAttribute(ATTR, store.defaultID);
                ssSet(tab, store.defaultID);
            }
        }
        // Hand selection over before the visibility pass; hideTab
        // refuses to hide the selected tab.
        const sel = gBrowser.selectedTab;
        if (!sel || sel.closing || workspaceOf(sel) !== current) {
            const succ = mostRecentTabOf(current);
            if (succ) gBrowser.selectedTab = succ;
            else openFallbackTab(current);
        }
        api.updateVisibility();
        log("Attribution restored.");
    };

    const whenRestored = done => {
        const ss = window.SessionStore;
        const p = ss?.promiseAllWindowsRestored;
        if (p && typeof p.then === "function") {
            p.then(done, done);
        } else {
            done();
        }
    };

    // ---------------- visibility --------------------------------------------------
    const updateVisibility = () => {
        // Off: never show/hide. The enable/disable transitions run their
        // own explicit passes, so no store write (e.g. a backup restore)
        // can re-hide tabs behind the off-switch.
        if (!enabled()) return;
        // TWO PASSES, SHOWS FIRST: Firefox's hideTab refuses to hide a tab
        // when it is the window's only visible tab (it needs at least one
        // visible tab to maintain the session). If we interleaved shows and
        // hides in one pass, a foreign tab sitting before the workspace's
        // tabs in the strip would be the sole visible tab at its turn and
        // the hide would be silently refused. Showing our own tabs first
        // guarantees the guard can never fire during the hide pass.
        for (const tab of gBrowser.tabs) {
            if (tab.closing || tab.pinned) continue;
            if (workspaceOf(tab) === current && tab.hidden) {
                try { gBrowser.showTab(tab); } catch (e) { log("showTab failed:", e); }
            }
        }
        for (const tab of gBrowser.tabs) {
            if (tab.closing || tab.pinned) continue;
            if (workspaceOf(tab) !== current && !tab.hidden) {
                try { gBrowser.hideTab(tab); } catch (e) { log("hideTab failed:", e); }
            }
        }
        // Pinned tabs are never hidden natively; foreign pins are filtered
        // by CSS via the baycat-workspace-hidden attribute.
        for (const tab of gBrowser.tabs) {
            if (tab.closing || !tab.pinned) continue;
            tab.toggleAttribute(HIDDEN_ATTR, workspaceOf(tab) !== current);
        }
        try { gBrowser.tabContainer._invalidateCachedVisibleTabs(); } catch (e) {}
    };

    // ---------------- selection discipline -----------------------------------------
    const lastAccessedOf = t => t.lastAccessed ?? t._lastAccessed ?? 0;

    const mostRecentTabOf = ws =>
        gBrowser.tabs
        .filter(t => !t.closing && workspaceOf(t) === ws)
        .sort((a, b) => lastAccessedOf(b) - lastAccessedOf(a))[0] || null;

    // Most recently selected tab not belonging to the excluded workspace.
    // Depends on workspaceOf() returning the RAW attribute: deleteWorkspace
    // calls this after removing ws from the store, when a byId()-normalising
    // workspaceOf would classify doomed tabs as survivors.
    const mostRecentTabExcept = ws =>
        gBrowser.tabs
        .filter(t => !t.closing && workspaceOf(t) !== ws)
        .sort((a, b) => lastAccessedOf(b) - lastAccessedOf(a))[0] || null;

    const openFallbackTab = ws => {
        let tab;
        try { tab = gBrowser.addTrustedTab("about:newtab", { skipAnimation: true }); } catch (e) { tab = gBrowser.addTab(); }
        setWorkspaceOf(tab, ws);
        gBrowser.selectedTab = tab;
        log("Opened fallback tab in workspace", ws);
        return tab;
    };

    const enforceKeepWS = (ws, reason) => {
        if (!ws) return false;
        const remaining = gBrowser.tabs.filter(
            t => !t.closing && !removingTabs.has(t) && workspaceOf(t) === ws);
        if (!remaining.length) { keepWS = null; return false; }
        const sel = gBrowser.selectedTab;
        if (sel && !sel.closing && workspaceOf(sel) === ws) { keepWS = null; return false; }
        const succ = remaining.sort((a, b) => lastAccessedOf(b) - lastAccessedOf(a))[0];
        gBrowser.selectedTab = succ;
        log("Kept selection in workspace", ws, `(${reason})`);
        return true;
    };

    // ---------------- events ----------------------------------------------------------
    window.addEventListener("TabOpen", ev => {
        const tab = ev.target;
        // Off while disabled: unattributed tabs are stamped by
        // restoreAttribution() on the next enable instead.
        if (restoring || !enabled()) return;
        if (!tab.hasAttribute(ATTR)) setWorkspaceOf(tab, current);
    });

    window.addEventListener("TabClose", ev => {
        const tab = ev.target;
        // Gate FIRST: with the feature off the keep-alive would defend a
        // workspace that no longer governs the strip.
        if (!enabled() || !tab || tab.pinned) return;
        const ws = workspaceOf(tab);
        if (ws !== current) return;

        // Capture the workspace NOW, before Firefox's post-close selection
        // can jump into a foreign workspace; defend it for KEEP_MS.
        keepWS = ws;
        keepUntil = Date.now() + KEEP_MS;

        if (!gBrowser._removingTabs || gBrowser._removingTabs.length <= 1) {
            try { enforceKeepWS(keepWS, "sync pass"); } catch (e) {}
        }
        if (correctionTimer) clearTimeout(correctionTimer);
        correctionTimer = setTimeout(() => {
            correctionTimer = null;
            if (keepWS && Date.now() <= keepUntil) {
                try { enforceKeepWS(keepWS, "deferred pass"); } catch (e) {}
            }
        }, 0);
    });

    // Select-follow: selecting a tab from another workspace switches the
    // active workspace - except while the close keep-alive is armed.
    // Restore-time selections are ignored; restoreAttribution()
    // reconciles selection after session restore completes.
    window.addEventListener("TabSelect", () => {
        if (restoring || !enabled()) return;
        const tab = gBrowser.selectedTab;
        if (!tab) return;
        const ws = workspaceOf(tab);
        if (keepWS && Date.now() <= keepUntil && ws !== keepWS) {
            const defend = keepWS;
            let enforced = false;
            try { enforced = enforceKeepWS(defend, "select guard"); } catch (e) {}
            if (!enforced) {
                const remaining = gBrowser.tabs.filter(
                    t => !t.closing && !removingTabs.has(t) &&
                         workspaceOf(t) === defend);
                if (!remaining.length) {
                    // Workspace emptied by the close: keep the view alive.
                    openFallbackTab(defend);
                    updateVisibility();
                    return;
                }
                // enforceKeepWS disarmed because selection is already
                // inside the defended workspace - nothing to do.
            }
            updateVisibility();
            return;
        }
        if (ws !== current) {
            setCurrent(ws);
            updateVisibility();
        }
    });

    // v0.1.13 pre-arm: capture the workspace AT REMOVAL ENTRY. Probes
    // proved the successor TabSelect on this build fires before the
    // TabClose dispatch and before any closing flag exists, so only a
    // pre-armed guard can defend the workspace in time. Arming only
    // when the doomed tab belongs to the CURRENT workspace keeps
    // deleteWorkspace intact: it switches `current` away before calling
    // removeTabs, so its intentional cross-workspace closes never arm.
    const nativeRemoveTab = gBrowser.removeTab;
    gBrowser.removeTab = function (aTab, aParams, aSkipPermitUnload) {
        try {
            if (enabled() && aTab && !aTab.pinned &&
                workspaceOf(aTab) === current) {
                keepWS = current;
                keepUntil = Date.now() + KEEP_MS;
            }
            removingTabs.add(aTab);
        } catch (e) {}
        try {
            return nativeRemoveTab.call(
                gBrowser, aTab, aParams, aSkipPermitUnload);
        } finally {
            removingTabs.delete(aTab);
        }
    };

    // ---------------- enable / disable transitions ------------------------------
    const showAllTabs = () => {
        for (const tab of gBrowser.tabs) {
            if (tab.closing || tab.pinned) continue;
            if (tab.hidden) {
                try { gBrowser.showTab(tab); } catch (e) { log("showTab failed:", e); }
            }
        }
        for (const tab of gBrowser.tabs) {
            if (tab.closing || !tab.pinned) continue;
            if (tab.hasAttribute(HIDDEN_ATTR)) tab.removeAttribute(HIDDEN_ATTR);
        }
        try { gBrowser.tabContainer._invalidateCachedVisibleTabs(); } catch (e) {}
    };

    const applyEnable = () => {
        restoreAttribution();
        window[UI_BOOT_HOOK]?.();
    };

    const applyDisable = () => {
        showAllTabs();
        keepWS = null;
        keepUntil = 0;
        window[UI_DISPOSE_HOOK]?.();
    };

    const applyEnabledAtBoot = () => {
        if (enabled()) {
            restoreAttribution();
            window[UI_BOOT_HOOK]?.();
        } else {
            restoreAttribution(); // clears `restoring`; early-returns on disabled
            showAllTabs();        // belt-and-braces: session may carry hidden tabs
        }
    };

    // ---------------- public API (window.BaycatWorkspaces) -----------------------
    const api = {
        ATTR,
        HIDDEN_ATTR,

        get currentWorkspace() { return current; },
        get defaultWorkspace() { return store.defaultID; },
        get maxWorkspaces() { return MAX_WORKSPACES; },

        listWorkspaces() {
            return store.workspaces.map(w => ({ ...w }));
        },

        /**
         * Whether any workspace other than `exceptId` already uses `name`
         * (trimmed, case-insensitive). Exposed so every caller shares one
         * uniqueness rule; enforcement policy belongs to the caller.
         */
        isNameTaken(name, exceptId = null) {
            const needle = String(name).trim().toLowerCase();
            if (!needle) return false;
            return store.workspaces.some(
                w => w.id !== exceptId &&
                String(w.name).trim().toLowerCase() === needle
            );
        },

        createWorkspace(name) {
            if (store.workspaces.length >= MAX_WORKSPACES) {
                log("Refused workspace creation: limit " + MAX_WORKSPACES);
                return null;
            }
            const id = newId();
            const ws = { id, name: String(name || "Workspace") };

            // v0.1.5: new workspaces are born with a pack icon - prefer one
            // no other workspace uses, else random. Lazy pack access keeps the
            // manager decoupled (icon-pack.js may not be loaded at boot, but
            // creation is a runtime user action, by which time it is).
            const pack = window.BaycatIconPack;
            if (pack?.all) {
                try {
                    const icons = pack.all();
                    if (icons.length) {
                        const used = new Set(
                            store.workspaces.map(w => w.icon).filter(Boolean));
                        const free = icons.filter(i => !used.has(i.id));
                        const pool = free.length ? free : icons;
                        ws.icon = pool[Math.floor(Math.random() * pool.length)].id;
                    }
                } catch (e) { /* pack present but unhappy - ship uniconned */ }
            }

            store.workspaces.push(ws);
            save();
            updateVisibility();
            log("Created workspace", id, name,
                ws.icon ? "- icon " + ws.icon : "- no icon pack available");
            return id;
        },

        renameWorkspace(id, name) {
            const ws = byId(id);
            if (!ws) return false;
            ws.name = String(name);
            save();
            return true;
        },

        moveWorkspaceRelative(id, delta) {
            // v0.1.6: swap with the neighbour `delta` positions away (delta -1
            // = up, +1 = down). No-ops at the array bounds; the UI disables the
            // item there anyway, but the API defends itself independently.
            const idx = store.workspaces.findIndex(w => w.id === id);
            if (idx < 0) return false;
            const target = idx + delta;
            if (target < 0 || target >= store.workspaces.length) return false;
            const [moved] = store.workspaces.splice(idx, 1);
            store.workspaces.splice(target, 0, moved);
            save();
            log("Moved workspace", id, delta < 0 ? "up" : "down");
            return true;
        },

        /**
         * Reorder the registry so it matches the given id sequence. Ids that
         * exist in the backup but not locally are ignored (they were never
         * imported); ids that exist locally but not in the sequence keep
         * their relative order and append after the sequenced ones.
         * Used by backup.js so a restored workspace returns to
         * its original position, not the array tail.
         * @param {string[]} ids backup-order workspace ids
         */
        reorderWorkspaces(ids) {
            if (!Array.isArray(ids) || !ids.length) return;
            const inOrder = [];
            const seen = new Set();
            for (const id of ids) {
                const ws = byId(id);
                if (ws && !seen.has(id)) { inOrder.push(ws);
                    seen.add(id); }
            }
            const rest = store.workspaces.filter(w => !seen.has(w.id));
            store.workspaces = [...inOrder, ...rest];
            save();
            log("Reordered registry to match backup sequence.");
        },

        /**
         * Add workspaces from a backup (or any external source) by id,
         * WITHOUT touching existing ones. Additive merge: an incoming id
         * that already exists locally is skipped, never overwritten. Used
         * by backup.js so a restore is live immediately - no
         * restart, no second pass.
         * @param {Array<{id: string, name: string, icon?: string}>} incoming
         * @returns {[string[], string[]]} [addedIds, skippedIds]
         */
        importWorkspaces(incoming) {
            const addedIds = [];
            const skippedIds = [];
            if (!Array.isArray(incoming)) return [addedIds, skippedIds];
            for (const ws of incoming) {
                if (store.workspaces.length >= MAX_WORKSPACES) {
                    if (ws?.id) skippedIds.push(ws.id);
                    continue;
                }
                if (!ws?.id || !ws.name || byId(ws.id)) {
                    if (ws?.id) skippedIds.push(ws.id);
                    continue;
                }
                const clean = { id: ws.id, name: String(ws.name) };
                if (ws.icon) clean.icon = String(ws.icon);
                store.workspaces.push(clean);
                addedIds.push(ws.id);
            }
            if (addedIds.length) {
                save();
                updateVisibility();
            }
        log(`Imported ${addedIds.length} workspace(s), skipped ${skippedIds.length}.`);
            return [addedIds, skippedIds];
        },

        /**
        * Replace-semantics registry install (backup.js restore): the
        * incoming list IS the registry. Validates, replaces the list
        * and defaultID (falling back to the first incoming id when the
        * stated default is absent), and re-points the current
        * workspace if it no longer exists. Touches NO tabs - the
        * caller orchestrates tab state.
        * @param {Array<{id: string, name: string, icon?: string}>} incoming
        * @param {string} [defaultID]
        * @returns {?string} the effective default id, null on refusal
        */
        replaceWorkspaces(incoming, defaultID) {
            if (!Array.isArray(incoming)) return null;
            const clean = [];
            for (const ws of incoming) {
                if (!ws?.id || !ws.name) continue;
                const c = { id: ws.id, name: String(ws.name) };
                if (ws.icon) c.icon = String(ws.icon);
                clean.push(c);
            }
            if (!clean.length) return null;
            const def = clean.some(w => w.id === defaultID) ?
                defaultID : clean[0].id;
            store.workspaces = clean;
            store.defaultID = def;
            save();
            if (!byId(current)) setCurrent(def);
            updateVisibility();
            log(`Replaced registry (${clean.length} workspace(s), default ${def}).`);
            return def;
        },

        /**
         * Store or clear a workspace's icon (a BaycatIconPack registry id).
         * iconId null/undefined resets to the default glyph. Validated against
         * the pack when loaded; accepted as-is otherwise (the pack may load
         * after this script without breaking the store).
         */
        setWorkspaceIcon(id, iconId) {
            const ws = byId(id);
            if (!ws) return false;
            if (iconId == null) {
                delete ws.icon;
                save();
                return true;
            }
            const pack = window.BaycatIconPack;
            if (pack && !pack.byId(String(iconId))) return false;
            ws.icon = String(iconId);
            save();
            return true;
        },

        deleteWorkspace(id) {
            if (!byId(id) || id === store.defaultID) return false;

            const doomed = gBrowser.tabs.filter(
                t => !t.closing && workspaceOf(t) === id);
            const survivors = gBrowser.tabs.filter(
                t => !t.closing && workspaceOf(t) !== id);

            // If the doomed workspace owns every tab in the window, open a
            // fallback tab in the default workspace FIRST so the bulk close
            // cannot be mistaken for "last tab closed".
            if (!survivors.length) openFallbackTab(store.defaultID);

            // Remove the workspace from the registry before closing tabs: the
            // TabClose keep-alive keys off workspace membership, and we WANT
            // this bulk removal to flow through unimpeded - these closes are
            // intentional, not something to defend the workspace against.
            store.workspaces = store.workspaces.filter(w => w.id !== id);
            if (current === id) setCurrent(store.defaultID);
            save();
            keepWS = null;
            keepUntil = 0;

            // Landing tab: the most recently selected surviving tab, or a
            // fallback when the window has no tab outside the doomed set.
            const landing = mostRecentTabExcept(id);
            if (!landing) {
                openFallbackTab(store.defaultID);
            } else if (gBrowser.selectedTab &&
                       workspaceOf(gBrowser.selectedTab) === id) {
                gBrowser.selectedTab = landing;
            }

            if (doomed.length) {
                try {
                    gBrowser.removeTabs(doomed, {
                        animate: false,
                        suppressWarnAboutClosingWindow: true,
                    });
                } catch (e) {
                    log("removeTabs failed, falling back to per-tab close:", e);
                    for (const t of doomed) {
                        try { gBrowser.removeTab(t, { animate: false }); } catch (e2) {}
                    }
                }
                log(`Deleted workspace ${id} and closed ${doomed.length} tab(s).`);
            } else {
                log(`Deleted workspace ${id} (no tabs).`);
            }

            updateVisibility();
            return true;
        },

        switchWorkspace(id) {
            if (!byId(id)) return false;
            setCurrent(id);

            // Fix selection BEFORE hiding: hideTab refuses to hide the selected
            // tab, so the previous workspace's selected tab must already have
            // handed over selection by the time the visibility pass runs.
            // (Setting selectedTab fires TabSelect synchronously; the select-
            // follow handler sees the new selection matching `current` and
            // no-ops, so there is no double-switch.)
            const sel = gBrowser.selectedTab;
            if (!sel || sel.closing || workspaceOf(sel) !== current) {
                const succ = mostRecentTabOf(current);
                if (succ) gBrowser.selectedTab = succ;
                else openFallbackTab(current);
            }

            updateVisibility();
            log("Switched to workspace", current);
            return true;
        },

        moveTabToWorkspace(tab, id) {
            if (!tab || !setWorkspaceOf(tab, id)) return false;

            // If the moved tab was selected, hand selection over BEFORE the
            // visibility pass (same selected-tab hideTab guard as above).
            if (tab === gBrowser.selectedTab) {
                setCurrent(id);
            }
            updateVisibility();
            return true;
        },

        updateVisibility,
    };

    // Single owner of the flip: one observer here drives both directions
    const onEnabledFlip = () => {
        if (enabled()) applyEnable();
        else applyDisable();
    };

    // The prefs service holds STRONG references: without this removal a
    // closed window's observer closure (and the gBrowser graph it captures)
    // stays pinned until app shutdown. Anonymous fns could never be removed.
    window.addEventListener("unload", () => {
        try { Services.prefs.removeObserver(ENABLED_PREF, onEnabledFlip); } catch (e) {}
        try { gBrowser.removeTab = nativeRemoveTab; } catch (e) {}
    }, { once: true });

    // Cross-window store sync (v0.2.2): the store is pref-backed JSON read
    // into a module-local object at boot, so without this a rename/delete
    // in window A was invisible to window B until restart - and B's next
    // save() wrote its stale snapshot OVER A's changes. Mirrors the
    // side-panel manager's observe-and-rebuild pattern: re-parse the pref
    // into the SAME store object (mutations replace its .workspaces array),
    // so every pull-based reader (UI ViewShowing rebuilds, key cycling,
    // isNameTaken) sees fresh data with zero per-callsite changes.
    const onStoreSync = () => {
        if (!enabled()) return;
        let parsed;
        try {
            parsed = JSON.parse(Services.prefs.getStringPref(PREF_STORE, ""));
        } catch (e) { return; } // torn/half write: keep the last good store
        parsed = sanitizeStore(parsed);
        if (!parsed) return; // structurally valid JSON, unusable entries
        if (JSON.stringify(parsed) === JSON.stringify(store)) return; // own-write echo
        store.workspaces = parsed.workspaces;
        store.defaultID = parsed.defaultID;

        // Another window may have DELETED the workspace we're on; fall back
        // to default. The active pref is NOT followed (see the observer
        // registration note above) - per-window current is deliberate.
        const prev = current;
        if (!byId(current)) current = store.defaultID;

        // Tabs attributed to a workspace deleted elsewhere re-home to the
        // default, mirroring what deleteWorkspace would have done locally.
        let rehomed = false;
        for (const tab of gBrowser.tabs) {
            if (tab.closing) continue;
            const id = workspaceOf(tab);
            if (id !== store.defaultID && !byId(id)) {
                setWorkspaceOf(tab, store.defaultID);
                rehomed = true;
            }
        }
        if (rehomed || current !== prev) updateVisibility();
    };
    // both observers registered below, after api is assigned (TDZ guard)
    // DELIBERATE: only PREF_STORE is observed. PREF_ACTIVE is global but
    // tab attribution is per-window - following it live made a switch in
    // window A run updateVisibility in window B, whose tabs belong to
    // different workspaces, hiding them all (blank window). Each window
    // keeps its local current; onStoreSync re-syncs it only when that
    // workspace is deleted elsewhere.
    // Services hold STRONG references - same teardown duty as onEnabledFlip.
    window.addEventListener("unload", () => {
        try {
            Services.prefs.removeObserver(PREF_STORE, onStoreSync);
        } catch (e) {}
    }, { once: true });

    window.BaycatWorkspaces = api;
    Services.prefs.addObserver(ENABLED_PREF, onEnabledFlip);
    Services.prefs.addObserver(PREF_STORE, onStoreSync);
    whenRestored(applyEnabledAtBoot);
    log("Ready. Active workspace:", current,
        enabled() ? "(enabled)" : "(disabled)");
})();
