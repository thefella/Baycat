// ==UserScript==
// @name           Baycat I18n
// @description    Locale support for the Baycat suite: loads JSON
//                 string packs, resolves the best available locale,
//                 and exposes BaycatI18n.t() / .format() / .ready.
//                 See CHANGELOG.md for resolution rules and rationale.
// @author         Conor
// @license        MPL-2.0
// @include        main
// @version        0.1.4
// ==/UserScript==

(() => {
    "use strict";
    if (window.BaycatI18n) return;

    const TAG = "[Baycat][I18n]";
    const BASE = "chrome://userscripts/content/baycat/i18n/";
    const FALLBACK = "en";

    const log = (...a) => { if (window.BaycatDebug?.()) console.log(TAG, ...a); };

    // ---------------- state ------------------------------------------------------

    let resolved = null; // best base pack (object), or null
    let localeLabel = ""; // for logs, e.g. "en-GB"
    let loadPromise = null;

    // ---------------- pack loading ------------------------------------------------

    const fetchPack = async locale => {
        try {
            const resp = await fetch(`${BASE}${locale}.json`);
            if (!resp.ok) return null;
            const data = await resp.json();
            return (data && typeof data === "object") ? data : null;
        } catch (e) {
            return null;
        }
    };

    const appLocales = () => {
        try {
            return Services.locale?.appLocales ?? [FALLBACK];
        } catch (e) {
            return [FALLBACK];
        }
    };

    /**
     * Candidate chain for the app's preferred locales, e.g. appLocales
     * ["en-GB", "en"] yields ["en-GB", "en"]. Exact locales first; for
     * each, its bare-language pack is the very next candidate.
     */
    const candidateChain = () => {
        const seen = new Set();
        const chain = [];
        for (const loc of appLocales()) {
            const parts = String(loc).split("-");
            for (let n = parts.length; n >= 1; n--) {
                const cand = parts.slice(0, n).join("-");
                if (!seen.has(cand)) {
                    seen.add(cand);
                    chain.push(cand);
                }
            }
        }
        if (!seen.has(FALLBACK)) chain.push(FALLBACK);
        return chain;
    };

    const LOAD_ATTEMPTS = 3;
    const LOAD_RETRY_MS = 500;

    const load = async () => {
        if (loadPromise) return loadPromise;
        loadPromise = (async () => {
            const chain = candidateChain();
            log("Locale candidates:", chain.join(", "));

            for (let attempt = 1; attempt <= LOAD_ATTEMPTS && !resolved; attempt++) {
                // Find the first pack in the chain; that is the base.
                for (const loc of chain) {
                    const pack = await fetchPack(loc);
                    if (pack) {
                        resolved = pack;
                        localeLabel = loc;
                        break;
                    }
                }
                if (!resolved && attempt < LOAD_ATTEMPTS) {
                    await new Promise(r => setTimeout(r, LOAD_RETRY_MS));
                }
            }

            // NOTE: an earlier revision had an "overlay" stage re-fetching
            // candidates ahead of the base - provably dead, since the base
            // loop already fetched every candidate before baseIndex and
            // they all returned null (otherwise the base would have been
            // found earlier). Removed after external review.

            if (!resolved) {
                log(`No locale pack found for any candidate (${chain.join(", ")}) - ` +
                    "t()/format() will return raw keys until one is installed.");
            } else {
                log("Loaded locale pack:", localeLabel);
            }
        })();
        return loadPromise;
    };

    // ---------------- formatting ----------------------------------------------------

    const interpolate = (template, vars) => {
        if (!vars) return template;
        return template.replace(/\{\{\s*(\w+)\s*\}\}/g, (match, key) =>
            Object.prototype.hasOwnProperty.call(vars, key) ? String(vars[key]) : match
        );
    };

    // ---------------- public API ------------------------------------------------------

    const api = {
        get ready() { return loadPromise || load(); },

        get locale() { return localeLabel; },

        t(key) {
            // Own-property + string check only: "key in pack" also sees
            // Object.prototype names (constructor, toString, ...), whose
            // values are non-strings that would break format()'s .replace.
            if (
                resolved &&
                Object.prototype.hasOwnProperty.call(resolved, key) &&
                typeof resolved[key] === "string"
            ) {
                return resolved[key];
            }
            return key;
        },

        format(key, vars) {
            return interpolate(String(api.t(key)), vars);
        },
    };

    window.BaycatI18n = api;
    load();
    log("I18n ready.");
})();