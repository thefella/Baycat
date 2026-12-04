// ==UserScript==
// @name           Baycat Containers
// @description    Data-driven container seeder: fetches
//                 containers-seed.json (deployed alongside the suite)
//                 and exposes window.BaycatContainers. fill()/fillAll()
//                 create a named container if missing, then idempotently
//                 merge its seed hosts. Never destructive: no container
//                 is ever renamed or deleted, and hosts already routed
//                 elsewhere are never stolen. See CHANGELOG.md for
//                 history and rationale.
// @author         Conor
// @license        MPL-2.0
// @include        main
// @version        0.1.2
// ==/UserScript==

(() => {
  "use strict";
  if (window.BaycatContainers) return;

  const TAG      = "[Baycat][Containers]";
  const BASE_URL = "chrome://userscripts/content/baycat/";
  const SEED_URL = BASE_URL + "containers.json";
  const FETCH_RETRIES  = 10;   // ~10s of 1s-interval retries
  const FETCH_RETRY_MS = 1000;

  const log = (...a) => console.log(TAG, ...a);

  // Verified working on this build via the Browser Console probes; a
  // scheme change upstream means this import and the import in the
  // seed discussions must both move.
  const { ContextualIdentityService: CIS } = ChromeUtils.importESModule(
    "moz-src:///toolkit/components/contextualidentity/ContextualIdentityService.sys.mjs");

  // ---------------- seed data (fetched JSON; data, never code) -------------

  let seed = [];        // [{ name, icon, color, hosts }]
  let loaded = false;

  const fetchSeed = async () => {
    for (let attempt = 1; attempt <= FETCH_RETRIES; attempt++) {
      try {
        const resp = await fetch(SEED_URL);
        if (!resp.ok) throw new Error("HTTP " + resp.status);
        const parsed = await resp.json();
        if (!parsed || !Array.isArray(parsed.containers)) {
          throw new Error("missing \"containers\" array");
        }
        seed = parsed.containers.filter(c =>
          c && typeof c.name === "string" && c.name.trim() &&
          Array.isArray(c.hosts));
        loaded = true;
        log("Seed loaded:", seed.length, "container definition(s).");
        return;
      } catch (e) {
        log("Seed fetch failed (attempt", attempt + "):", e.message ?
          e.message : e);
        if (attempt < FETCH_RETRIES) {
          await new Promise(r => setTimeout(r, FETCH_RETRY_MS));
        }
      }
    }
    log("Seed unavailable after", FETCH_RETRIES,
      "attempts - fill() will report seed-not-loaded.");
  };

  const ready = fetchSeed();

  // ---------------- helpers ---------------------------------------------------

  const normName = name => String(name || "").trim().toLowerCase();

  const findByName = name => {
    const needle = normName(name);
    return CIS.getPublicIdentities().find(
      i => normName(i.name) === needle) || null;
  };

  // ---------------- API (window.BaycatContainers) ---------------------------

  const api = {
    /** Resolves when the seed JSON has been fetched (or given up). */
    get ready() { return ready; },

    /** Seed definitions: [{ name, icon, color, hosts }]. [] if unloaded. */
    list() {
      return seed.map(c => ({
        name: c.name,
        icon: c.icon,
        color: c.color,
        hosts: [...c.hosts],
      }));
    },

    fill(name) {
      const result = (extra) => ({
        ok: true, name, created: false,
        hostsAdded: 0, hostsSkipped: 0, hostsFailed: [],
        ...extra,
      });

      if (!loaded) return { ok: false, reason: "seed-not-loaded",
        name: String(name), created: false, hostsAdded: 0,
        hostsSkipped: 0, hostsFailed: [] };

      const def = seed.find(c => normName(c.name) === normName(name));
      if (!def) return { ok: false, reason: "unknown-container",
        name: String(name), created: false, hostsAdded: 0,
        hostsSkipped: 0, hostsFailed: [] };

      try {
        let identity = findByName(def.name);
        const wasCreated = !identity;
        if (identity) {
          log(`"${def.name}" exists (id ${identity.userContextId}) - merging.`);
        } else {
          identity = CIS.create(def.name, def.icon || "circle",
            def.color || "gray");
          log(`Created "${def.name}" (id ${identity.userContextId}).`);
        }

        const res = result({});
        res.created = wasCreated;
        const id = identity.userContextId;
        for (const host of def.hosts) {
          try {
            const current = CIS.getSiteAssociation(host);
            if (current) { res.hostsSkipped++; continue; } // never steal
            CIS.setSiteAssociation(host, id);
            res.hostsAdded++;
          } catch (e) {
            res.hostsFailed.push(`${host}: ${e.message || e}`);
          }
        }
        log(`Fill "${def.name}": +${res.hostsAdded} added,` +
          ` ${res.hostsSkipped} skipped,` +
          ` ${res.hostsFailed.length} failed.`);
        return res;
      } catch (e) {
        log(`Fill "${def.name}" failed:`, e);
        return { ok: false, reason: String(e.message || e),
          name: def.name, created: false, hostsAdded: 0,
          hostsSkipped: 0, hostsFailed: [] };
      }
    },

    /** fill() every seed container. Returns the per-container results. */
    fillAll() {
      return seed.map(c => api.fill(c.name));
    },
  };

  window.BaycatContainers = api;
  log("Registered window.BaycatContainers; seed fetch" +
    (loaded ? " complete." : " pending."));
})();
