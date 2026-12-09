// ==UserScript==
// @name           Baycat Third-Party Sign-In
// @description    Cancels third-party ambient sign-in prompt requests
//                 (prompt plumbing such as Google One Tap's /gsi/iframe)
//                 while baycat.privacy.blockSigninPrompts is true.
//                 Deliberate sign-in buttons navigate top-level and are
//                 first-party, so they are unaffected by design.
// @author         Conor
// @license        MPL-2.0
// @include        main
// @version        0.1.1
// ==/UserScript==

(() => {
    "use strict";
    if (window.__baycatThirdPartySignin) return;
    window.__baycatThirdPartySignin = true;

    const TAG = "[Baycat][3rdPartySignin]";
    const log = (...a) => { if (window.BaycatDebug?.()) console.log(TAG, ...a); };

    const PREF = "baycat.privacy.blockSigninPrompts";

    // Prompt plumbing only, host + optional path-prefix per entry.
    const ENTRIES = [
        { host: "accounts.google.com", pathPrefix: "/gsi/iframe" },
    ];

    const tpu = Cc["@mozilla.org/thirdpartyutil;1"]
        .getService(Ci.mozIThirdPartyUtil);

    let enabled = Services.prefs.getBoolPref(PREF, true);

    const onPrefChange = () => {
        enabled = Services.prefs.getBoolPref(PREF, true);
        log(PREF, "->", enabled);
    };
    Services.prefs.addObserver(PREF, onPrefChange);

    const onModify = subject => {
        if (!enabled) return;

        let channel, uri;
        try {
            channel = subject.QueryInterface(Ci.nsIChannel);
            uri = channel.URI;
            if (!/^https?$/.test(uri.scheme)) return;
        } catch (e) { return; }

        let host, path;
        try { host = uri.host;
            path = uri.filePath; } catch (e) { return; }

        const hit = ENTRIES.some(e =>
            host === e.host &&
            (!e.pathPrefix || path.startsWith(e.pathPrefix)));
        if (!hit) return;

        // Each browser window registers one observer for the same
        // channel; the stamp makes the cancel single-shot.
        try {
            const bag = subject.QueryInterface(Ci.nsIWritablePropertyBag);
            if (bag.hasProperty("baycat-signin-cancelled")) return;
            bag.setProperty("baycat-signin-cancelled", true);
        } catch (e) {}

        let thirdParty = false;
        try { thirdParty = tpu.isThirdPartyChannel(channel); } catch (e) { return; } // no window attached: fail open

        if (!thirdParty) return;

        try {
            channel.cancel(Cr.NS_ERROR_ABORT);
            log("Cancelled prompt request:", uri.spec);
        } catch (e) {}
    };

    Services.obs.addObserver(onModify, "http-on-modify-request");

    window.addEventListener("unload", () => {
        Services.obs.removeObserver(onModify, "http-on-modify-request");
        Services.prefs.removeObserver(PREF, onPrefChange);
    }, { once: true });

    log("Registered; third-party sign-in prompts",
        enabled ? "blocked." : "allowed.");
})();
