// ==UserScript==
// @name           Baycat Containers
// @description    Data-driven container seeder: fetches
//                 containers.json (deployed alongside the suite)
//                 and exposes window.BaycatContainers. fill()/fillAll()
//                 create a named container if missing, then idempotently
//                 merge its seed hosts. Never destructive: no container
//                 is ever renamed or deleted, and hosts already routed
//                 elsewhere are never stolen. Also exports/imports ALL
//                 containers via the native file picker - import
//                 REPLACES every container (confirm-gated), the suite's
//                 sole destructive path. See CHANGELOG.md for history
//                 and rationale.
// @author         Conor
// @license        MPL-2.0
// @include        main
// @version        0.2.2
// ==/UserScript==

(() => {
    "use strict";
    if (window.BaycatContainers) return;

    const TAG = "[Baycat][Containers]";
    const BASE_URL = "chrome://userscripts/content/baycat/";
    const SEED_URL = BASE_URL + "containers.json";
    const FETCH_RETRIES = 10; // ~10s of 1s-interval retries
    const FETCH_RETRY_MS = 1000;

    const log = (...a) => { if (window.BaycatDebug?.()) console.log(TAG, ...a); };

    // Verified working on this build via the Browser Console probes; a
    // scheme change upstream means this import and the import in the
    // seed discussions must both move.
    const { ContextualIdentityService: CIS } = ChromeUtils.importESModule(
        "moz-src:///toolkit/components/contextualidentity/ContextualIdentityService.sys.mjs");

    // ---------------- seed data (fetched JSON; data, never code) -------------

    let seed = []; // [{ name, icon, color, hosts }]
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

    // ---------------- file transfer helpers ----------------
    // Native file picker both directions; nothing stored in prefs. The
    // file is the catalogue schema, so a Baycat export and containers.json
    // are interchangeable.

    const msg = (key, vars) => {
        const I = window.BaycatI18n;
        if (!I) return key;
        const out = I.format(key, vars);
        if (out === key) console.warn(TAG, "Unresolved i18n key:", key);
        return out;
    };

    const EXPORT_FILENAME = "baycat-containers.json";

    /** Resolves a picked path, or null when the user cancelled. */
    const pickFile = async (mode, titleKey, defaultName) => {
        const fp = Cc["@mozilla.org/filepicker;1"]
            .createInstance(Ci.nsIFilePicker);
        // init() takes a BrowsingContext, NOT a window (the old window arg
        // stopped converting when the idl changed). See CHANGELOG.
        fp.init(window.docShell.browsingContext, msg(titleKey), mode);
        if (mode === Ci.nsIFilePicker.modeSave) {
            fp.defaultString = defaultName;
        }
        const rv = await new Promise(resolve => fp.open(resolve));
        if (rv !== Ci.nsIFilePicker.returnOK &&
            rv !== Ci.nsIFilePicker.returnReplace) {
            return null;
        }
        return fp.file.path;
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

        /**
         * Public association lookup for consumers (e.g. side-panel-manager
         * container-aware loads): resolves a URL/host to its associated
         * container's userContextId, or 0 when none. Walks host ->
         * domain -> dotted-base-domain, matching the seeder's and MAC's
         * semantics (the plain domain IS the stored key for all our
         * seeds; the dotted form is looked up defensively only).
         */
        containerForURL(urlOrHost) {
            let host = urlOrHost;
            try {
                const u = new URL(urlOrHost);
                host = u.hostname;
            } catch (e) {}
            if (!host) return 0;
            host = host.toLowerCase();
            try {
                for (const candidate of [
                        host,
                        host.replace(/^www\./, ""),
                        "." + host.replace(/^www\./, ""),
                    ]) {
                    const id = CIS.getSiteAssociation(candidate);
                    if (id) return id;
                }
            } catch (e) {}
            return 0;
        },

        fill(name) {
            const result = (extra) => ({
                ok: true,
                name,
                created: false,
                hostsAdded: 0,
                hostsSkipped: 0,
                hostsFailed: [],
                ...extra,
            });

            if (!loaded) return {
                ok: false,
                reason: "seed-not-loaded",
                name: String(name),
                created: false,
                hostsAdded: 0,
                hostsSkipped: 0,
                hostsFailed: []
            };

            const def = seed.find(c => normName(c.name) === normName(name));
            if (!def) return {
                ok: false,
                reason: "unknown-container",
                name: String(name),
                created: false,
                hostsAdded: 0,
                hostsSkipped: 0,
                hostsFailed: []
            };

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
                return {
                    ok: false,
                    reason: String(e.message || e),
                    name: def.name,
                    created: false,
                    hostsAdded: 0,
                    hostsSkipped: 0,
                    hostsFailed: []
                };
            }
        },

        /** fill() every seed container. Returns the per-container results. */
        fillAll() {
            return seed.map(c => api.fill(c.name));
        },

        /**
         * Export EVERY public container with its associations to a chosen
         * file (catalogue schema). Includes stock containers, exported under
         * their current localized label. Policy containers are
         * enterprise-managed and skipped.
         */
        async exportToFile() {
            try {
                const byId = new Map();
                for (const assoc of CIS.getSiteAssociations()) {
                    if (!byId.has(assoc.userContextId)) {
                        byId.set(assoc.userContextId, []);
                    }
                    byId.get(assoc.userContextId).push(assoc.site);
                }

                const containers = [];
                let sites = 0;
                for (const identity of CIS.getPublicIdentities()) {
                    if (identity.policy) continue;
                    const name = identity.name ||
                        CIS.getUserContextLabel(identity.userContextId);
                    if (!name) continue;
                    const hosts = byId.get(identity.userContextId) || [];
                    sites += hosts.length;
                    containers.push({
                        name,
                        icon: identity.icon || "circle",
                        color: identity.color || "gray",
                        hosts: [...hosts],
                    });
                }

                const path = await pickFile(Ci.nsIFilePicker.modeSave,
                    "containersExportTitle", EXPORT_FILENAME);
                if (!path) return { ok: false, reason: "cancelled" };

                await IOUtils.writeUTF8(path, JSON.stringify({
                    v: 1,
                    ts: new Date().toISOString(),
                    containers,
                }, null, 2));
                log(`Exported ${containers.length} container(s), ${sites} site(s).`);
                return { ok: true, containers: containers.length, sites };
            } catch (e) {
                log("Export failed:", e);
                return { ok: false, reason: String(e.message || e) };
            }
        },

        /**
         * REPLACE every public container from a chosen file (catalogue
         * schema; a bare containers.json also imports). Destructive: after
         * the confirm, all current public containers are removed (their
         * cookies/site data cleared natively by CIS.remove) before the file's
         * containers are created and associated. Policy containers stay.
         */
        async importFromFile() {
            try {
                const path = await pickFile(Ci.nsIFilePicker.modeOpen,
                    "containersImportTitle");
                if (!path) return { ok: false, reason: "cancelled" };

                let parsed;
                try {
                    parsed = JSON.parse(await IOUtils.readUTF8(path));
                } catch (e) {
                    return { ok: false, reason: "unreadable-file" };
                }
                const defs = (Array.isArray(parsed) ? parsed : parsed?.containers) || [];
                const valid = defs.filter(d =>
                    d && typeof d.name === "string" && d.name.trim() &&
                    Array.isArray(d.hosts));
                if (!valid.length) return { ok: false, reason: "bad-file" };

                const pressed = Services.prompt.confirmEx(
                    window,
                    msg("containersImportConfirmTitle"),
                    msg("containersImportConfirmMsg", { count: valid.length }),
                    Services.prompt.STD_YES_NO_BUTTONS,
                    null, null, null, null, {}
                );
                if (pressed !== 0) return { ok: false, reason: "cancelled" };

                // Phase 1: remove every public container.
                let removed = 0;
                let removalFailed = 0;
                for (const identity of CIS.getPublicIdentities()) {
                    if (identity.policy) continue;
                    try {
                        if (CIS.remove(identity.userContextId)) removed++;
                        else removalFailed++;
                    } catch (e) {
                        removalFailed++;
                    }
                }

                // Phase 2: rebuild from the file; fresh ids, idempotent hosts.
                let created = 0,
                    added = 0;
                const failed = [];
                for (const def of valid) {
                    try {
                        const identity = CIS.create(def.name.trim(),
                            def.icon || "circle", def.color || "gray");
                        created++;
                        for (const host of def.hosts) {
                            try {
                                CIS.setSiteAssociation(host, identity.userContextId);
                                added++;
                            } catch (e) {
                                failed.push(`${def.name}: ${host}`);
                            }
                        }
                    } catch (e) {
                        failed.push(String(def.name));
                    }
                }

                log(`Import: -${removed} +${created} container(s),` +
                    ` +${added} site(s), ${failed.length} failed,` +
                    ` ${removalFailed} removal(s) refused.`);
                return {
                    ok: true,
                    removed,
                    created,
                    added,
                    failed: failed.length,
                    removalFailed
                };
            } catch (e) {
                log("Import failed:", e);
                return { ok: false, reason: String(e.message || e) };
            }
        },
    };

    window.BaycatContainers = api;
    log("Registered window.BaycatContainers; seed fetch" + (loaded ? " complete." : " pending."));
})();
