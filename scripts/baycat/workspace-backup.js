// ==UserScript==
// @name           Baycat Workspace Backup
// @description    Manual backup and restore of the workspace registry
//                 and pinned tabs via baycat.workspaceBackup. Console
//                 entry points for now; pane buttons arrive with the
//                 settings UI.
// @author         Conor
// @license        MPL-2.0
// @include        main
// @version        0.1.2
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
                pins.push({
                    url,
                    ws: tab.getAttribute(BW.ATTR) || BW.defaultWorkspace,
                });
            }

            const backup = {
                v: 1,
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

    // Unlike the Floorp script (which wrote the store pref behind Floorp's
    // module and needed the two-pass deferred-pins dance), Baycat owns its
    // manager: importWorkspaces() merges the registry live, so restore is
    // ONE PASS - create pins with direct SS_KEY stamps, done.
    const doRestore = async () => {
        const BW = window.BaycatWorkspaces;
        if (!BW) {
            log("BaycatWorkspaces absent - restore unavailable.");
            return { ok: false, reason: "no-manager" };
        }

        const backup = readJson(BACKUP_PREF, null);
        if (!backup?.store || !Array.isArray(backup.store.workspaces)) {
            log("No valid backup in", BACKUP_PREF);
            return { ok: false, reason: "no-backup" };
        }

        try {
            // 1) Merge the registry through the manager (live, no restart).
            //    importWorkspaces returns [addedIds, skippedIds].
            const [added] = BW.importWorkspaces(backup.store.workspaces);

            // 1b) Restore the backup's ORDER: the backup's workspaces array is
            // the authoritative sequence; reorderWorkspaces arranges the live
            // registry to match, so a restored workspace returns to its
            // original position rather than the tail.
            BW.reorderWorkspaces(backup.store.workspaces.map(w => w.id));

            const wsCount = BW.listWorkspaces().length;

            // 2) Re-pin, skipping URLs already pinned anywhere.
            const pinnedUrls = new Set();
            for (const tab of gBrowser.tabs) {
                if (!tab.pinned) continue;
                const url = tabUrl(tab);
                if (url) pinnedUrls.add(url.toLowerCase());
            }

            let rePinned = 0,
                skipped = 0,
                failed = 0;
            for (const pin of backup.pins || []) {
                const urlKey = String(pin.url).toLowerCase();
                if (pinnedUrls.has(urlKey)) { skipped++; continue; }
                try {
                    const tab = gBrowser.addTab(pin.url, {
                        inBackground: true,
                        triggeringPrincipal: Services.scriptSecurityManager
                            .createContentPrincipalFromOrigin(
                                Services.io.newURI(pin.url).spec),
                    });
                    gBrowser.pinTab(tab);
                    BW.moveTabToWorkspace(tab, pin.ws);
                    pinnedUrls.add(urlKey);
                    rePinned++;
                } catch (e) {
                    log("Re-pin failed:", pin.url, e);
                    failed++;
                }
            }

            BW.updateVisibility();

            const summary = {
                ok: true,
                workspacesAdded: added.length,
                workspacesTotal: wsCount,
                rePinned,
                skipped,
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

    // Console entry points until the pane card exists.
    window.BaycatWorkspaceBackup = { backup: doBackup, restore: doRestore };
    log("Ready. window.BaycatWorkspaceBackup.backup() / .restore()");
})();
