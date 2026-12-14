// ==UserScript==
// @name           Baycat Link No-Container Tab
// @description    In container tabs, unhides the stock "Open Link in
//                 New Tab" context-menu item (it opens containerless).
//                 See CHANGELOG.md for the probe history.
// @author         Conor
// @license        MPL-2.0
// @include        main
// @version        0.1.1
// ==/UserScript==

(() => {
    "use strict";
    if (window.BaycatLinkNoContainer) return;

    const TAG = "[Baycat][LinkNoContainer]";
    const log = (...a) => { if (window.BaycatDebug?.()) console.log(TAG, ...a); };

    const onPopupShowing = ev => {
        if (ev.target.id !== "contentAreaContextMenu") return;
        const win = ev.target.ownerDocument.defaultView;
        const ctx = win.gContextMenu;
        // Only invert the native decision when the native decision
        // actually hid the item: in a container, on a link.
        if (!ctx?.contentData?.userContextId) return;
        if (!(ctx.onSaveableLink || ctx.onPlainTextLink)) return;
        // Native initOpenItems ran showItem(..., shouldShow && !inContainer),
        // hiding this item; it opens containerless because the markup
        // pins data-usercontextid="0", read by openLinkInTab(event).
        ev.target.ownerDocument
            .getElementById("context-openlinkintab").hidden = false;
    };

    const install = win => {
        const menu = win.document.getElementById("contentAreaContextMenu");
        if (!menu || win.BaycatLinkNoContainer) return;
        menu.addEventListener("popupshowing", onPopupShowing);
    };

    for (const win of Services.wm.getEnumerator("navigator:browser")) install(win);
    // The observer service holds STRONG references: the anonymous form could
    // never be removed, pinning this window's closure past close.
    const onWindowReady = subject => install(subject);
    Services.obs.addObserver(onWindowReady, "browser-window-ready");
    window.addEventListener("unload", () => {
        try { Services.obs.removeObserver(onWindowReady, "browser-window-ready"); } catch (e) {}
    }, { once: true });
    window.BaycatLinkNoContainer = true;

    log("Registered: stock new-tab item unhides in container tabs.");
})();
