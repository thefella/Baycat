// ==UserScript==
// @name           Baycat I18n
// @description    Locale support for the Baycat suite. Loads JSON string
//                 packs from chrome://userscripts/content/baycat/i18n/
//                 via fetch (JSON cannot be loadSubScript'ed), selects the
//                 best available locale against Services.locale.appLocales
//                 (exact match, then language prefix, then the "en" base),
//                 and merges overlay locales ON TOP OF the base so a
//                 partial overlay degrades gracefully to complete English.
//
//                 API:
//                   await BaycatI18n.ready      - resolves once loaded
//                   BaycatI18n.t(key)           - raw string (resolved locale)
//                   BaycatI18n.format(key, vars)- {{placeholder}} substitution
//
//                 Placeholder syntax: "{{name}}", {{count}} etc. Substitution
//                 is a single pass over the template replacing every
//                 {{key}} it finds; unknown placeholders are left in place
//                 (visible rather than silently eaten). There is no
//                 escaping by design - pack authors control the data.
//
//                 Locale resolution rules:
//                   - appLocales is iterated in order (most preferred first)
//                   - for each app locale "en-GB": try "en-GB" pack, then
//                     the bare language "en" pack
//                   - overlays merge over the FIRST complete pack found,
//                     which is normally "en"; so en-GB overriding only the
//                     strings that differ is sufficient and safe
//                   - if NOTHING resolves, t()/format() return the key
//                     itself, so a missing pack is loud in the UI but not
//                     fatal
//
//                 Logs are tagged [Baycat][I18n].
// @author         Conor
// @license        MPL-2.0
// @include        main
// @version        0.1.0
// ==/UserScript==

(() => {
  "use strict";
  if (window.BaycatI18n) return;

  const TAG      = "[Baycat][I18n]";
  const BASE     = "chrome://userscripts/content/baycat/i18n/";
  const FALLBACK = "en";

  const log = (...a) => console.log(TAG, ...a);

  // ---------------- state ------------------------------------------------------

  let resolved = null;   // best base pack (object), or null
  let overlay  = null;   // best overlay pack (object), or null
  let localeLabel = "";  // for logs, e.g. "en-GB over en"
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

  const load = async () => {
    if (loadPromise) return loadPromise;
    loadPromise = (async () => {
      const chain = candidateChain();
      log("Locale candidates:", chain.join(", "));

      // Find the first pack in the chain; that is the base.
      for (const loc of chain) {
        const pack = await fetchPack(loc);
        if (pack) {
          resolved = pack;
          localeLabel = loc;
          break;
        }
      }

      // Overlays: any LATER candidate (more specific than the base or
      // from a higher-preference app locale) merges on top. In practice
      // this means "en-GB.json" overrides "en.json" for appLocales
      // ["en-GB", "en"].
      if (resolved) {
        const baseIndex = chain.indexOf(localeLabel);
        for (let i = 0; i < baseIndex; i++) {
          const pack = await fetchPack(chain[i]);
          if (pack) {
            overlay = pack;
            localeLabel = `${chain[i]} over ${localeLabel}`;
            break;
          }
        }
      }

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
      if (overlay && key in overlay) return overlay[key];
      if (resolved && key in resolved) return resolved[key];
      return key;
    },

    format(key, vars) {
      return interpolate(api.t(key), vars);
    },
  };

  window.BaycatI18n = api;
  load();
  log("I18n ready.");
})();
