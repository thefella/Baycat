// ==UserScript==
// @name           Baycat Tab Resources
// @description    Per-tab memory and CPU readout in the native tab
//                 hover preview panel.
// @author         Conor
// @license        MPL-2.0
// @include        main
// @version        0.1.5
// ==/UserScript==

(() => {
    "use strict";
    if (window.__baycatTabResources) return;
    window.__baycatTabResources = true;

    const TAG = "[Baycat][TabResources]";
    const log = (...a) => { if (window.BaycatDebug?.()) console.log(TAG, ...a); };

    const msg = (key, vars) => {
        const I = window.BaycatI18n;
        if (!I) return key;
        const out = I.format(key, vars);
        if (out === key) {
            if (window.BaycatDebug?.()) {
                console.warn(TAG, "Unresolved i18n key:", key);
            }
        }
        return out;
    };

    const ENABLED_PREF = "baycat.tabResources.enabled";
    const SAMPLE_MS = 3000;

    const doc = window.document;
    const BYTES = 1048576; // per MB
    const GIB = 1073741824;

    const enabled = () => {
        try {
            return Services.prefs.getBoolPref(ENABLED_PREF, false);
        } catch (e) {
            // Wrong-typed pref: treat as disabled rather than throwing in row builds.
            return false;
        }
    };

    // ---------------- sampler ----------------

    const sampler = {
        running: false,
        timer: null,

        /** pid -> { cpuTime: ms-since-start, sampledAt: epoch-ms } */
        prev: new Map(),

        /** pid -> { memory: bytes, cpuPercent: number|null } */
        data: new Map(),

        start() {
            if (this.running) return;
            this.running = true;
            log("Sampler started.");
            this.sample().then(() => {
                if (this.running) this.schedule();
            });
        },

        stop() {
            this.running = false;
            if (this.timer) { clearTimeout(this.timer);
                this.timer = null; }
            this.prev.clear();
            this.data.clear();
            log("Sampler stopped.");
        },

        schedule() {
            this.timer = setTimeout(async () => {
                await this.sample();
                if (this.running) {
                    // Live readout: refresh the row if the preview panel is open.
                    if (panel && panel.state != "closed") updateRow();
                    this.schedule();
                }
            }, SAMPLE_MS);
        },

        async sample() {
            let info;
            try {
                info = await ChromeUtils.requestProcInfo();
            } catch (e) {
                // Process tree may transiently fail during shutdown; next tick retries.
                log("requestProcInfo failed:", e);
                return;
            }

            const now = Date.now();
            const live = new Set();

            for (const child of info.children) {
                live.add(child.pid);

                // requestProcInfo() reports cpuTime in NANOSECONDS on this build
                // (empirically verified; also implied by aboutProcesses.js, which
                // normalises by deltaT * NS_PER_MS). Convert to ms so the
                // wall-clock ratio below yields a true 0-100 percentage.
                const cpuTimeMs = child.cpuTime / 1_000_000;

                const prev = this.prev.get(child.pid);
                let cpuPercent = null;
                if (prev) {
                    const elapsed = now - prev.sampledAt;
                    if (elapsed > 0) {
                        cpuPercent = ((cpuTimeMs - prev.cpuTime) / elapsed) * 100;
                    }
                }
                this.prev.set(child.pid, { cpuTime: cpuTimeMs, sampledAt: now });

                const entry = this.data.get(child.pid);
                if (entry) {
                    entry.memory = child.memory;
                    if (cpuPercent !== null) entry.cpuPercent = cpuPercent;
                } else {
                    this.data.set(child.pid, { memory: child.memory, cpuPercent });
                }
            }

            // Prune dead processes so the maps cannot grow unbounded.
            for (const pid of [...this.prev.keys()]) {
                if (!live.has(pid)) {
                    this.prev.delete(pid);
                    this.data.delete(pid);
                }
            }
        },

        snapshotFor(pids) {
            const out = [];
            for (const pid of pids) {
                const entry = this.data.get(pid);
                if (entry) out.push(entry);
            }
            return out;
        },
    };

    // ---------------- preview row ----------------

    const panel = doc.getElementById("tab-preview-panel");

    let row = null;

    const ensureRow = () => {
        if (row && row.isConnected) return row;

        row = doc.createElement("div");
        row.className = "tab-preview-resources";

        // Anchor point: right after the native pid/activeness debug row;
        // fall back to the end of the text container if that row ever moves.
        const host = panel?.querySelector(".tab-preview-text-container");
        const after = host?.querySelector(".tab-preview-pid-activeness");
        if (!host) {
            row = null;
            return null;
        }
        if (after) host.insertBefore(row, after.nextSibling);
        else host.appendChild(row);

        row.setAttribute("hidden", "");
        return row;
    };

    const hideRow = () => {
        if (row) row.setAttribute("hidden", "");
    };

    const fmt1 = new Intl.NumberFormat(undefined, { maximumFractionDigits: 1 });
    const fmt0 = new Intl.NumberFormat(undefined, { maximumFractionDigits: 0 });

    const formatMemory = bytes => {
        if (bytes >= GIB) {
            return `${fmt1.format(bytes / GIB)} GB`;
        }
        return `${fmt0.format(bytes / BYTES)} MB`;
    };

    const updateRow = () => {
        if (!ensureRow()) return;

        // Re-derive the hovered tab from the popup anchor every update.
        // Rapid hover-swipes can briefly leave the anchor stale relative to
        // the panel's own title; accepted design decision (recorded).
        const anchor = panel?.anchorNode;
        if (
            !anchor ||
            anchor.localName !== "tab" ||
            !doc.getElementById("tabbrowser-tabs")?.contains(anchor)
        ) {
            hideRow();
            return;
        }

        let pids;
        try {
            pids = window.gBrowser.getTabPids(anchor);
        } catch (e) {
            hideRow();
            return;
        }
        if (!pids || !pids.length) {
            hideRow(); // unloaded/discarded tab - no process to report on
            return;
        }

        const entries = sampler.snapshotFor(pids);
        if (!entries.length || entries.some(e => e.cpuPercent === null)) {
            // Nothing sampled yet, or CPU still awaiting a second sample pair.
            row.textContent = msg("tabResourcesMeasuring");
            row.removeAttribute("hidden");
            return;
        }

        let memoryBytes = 0;
        let cpuPercent = 0;
        for (const e of entries) {
            memoryBytes += e.memory;
            cpuPercent += e.cpuPercent;
        }

        // Clamped to the 0-100 range: summed threads can exceed wall clock,
        // but the readout presents a single-core-normalised percentage.
        cpuPercent = Math.min(100, Math.max(0, cpuPercent));

        row.textContent =
            `- RAM: ${formatMemory(memoryBytes)} • CPU: ${fmt1.format(cpuPercent)}%`;
        row.removeAttribute("hidden");
    };

    const onPreviewUpdated = () => {
        if (!enabled()) return;
        updateRow();
    };

    // ---------------- pref lifecycle ----------------

    const start = () => {
        panel?.addEventListener("TabPreviewUpdated", onPreviewUpdated);
        sampler.start();
    };

    const stop = () => {
        panel?.removeEventListener("TabPreviewUpdated", onPreviewUpdated);
        sampler.stop();
        hideRow();
    };

    const onEnabledChange = () => {
        if (enabled()) start();
        else stop();
    };

    // ---------------- boot ----------------

    const boot = () => {
        Services.prefs.addObserver(ENABLED_PREF, onEnabledChange);
        if (enabled()) start();
        // Strong-ref pref observer: unregistered explicitly on window close.
        window.addEventListener("unload", () => {
            Services.prefs.removeObserver(ENABLED_PREF, onEnabledChange);
        }, { once: true });
        log("Ready. Enabled:", enabled());
    };

    if (window.BaycatI18n?.ready &&
        typeof window.BaycatI18n.ready.then === "function") {
        window.BaycatI18n.ready.then(boot, boot);
    } else {
        boot();
    }
})();
