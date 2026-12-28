// ==UserScript==
// @name           Baycat Search Engines
// @description    Catalogue of privacy-focused search engines, installed
//                 through the native Services.search OpenSearch flow.
//                 Installed engines are ordinary user-installed engines:
//                 removable from the browser's own search settings, and
//                 the default engine stays a native-user decision.
//                 See CHANGELOG.md for history and rationale.
// @author         Conor
// @license        MPL-2.0
// @include        main
// @version        0.1.3
// ==/UserScript==

(() => {
    "use strict";
    if (window.__baycatSearchEngines) return;
    window.__baycatSearchEngines = true;

    const TAG = "[Baycat][SearchEngines]";
    const log = (...a) => { if (window.BaycatDebug?.()) console.log(TAG, ...a); };

    // Manifest URLs are probed live at install time; a dead or moved manifest fails loudly with the service's own reason.
    const CATALOGUE = [
        { id: "kagi", name: "Kagi", labelKey: "searchEngineKagi", manifest: "https://kagi.com/opensearch.xml" },
        { id: "startpage", name: "Startpage", labelKey: "searchEngineStartpage", manifest: "https://www.startpage.com/sp/cdn/opensearch/en/opensearch.xml" },
        { id: "brave", name: "Brave", labelKey: "searchEngineBrave", manifest: "https://search.brave.com/opensearch.xml" },
        { id: "qwant", name: "Qwant", labelKey: "searchEngineQwant", manifest: "https://www.qwant.com/opensearch.xml" },
        { id: "ecosia", name: "Ecosia", labelKey: "searchEngineEcosia", manifest: "https://www.ecosia.org/opensearch.xml" },
        { id: "mojeek", name: "Mojeek", labelKey: "searchEngineMojeek", manifest: "https://www.mojeek.com/opensearch.xml" },
    ];

    // The search service has no XPCOM contract in this generation of
    // Firefox (Services.search is not populated here); import the ES
    // module singleton directly. URL verified against in-tree consumers.
    // A moved module path degrades the API, never the window: callers
    // get a truthful { ok: false } instead of an undefined symbol.
    let svc = null;
    try {
        svc = ChromeUtils.importESModule(
            "moz-src:///toolkit/components/search/SearchService.sys.mjs"
        ).SearchService;
    } catch (e) {
        log("SearchService import failed; API degraded:", e);
    }

    // Dedupe without getEngineByInstallURL (absent on this build).
    // Name-match is the operative leg: on this release build the
    // installURL getter reads undefined for every engine (v0.1.1
    // probe). The installURL comparison stays first so the leg
    // revives itself if a future build repopulates the getter.
    const add = async id => {
        const entry = CATALOGUE.find(e => e.id === id);
        if (!entry) return { ok: false, reason: "unknown engine" };
        if (!svc) return { ok: false, reason: "search service module unavailable" };
        try {
            await svc.init();
            const engines = await svc.getEngines();
            if (engines.some(e => e.installURL === entry.manifest))
                return { ok: true, already: true };
            if (engines.some(e => e.name === entry.name))
                return { ok: true, already: true };
            try {
                await svc.addOpenSearchEngine(entry.manifest);
            } catch (e) {
                const m = (e?.message || String(e)).toLowerCase();
                if (m.includes("already") || m.includes("duplicate"))
                    return { ok: true, already: true };
                throw e;
            }
            log("Installed", entry.id);
            return { ok: true };
        } catch (e) {
            return { ok: false, reason: e?.message || String(e) };
        }
    };

    const addAll = async () => {
        let added = 0,
            skipped = 0;
        const failed = [];
        for (const entry of CATALOGUE) {
            const res = await add(entry.id);
            if (res.ok && res.already) skipped++;
            else if (res.ok) added++;
            else failed.push(entry.id);
        }
        log(`addAll: ${added} added, ${skipped} already, ${failed.length} failed`);
        return { ok: !failed.length, added, skipped, failed };
    };

    window.BaycatSearchEngines = {
        list: () => CATALOGUE.map(e => ({ ...e })),
        add,
        addAll
    };
    log("Registered;", CATALOGUE.length, "engines in catalogue.");
})();
