// ==UserScript==
// @name           Baycat History Expiry
// @description    Prunes browsing history older than the retention
//                 period set in baycat.history.retention.
// @author         Conor
// @license        MPL-2.0
// @include        main
// @version        0.1.4
// ==/UserScript==

(() => {
    "use strict";
    if (window.__baycatHistoryExpiry) return;
    window.__baycatHistoryExpiry = true;

    const TAG = "[Baycat][History-Expiry]";
    const log = (...a) => { if (window.BaycatDebug?.()) console.log(TAG, ...a); };

    const RETENTION_PREF = "baycat.history.retention";
    const DAY_MS = 86_400_000;
    const INTERVAL_MS = 60 * 60 * 1000;
    const STARTUP_DELAY_MS = 5_000; // let session restore finish its Places writes

    const DEFAULT_DAYS = -1; // forever

    let PlacesUtils = null;
    const places = () => {
        if (!PlacesUtils) {
            PlacesUtils = ChromeUtils.importESModule(
                "resource://gre/modules/PlacesUtils.sys.mjs"
            ).PlacesUtils;
        }
        return PlacesUtils;
    };

    // ---------------- pref access ----------------

    const getRetentionDays = () => {
        try {
            if (!Services.prefs.prefHasUserValue(RETENTION_PREF)) {
                return DEFAULT_DAYS;
            }
            const v = Services.prefs.getIntPref(RETENTION_PREF, DEFAULT_DAYS);
            return Number.isInteger(v) ? v : DEFAULT_DAYS;
        } catch (e) {
            // Wrong pref type (hand-edited etc.) - treat as forever, loud.
            log("Unreadable retention pref; treating as forever.", e);
            return DEFAULT_DAYS;
        }
    };

    // ---------------- pruning ----------------

    let sessionStartedAt = new Date();

    const prune = async () => {
        const days = getRetentionDays();
        if (days < 0) return; // forever

        // removeVisitsByFilter validates { beginDate, endDate } as Date
        // objects; beginTime/endTime are rejected as an empty filter.
        const endDate = days === 0 ?
            sessionStartedAt :
            new Date(Date.now() - days * DAY_MS);
        const beginDate = new Date(0);

        if (endDate <= beginDate) return; // degenerate window - skip

        try {
            const removed = await places().history.removeVisitsByFilter({
                beginDate,
                endDate,
            });
            log("Pruned visits older than",
                days === 0 ? "session start" : `${days} day(s)`,
                "-", removed ? "matched rows removed" : "nothing to remove");
        } catch (e) {
            log("Prune failed.", e);
        }
    };

    // ---------------- lifecycle ----------------

    let timer = null;

    // ANY write re-anchors session-only.
    const onPrefChange = () => {
        sessionStartedAt = new Date();
        prune();
    };

    const start = () => {
        if (!Services.prefs.prefHasUserValue(RETENTION_PREF)) {
            Services.prefs.setIntPref(RETENTION_PREF, DEFAULT_DAYS);
        }
        Services.prefs.addObserver(RETENTION_PREF, onPrefChange);
        // Strong-ref pref observer: unregistered explicitly on window close.
        window.addEventListener("unload", () => {
            Services.prefs.removeObserver(RETENTION_PREF, onPrefChange);
        }, { once: true });
        // Initial prune deferred past session restore's Places writes.
        timer = setTimeout(() => {
            prune();
            timer = setInterval(prune, INTERVAL_MS);
        }, STARTUP_DELAY_MS);
        log("Ready. Retention:",
            (() => {
                const d = getRetentionDays();
                return d === 0 ? "session only" : d < 0 ? "forever" : `${d} day(s)`;
            })());
    };

    if (window.BaycatI18n?.ready &&
        typeof window.BaycatI18n.ready.then === "function") {
        window.BaycatI18n.ready.then(start, start);
    } else {
        start();
    }
})();
