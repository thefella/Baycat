// ==UserScript==
// @name           Baycat Font Whitelist
// @description    Applies the per-platform font whitelist from fonts.json
//                 to font.system.whitelist when
//                 baycat.privacy.limitFonts is true, and clears it when
//                 false. Kills system-font enumeration fingerprinting by
//                 restricting the fonts websites can see/use to a
//                 curated list. Toggling the pref takes effect live - the
//                 gfx font-list observer rebuilds fonts globally.
// @author         Conor
// @license        MPL-2.0
// @include        main
// @version        0.1.2
// ==/UserScript==

(() => {
    "use strict";
    if (window.__baycatFontWhitelist) return;
    window.__baycatFontWhitelist = true;

    const TAG = "[Baycat][FontWhitelist]";
    const log = (...a) => { if (window.BaycatDebug?.()) console.log(TAG, ...a); };

    const TOGGLE_PREF = "baycat.privacy.limitFonts";
    const WL_PREF = "font.system.whitelist";
    const JSON_URL = "chrome://userscripts/content/baycat/fonts/fonts.json";

    // Platform section key matching AppConstants.platform values.
    const platformKey = () => {
        const { AppConstants } =
            ChromeUtils.importESModule("resource://gre/modules/AppConstants.sys.mjs");
        if (AppConstants.platform === "macosx") return "macos";
        if (AppConstants.platform === "win") return "win";
        return "linux";
    };

    const enabled = () => {
        try {
            return Services.prefs.getBoolPref(TOGGLE_PREF, false);
        } catch (e) {
            // Wrong-typed pref: treat as off rather than throwing in the observer.
            return false;
        }
    };

    // CSV from fonts.json for this platform; null when unreadable (leave
    // the pref untouched rather than applying an empty/garbage list -
    // an empty whitelist DEACTIVATES the limiter, the wrong failure).
    const loadCsv = async () => {
        try {
            const res = await fetch(JSON_URL);
            if (!res.ok) return null;
            const data = await res.json();
            const csv = data[platformKey()];
            return typeof csv === "string" && csv.trim() ? csv : null;
        } catch (e) {
            log("fonts.json fetch/parse failed; leaving pref untouched:", e);
            return null;
        }
    };

    // Apply or clear. Idempotent: same-value writes are no-ops for the
    // gfx rebuild machinery, so a same-state boot is cheap.
    const apply = async () => {
        if (!enabled()) {
            // Off: clear any user value so nothing shadows a default and
            // the effective whitelist is empty = inactive. Off is the
            // absence of state, never a destructive write.
            Services.prefs.clearUserPref(WL_PREF);
            return;
        }
        const csv = await loadCsv();
        if (csv === null) {
            log("No usable whitelist for this platform; leaving pref untouched.");
            return;
        }
        const current = Services.prefs.getStringPref(WL_PREF, "");
        if (current !== csv) {
            Services.prefs.setStringPref(WL_PREF, csv);
            log("Whitelist applied:", platformKey(), "-", csv.split(",").length, "families.");
        }
    };

    // Toggle live: observe our bool; the gfx engine's own observer on
    // WL_PREF does the font-list rebuild + global reflow for us.
    const onToggleChange = () => {
        log("pref change ->", enabled() ? "on" : "off");
        apply();
    };
    Services.prefs.addObserver(TOGGLE_PREF, onToggleChange);
    // The prefs service holds STRONG references: unremoved observers pin
    // this window's closure (apply's fetch handle included) past close.
    window.addEventListener("unload", () => {
        try { Services.prefs.removeObserver(TOGGLE_PREF, onToggleChange); } catch (e) {}
    }, { once: true });

    apply();
    log("Ready. limitFonts:", enabled() ? "on" : "off");
})();
