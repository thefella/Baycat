// ==UserScript==
// @name           Baycat Backup
// @description    Manual backup and replace-semantics restore of the
//                 workspace registry and pinned tabs via
//                 baycat.workspaceBackup. Console entry points for now;
//                 pane buttons arrive with the settings UI.
// @author         Conor
// @license        MPL-2.0
// @include        main
// @version        0.3.3
// ==/UserScript==

(() => {
    "use strict";
    if (window.__baycatBackup) return;
    window.__baycatBackup = true;

    const TAG = "[Baycat][Backup]";
    const log = (...a) => { if (window.BaycatDebug?.()) console.log(TAG, ...a); };

    const msg = (key, vars) => {
        const I = window.BaycatI18n;
        if (!I) return key;
        const out = I.format(key, vars);
        if (out === key) console.warn(TAG, "Unresolved i18n key:", key);
        return out;
    };

    const BACKUP_PREF = "baycat.workspaceBackup";
    const SYNC_HINT_PREF = "services.sync.prefs.sync." + BACKUP_PREF;
    const PANEL_BACKUP_PREF = "baycat.panelBackup";
    const PANEL_SYNC_PREF = "services.sync.prefs.sync.baycat.panelBackup";

    const readJson = (pref, fallback) => {
        try {
            return JSON.parse(Services.prefs.getStringPref(pref, "")) ?? fallback;
        } catch (e) {
            log(pref, "unreadable:", e);
            return fallback;
        }
    };

    const fmtTs = iso => {
        try {
            const d = new Date(iso);
            if (isNaN(d)) return iso;
            return d.toLocaleString(undefined, {
                day: "numeric",
                month: "short",
                year: "numeric",
                hour: "2-digit",
                minute: "2-digit",
                second: "2-digit",
            });
        } catch (e) {
            return iso;
        }
    };

    // Two-tier URL extraction: tabs are not browsers - the URL lives on
    // tab.linkedBrowser; lazy/unloaded tabs fall back to their SessionStore
    // state. Returns null when genuinely unreadable (counted, not dropped).
    const tabUrl = tab => {
        try {
            const spec = tab.linkedBrowser?.currentURI?.spec;
            if (spec && !spec.startsWith("about:blank")) return spec;
        } catch (e) {}
        try {
            const state = JSON.parse(SessionStore.getTabState(tab));
            const entries = state?.entries || [];
            if (entries.length) return entries[entries.length - 1].url || null;
        } catch (e) {}
        return null;
    };

    // Container name for a tab's userContextId; null when the tab is in
    // the default container (0 / unset) or the identity is unresolvable.
    const containerNameOf = tab => {
        const uc = tab.userContextId;
        if (!uc) return null;
        try {
            return window.ContextualIdentityService
                .getPublicIdentityFromId(uc)?.name || null;
        } catch (e) {
            log("container resolve failed for id", uc, e);
            return null;
        }
    };

    // Map of current container names -> live userContextIds.
    const containerMap = () => {
        const map = new Map();
        try {
            for (const identity of
                window.ContextualIdentityService.getPublicIdentities()) {
                map.set(identity.name, identity.userContextId);
            }
        } catch (e) {
            log("container enumeration failed:", e);
        }
        return map;
    };

    // ---------------- backup ----------------

    const doBackup = async () => {
        const BW = window.BaycatWorkspaces;
        if (!BW) {
            log("BaycatWorkspaces absent - backup unavailable.");
            return { ok: false, reason: "no-manager" };
        }

        try {
            const workspaces = BW.listWorkspaces();
            const pins = [];
            let unreadable = 0;

            for (const tab of gBrowser.tabs) {
                if (!tab.pinned) continue;
                const url = tabUrl(tab);
                if (!url) {
                    unreadable++;
                    continue;
                }
                const pin = {
                    url,
                    ws: tab.getAttribute(BW.ATTR) || BW.defaultWorkspace,
                };
                const container = containerNameOf(tab);
                if (container) pin.container = container;
                pins.push(pin);
            }

            const backup = {
                v: 2,
                ts: new Date().toISOString(),
                device: Services.prefs.getStringPref(
                    "identity.fxaccounts.account.device.name", ""),
                store: {
                    workspaces,
                    defaultID: BW.defaultWorkspace,
                },
                pins,
            };
            Services.prefs.setStringPref(BACKUP_PREF, JSON.stringify(backup));

            const summary = {
                ok: true,
                workspaces: workspaces.length,
                pins: pins.length,
                unreadable,
                ts: fmtTs(backup.ts),
                syncHint: !Services.prefs.prefHasUserValue(SYNC_HINT_PREF),
            };
            log("Backup written:", JSON.stringify(summary));
            return summary;
        } catch (e) {
            log("Backup failed:", e);
            return { ok: false, reason: String(e.message || e) };
        }
    };

    // ---------------- restore ----------------

    // Replace semantics (owner ruling): the backup IS the workspace set.
    // Registry installed wholesale via replaceWorkspaces (default name and
    // icon restored too); then ALL pre-existing tabs - pinned and not -
    // are closed and the backup's pins are recreated. Order is load-
    // bearing: new pins are created BEFORE the old tabs close, so the
    // window never passes through a zero-tab state (the deleteWorkspace
    // fallback-tab lesson, applied in reverse).
    // v0.3.1: pins carry their container (by name). Correct-container
    // creation means the native site-assignment feature has nothing to
    // correct on first load - no interstitial, no swap, pins stay pinned.
    // Format v2 accepted; v1 (no container field) restores as default
    // container, same as before.
    const doRestore = async () => {
        const BW = window.BaycatWorkspaces;
        if (!BW) {
            log("BaycatWorkspaces absent - restore unavailable.");
            return { ok: false, reason: "no-manager" };
        }
        if (typeof BW.replaceWorkspaces !== "function") {
            log("Manager lacks replaceWorkspaces - restore unavailable.");
            return { ok: false, reason: "no-replace-api" };
        }

        const backup = readJson(BACKUP_PREF, null);
        if (!backup?.store || !Array.isArray(backup.store.workspaces)) {
            log("No valid backup in", BACKUP_PREF);
            return { ok: false, reason: "no-backup" };
        }

        // Destructive-replace gate: protects every caller (settings pane,
        // console). Native confirmEx, same shape as the containers import.
        const pressed = Services.prompt.confirmEx(
            window,
            msg("restoreConfirmTitle"),
            msg("restoreConfirmMsg", { pins: backup.pins?.length || 0 }),
            Services.prompt.STD_YES_NO_BUTTONS,
            null, null, null, null, {}
        );
        if (pressed !== 0) return { ok: false, reason: "cancelled" };

        try {
            // 1) Capture the pre-restore tab set BEFORE creating anything.
            const oldTabs = gBrowser.tabs.filter(t => !t.closing);

            // 2) Install the registry wholesale (default name/icon included).
            const def = BW.replaceWorkspaces(
                backup.store.workspaces, backup.store.defaultID);
            if (!def) {
                return { ok: false, reason: "backup-empty-registry" };
            }
            const validWs = new Set(BW.listWorkspaces().map(w => w.id));

            // 3) Recreate the backup's pins. A pin targeting a workspace
            //    that did not survive validation falls back to the new
            //    default - counted, not dropped. Same policy for unknown
            //    container names (containers differ per machine).
            const containers = containerMap();
            let rePinned = 0, failed = 0, reassigned = 0, containerFallback = 0;
            const newPins = [];
            for (const pin of backup.pins || []) {
                const wsId = validWs.has(pin.ws) ? pin.ws : def;
                if (wsId !== pin.ws) reassigned++;
                const uc = pin.container ? containers.get(pin.container) : null;
                if (pin.container && !uc) containerFallback++;
                try {
                    const tab = gBrowser.addTab(pin.url, {
                        inBackground: true,
                        userContextId: uc || 0,
                        triggeringPrincipal: Services.scriptSecurityManager
                            .createContentPrincipalFromOrigin(
                                Services.io.newURI(pin.url).spec),
                    });
                    gBrowser.pinTab(tab);
                    BW.moveTabToWorkspace(tab, wsId);
                    newPins.push(tab);
                    rePinned++;
                } catch (e) {
                    log("Re-pin failed:", pin.url, e);
                    failed++;
                }
            }

            // 4) Close EVERYTHING from before the restore. Bulk removal
            //    flows unimpeded by design (intentional closes).
            try {
                gBrowser.removeTabs(oldTabs, { animate: false });
            } catch (e) {
                log("Old-tab sweep failed:", e);
            }

            if (newPins.length) gBrowser.selectedTab = newPins[0];

            BW.updateVisibility();

            const summary = {
                ok: true,
                workspacesTotal: validWs.size,
                defaultWorkspace: def,
                rePinned,
                reassigned,
                containerFallback,
                closed: oldTabs.length,
                failed,
                ts: fmtTs(backup.ts),
            };
            log("Restore complete:", JSON.stringify(summary));
            return summary;
        } catch (e) {
            log("Restore failed:", e);
            return { ok: false, reason: String(e.message || e) };
        }
    };

    // ---------------- web panel backup ----------------

    // Artefact shape: { v, ts, device, panels }. Quick Panel excluded
    // (per-machine scratchpad); favicons stripped (machine-local
    // page-icon: refs; the v0.9.0 heal re-registers on first open).
    const doPanelBackup = async () => {
        const SP = window.BaycatSidePanels;
        if (!SP?.listWebPanels) {
            log("BaycatSidePanels absent - panel backup unavailable.");
            return { ok: false, reason: "no-manager" };
        }

        try {
            const all = SP.listWebPanels();
            const panels = [];
            for (const p of all) {
                if (p.id === "dynamic") continue;
                const entry = {
                    id: p.id,
                    name: p.name || null,
                    homeURL: p.homeURL,
                    currentURL: p.currentURL || p.homeURL,
                };
                if (p.desktop === true) entry.desktop = true;
                if (Number.isFinite(p.autoReload) && p.autoReload > 0) {
                    entry.autoReload = p.autoReload;
                }
                panels.push(entry);
            }

            const backup = {
                v: 1,
                ts: new Date().toISOString(),
                device: Services.prefs.getStringPref(
                    "identity.fxaccounts.account.device.name", ""),
                panels,
            };
            Services.prefs.setStringPref(
                PANEL_BACKUP_PREF, JSON.stringify(backup));

            const summary = {
                ok: true,
                panels: panels.length,
                ts: fmtTs(backup.ts),
                syncHint: !Services.prefs.prefHasUserValue(PANEL_SYNC_PREF),
            };
            log("Panel backup written:", JSON.stringify(summary));
            return summary;
        } catch (e) {
            log("Panel backup failed:", e);
            return { ok: false, reason: String(e.message || e) };
        }
    };

    // Replace-semantics restore (owner ruling): the backup IS the panel
    // set; panels not in the backup are removed. The suite's second
    // destructive path - the CALLER gates it with a confirm dialog.
    // The write lands in the manager's DATA_PREF; its observer prunes
    // orphaned browsers and re-renders the rail. A backup taken under
    // the Quick Panel exclusion deletes a live Quick Panel entry too;
    // sendToDynamicPanel re-creates it on demand (self-healing).
    const doPanelRestore = async () => {
        const backup = readJson(PANEL_BACKUP_PREF, null);
        if (!backup || !Array.isArray(backup.panels)) {
            log("No valid panel backup in", PANEL_BACKUP_PREF);
            return { ok: false, reason: "no-backup" };
        }

        // Destructive-replace gate: protects every caller (settings pane,
        // console). Native confirmEx, same shape as the workspace gate -
        // and the settings caller no longer prompts (moved here v0.3.3).
        const pressed = Services.prompt.confirmEx(
            window,
            msg("panelRestoreConfirmTitle"),
            msg("panelRestoreConfirmMsg", { count: backup.panels.length }),
            Services.prompt.STD_YES_NO_BUTTONS,
            null, null, null, null, {}
        );
        if (pressed !== 0) return { ok: false, reason: "cancelled" };

        try {
            const panels = [];
            for (const p of backup.panels) {
                if (!p?.id || typeof p.homeURL !== "string") continue;
                const entry = {
                    id: p.id,
                    kind: "web",
                    homeURL: p.homeURL,
                    currentURL: typeof p.currentURL === "string" ?
                        p.currentURL : p.homeURL,
                };
                if (typeof p.name === "string" && p.name) entry.name = p.name;
                if (p.desktop === true) entry.desktop = true;
                if (Number.isFinite(p.autoReload) && p.autoReload > 0) {
                    entry.autoReload = p.autoReload;
                }
                panels.push(entry);
            }

            Services.prefs.setStringPref(
                "baycat.sidePanel.panels", JSON.stringify(panels));

            const summary = {
                ok: true,
                panels: panels.length,
                ts: fmtTs(backup.ts),
            };
            log("Panel restore complete:", JSON.stringify(summary));
            return summary;
        } catch (e) {
            log("Panel restore failed:", e);
            return { ok: false, reason: String(e.message || e) };
        }
    };

    // Console entry points until the pane card exists.
    window.BaycatBackup = {
        backup: doBackup,
        restore: doRestore,
        panelBackup: doPanelBackup,
        panelRestore: doPanelRestore,
    };
    log("Ready. window.BaycatBackup.backup() / .restore() / .panelBackup() / .panelRestore()");
})();
