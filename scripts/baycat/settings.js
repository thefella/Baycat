// ==UserScript==
// @name           Baycat Settings Pane
// @description    Adds a "Baycat" pane to about:preferences hosting the
//                 suite's prefs Registers through the page's
//                 own SettingPaneManager/SettingGroupManager,
//                 populates native moz-card/moz-fieldset rows from
//                 BaycatI18n, and installs a nav button in the rail.
//                 See CHANGELOG.md for history and rationale.
// @author         Conor
// @license        MPL-2.0
// @include        main
// @version        0.7.1
// ==/UserScript==

(() => {
    "use strict";
    if (window.__baycatSettings) return;
    window.__baycatSettings = true;

    const TAG = "[Baycat][Settings]";
    const log = (...a) => { if (window.BaycatDebug?.()) console.log(TAG, ...a); };

    const PANE_ID = "paneBaycat"; // SettingPaneManager id
    const GROUP_ID = "baycatContent"; // minimal hidden group
    const CATEGORY = "paneBaycat"; // internal name (register_module key)
    const NAV_ID = "category-baycat";
    const BASE_URL = "chrome://userscripts/content/baycat/";
    const HTML_NS = "http://www.w3.org/1999/xhtml";

    const WAIT_MS = 250;
    const WAIT_MAX = 20;
    const DL_DELAY = 400;

    const STOCK_PREF = "baycat.sidePanel.stockPanels";
    const TABRES_PREF = "baycat.tabResources.enabled";
    const HISTORY_PREF = "baycat.history.retention";
    const SWITCH_NAV_PREF = "privacy.containers.switchDuringNavigation.enabled";
    const DYNAMIC_PREF = "baycat.sidePanel.quickPanel";
    const FINDBAR_PREF = "baycat.findbar.top";
    const HIDE_ATTENTION_PREF = "baycat.hideTabAttention";
    const KEYS_PREF = "baycat.keys.enabled";
    const CHORD_PREF = "baycat.workspaces.shortcutModifiers";

    const STOCK_IDS = [
        { id: "bookmarks", labelKey: "stockPanelBookmarks" },
        { id: "history", labelKey: "stockPanelHistory" },
        { id: "downloads", labelKey: "stockPanelDownloads" },
        { id: "syncedtabs", labelKey: "stockPanelSyncedTabs" },
        { id: "opentabs", labelKey: "stockPanelOpenTabs" },
    ];
    const STOCK_DEFAULTS = ["bookmarks", "history", "downloads"];

    const SECTIONS = [
        { id: "workspaces", labelKey: "settingsSectionWorkspaces" },
        { id: "sidePanel", labelKey: "settingsSectionSidePanel" },
        { id: "keyboardShortcuts", labelKey: "settingsSectionKeyboardShortcuts" },
        { id: "tabs", labelKey: "settingsSectionTabs" },
        { id: "privacy", labelKey: "settingsSectionPrivacy" },
        { id: "appearance", labelKey: "settingsSectionAppearance" },
        { id: "history", labelKey: "settingsSectionHistory" },
    ];

    const PREFS = [{
            section: "sidePanel",
            kind: "bool",
            pref: "baycat.sidePanel.enabled",
            def: true,
            labelKey: "sidePanelEnabledLabel",
            descKey: "sidePanelEnabledDesc"
        },
        {
            section: "sidePanel",
            kind: "select-string",
            pref: "baycat.sidePanel.side",
            def: "start",
            labelKey: "sidePanelSideLabel",
            options: [
                { value: "start", labelKey: "sidePanelSideStart" },
                { value: "end", labelKey: "sidePanelSideEnd" },
            ]
        },
        {
            section: "sidePanel",
            kind: "number",
            pref: "baycat.sidePanel.defaultWidth",
            def: 340,
            labelKey: "sidePanelDefaultWidthLabel",
            descKey: "sidePanelDefaultWidthDesc"
        },
        {
            section: "sidePanel",
            kind: "bool",
            pref: "baycat.sidePanel.float",
            def: false,
            labelKey: "sidePanelFloatOverPage"
        },
        {
            section: "sidePanel",
            kind: "bool",
            pref: DYNAMIC_PREF,
            def: true,
            labelKey: "quickPanelLabel",
            descKey: "quickPanelDesc"
        },
        {
            section: "sidePanel",
            kind: "bool",
            pref: "baycat.sidePanel.quickNotes",
            def: true,
            labelKey: "quickNotesTitle",
            descKey: "quickNotesDesc"
        },
        {
            section: "keyboardShortcuts",
            kind: "bool",
            pref: KEYS_PREF,
            def: true,
            labelKey: "keysEnabledLabel",
            descKey: "keysEnabledDesc"
        },
        {
            section: "keyboardShortcuts",
            kind: "chord",
            pref: CHORD_PREF,
            def: "alt+shift",
            labelKey: "shortcutModifiersLabel",
            descKey: "shortcutModifiersDesc"
        },
        {
            section: "workspaces",
            kind: "bool",
            pref: "baycat.workspaces.enabled",
            def: true,
            labelKey: "workspacesEnabledLabel",
            descKey: "workspacesEnabledDesc"
        },
        {
            section: "tabs",
            kind: "bool",
            pref: TABRES_PREF,
            def: true,
            labelKey: "tabResourcesLabel",
            descKey: "tabResourcesDesc"
        },
        {
            section: "privacy",
            kind: "bool",
            pref: "baycat.privacy.blockSigninPrompts",
            def: true,
            labelKey: "blockSigninPromptsLabel",
            descKey: "blockSigninPromptsDesc"
        },
        {
            section: "privacy",
            kind: "bool",
            pref: "baycat.privacy.limitFonts",
            def: false,
            labelKey: "limitFontsLabel",
            descKey: "limitFontsDesc"
        },
        {
            section: "appearance",
            kind: "bool",
            pref: FINDBAR_PREF,
            def: false,
            labelKey: "findbarTopLabel",
            descKey: "findbarTopDesc"
        },
        {
            section: "appearance",
            kind: "bool",
            pref: HIDE_ATTENTION_PREF,
            def: false,
            labelKey: "hideTabAttentionLabel",
            descKey: "hideTabAttentionDesc"
        },
        {
            section: "history",
            kind: "int",
            pref: HISTORY_PREF,
            def: -1,
            labelKey: "historyRetentionLabel",
            descKey: "historyRetentionDesc",
            options: [
                { value: 0, labelKey: "historyOptionSessionOnly" },
                { value: 1, labelKey: "historyOptionOneDay" },
                { value: 7, labelKey: "historyOptionOneWeek" },
                { value: 30, labelKey: "historyOptionOneMonth" },
                { value: 91, labelKey: "historyOptionThreeMonths" },
                { value: 183, labelKey: "historyOptionSixMonths" },
                { value: 365, labelKey: "historyOptionOneYear" },
                { value: -1, labelKey: "historyOptionForever" },
            ]
        },
    ];

    // ---------------- backup card helpers ----------------
    // Suite globals live on THIS window (the loader's browser window).
    // win.opener is null when prefs opens as a tab - never rely on it.

    const BACKUP_PREF_READ = "baycat.workspaceBackup";
    const SYNC_HINT_PREF = "services.sync.prefs.sync.baycat.workspaceBackup";
    const PANEL_BACKUP_PREF_READ = "baycat.panelBackup";
    const PANEL_SYNC_HINT_PREF = "services.sync.prefs.sync.baycat.panelBackup";

    const backupExists = () => {
        try {
            return !!Services.prefs.getStringPref(BACKUP_PREF_READ, "");
        } catch (e) {
            return false;
        }
    };

    const readBackupMeta = () => {
        try {
            const parsed = JSON.parse(
                Services.prefs.getStringPref(BACKUP_PREF_READ, ""));
            return parsed && typeof parsed === "object" ? parsed : null;
        } catch (e) {
            return null;
        }
    };

    const panelBackupExists = () => {
        try {
            return !!Services.prefs.getStringPref(PANEL_BACKUP_PREF_READ, "");
        } catch (e) {
            return false;
        }
    };

    const readPanelBackupMeta = () => {
        try {
            const parsed = JSON.parse(
                Services.prefs.getStringPref(PANEL_BACKUP_PREF_READ, ""));
            return parsed && typeof parsed === "object" ? parsed : null;
        } catch (e) {
            return null;
        }
    };

    const fmtBackupTs = iso => {
        try {
            const d = new Date(iso);
            if (isNaN(d)) return iso;
            return d.toLocaleString(undefined, {
                day: "numeric",
                month: "short",
                year: "numeric",
                hour: "2-digit",
                minute: "2-digit",
                second: "2-digit",
            });
        } catch (e) {
            return iso;
        }
    };

    const getBackupApi = win => window.BaycatBackup || null;

    // Mozilla's control-center wrench, embedded verbatim. Its only
    // styling is fill="context-fill": the consuming surface's
    // -moz-context-properties grant paints it, so it themes like stock
    // icons. Never add literal fill/stroke inside an SVG used this way.
    const ICON =
        "data:image/svg+xml;charset=utf-8," + encodeURIComponent(
            '<svg width="16" height="16" viewBox="0 0 16 16" ' +
            'xmlns="http://www.w3.org/2000/svg" fill="context-fill">' +
            '<path d="M6.52466 2.6251C7.97496 1.1748 10.0249 0.697104 11.8713 ' +
            '1.18564L12.2375 1.296L12.3635 1.34873C12.96 1.64566 13.05 2.44643 ' +
            '12.6038 2.89268L12.6028 2.8917L10.9055 4.59092C10.4904 5.00603 ' +
            '10.4904 5.68069 10.9055 6.0958C11.3206 6.51068 11.9944 6.51065 ' +
            '12.4094 6.0958L14.1077 4.39658C14.554 3.95026 15.3548 4.03993 ' +
            '15.6516 4.63682L15.7043 4.76279L15.8147 5.129C16.3022 6.97522 ' +
            '15.8244 9.0254 14.3752 10.4757V10.4767C12.9836 11.8682 11.039 ' +
            '12.3604 9.25317 11.9669L6.00708 15.1993C4.93253 16.2684 3.19426 ' +
            '16.2685 2.12231 15.1954L1.80493 14.8771C0.79945 13.8716 0.734928 ' +
            '12.2812 1.61255 11.2013L1.80102 10.9923L5.03247 7.74522C4.64051 ' +
            '5.96034 5.13337 4.01655 6.52466 2.6251ZM10.8518 2.52256C9.68435 ' +
            '2.40561 8.47847 2.79237 7.5852 3.68564C6.48664 4.78438 6.15208 ' +
            '6.35843 6.58227 7.75107C6.6642 8.01619 6.59342 8.30537 6.3977 ' +
            '8.50205L2.86352 12.0509C2.37747 12.5388 2.37796 13.329 2.86548 ' +
            '13.8165L3.18286 14.1349H3.18384C3.66991 14.6215 4.46008 14.6227 ' +
            '4.94946 14.1358L8.49829 10.6036L8.57544 10.5362C8.76625 10.3923 ' +
            '9.01701 10.3461 9.24926 10.4181C10.6414 10.8491 12.2157 10.515 ' +
            '13.3147 9.41611C14.2072 8.52296 14.5932 7.31636 14.4768 ' +
            '6.14854L13.4709 7.15635H13.47C12.4691 8.15698 10.8458 8.15701 ' +
            '9.84497 7.15635C8.84407 6.15546 8.84407 4.53126 9.84497 ' +
            '3.53037L10.8518 2.52256Z"/></svg>');

    // Card heading icons: reused from Firefox's own panes (in-tree
    // verified), riding chrome:// URLs so they theme like stock icons.
    const CARD_ICONS = {
        sidePanel: "chrome://browser/skin/sidebar-expanded.svg",
        keyboardShortcuts: "chrome://browser/skin/preferences/category-accessibility.svg",
        tabs: "chrome://browser/skin/tabs.svg",
        privacy: "chrome://browser/skin/preferences/category-privacy-security.svg",
        appearance: "chrome://global/skin/icons/eye.svg",
        history: "chrome://browser/skin/history.svg",
        workspaces: "chrome://browser/skin/grid-sparkle.svg",
        backup: "chrome://global/skin/icons/reload.svg",
        containers: "chrome://browser/skin/controlcenter/tracking-protection.svg",
        containersTransfer: "chrome://browser/skin/controlcenter/tracking-protection.svg",
        searchEngines: "chrome://browser/skin/preferences/category-search.svg",
    };

    // ---------------- i18n ----------------

    // The prefs document has no BaycatI18n: subload i18n.js into its
    // window. On failure msg() returns raw keys - visible, not silent.
    const ensureI18n = async win => {
        try {
            Services.scriptloader.loadSubScript(BASE_URL + "i18n.js", win);
        } catch (e) {
            log("i18n.js subload failed; keys will show raw.", e);
        }
        const I = win.BaycatI18n;
        if (I?.ready && typeof I.ready.then === "function") {
            try { await I.ready; } catch (e) {}
        }
        return (key, vars) => (I ? I.format(key, vars) : key);
    };

    // ---------------- pref access ----------------

    // Effective-value read: with no USER value the pref may still carry a
    // DEFAULT (cfg defaultPref or stock) - read it rather than trusting a
    // mirror of it. `def` remains only as the last-resort fallback for a
    // pref with no default anywhere. Mirrors the v0.5.1 switchDuringNavigation
    // lesson, applied generally.
    const getVal = (name, def, kind) => {
        const b = Services.prefs;
        if (kind === "int" || kind === "number") return b.getIntPref(name, def);
        if (kind === "select-string") return b.getStringPref(name, def);
        return b.getBoolPref(name, def);
    };

    const setVal = (name, val, kind) => {
        if (kind === "int" || kind === "number") Services.prefs.setIntPref(name, val);
        else if (kind === "select-string")
            Services.prefs.setStringPref(name, val);
        else Services.prefs.setBoolPref(name, val);
    };

    // ---------------- stock panel CSV ----------------

    // The CSV pref stores a full ordered list; the default set is stored
    // as an absent/empty pref (defaults semantics stay with the pref
    // reader in side-panel-manager.js).
    const stockList = () => {
        let raw = "";
        try { raw = Services.prefs.getStringPref(STOCK_PREF, ""); }
        catch (e) { return [...STOCK_DEFAULTS]; }
        const s = raw.trim();
        if (!s) return [...STOCK_DEFAULTS];
        if (s.startsWith("[")) {
            try {
                const arr = JSON.parse(s);
                if (!Array.isArray(arr)) return [...STOCK_DEFAULTS];
                return arr.filter(o => o && typeof o.id === "string" &&
                    o.visible !== false).map(o => o.id);
            } catch (e) { return [...STOCK_DEFAULTS]; }
        }
        const ids = s.split(",").map(x => x.trim()).filter(Boolean);
        if (ids.includes("__none__")) return [];
        return ids;
    };

    const writeStockList = ids => {
        const next = STOCK_IDS.map(s => s.id).filter(id => ids.includes(id));
        let existing = [];
        try {
            const raw = Services.prefs.getStringPref(STOCK_PREF, "").trim();
            if (raw.startsWith("[")) existing = JSON.parse(raw);
        } catch (e) {}
        if (!Array.isArray(existing)) existing = [];
        const merged = STOCK_IDS.map(e => {
            const old = existing.find(x => x && x.id === e.id);
            const o = { id: e.id, visible: next.includes(e.id) };
            if (old && Number.isFinite(old.width)) o.width = old.width;
            return o;
        });
        Services.prefs.setStringPref(STOCK_PREF, JSON.stringify(merged));
        log(STOCK_PREF, "->", next.join(",") || "(none)");
    };

    // ---------------- shortcut chord ----------------

    const IS_MAC = Services.appinfo.OS === "Darwin";

    const CHORD_ALIASES = { opt: "alt", option: "alt", command: "cmd", control: "ctrl" };
    const CHORD_TOKENS = ["alt", "shift", "ctrl", "cmd"];
    const CHORD_ORDER = ["ctrl", "alt", "shift", "cmd"];

    const chordNormalise = raw => {
        const toks = String(raw || "").toLowerCase().split("+")
            .map(s => CHORD_ALIASES[s.trim()] || s.trim())
            .filter(m => CHORD_TOKENS.includes(m));
        return toks.length ? toks : ["alt", "shift"];
    };

    const chordRead = () => chordNormalise(
        Services.prefs.getStringPref(CHORD_PREF, "alt+shift"));

    const chordWrite = tokens => {
        const ordered = CHORD_ORDER.filter(m => tokens.includes(m));
        Services.prefs.setStringPref(CHORD_PREF, ordered.join("+"));
        log(CHORD_PREF, "->", ordered.join("+"));
    };

    // Values are canonical token lists; labels are joined here from the
    // per-platform modifier words so the pack only carries the words.
    const CHORD_OPTIONS = [
        { value: "alt+shift" },
        { value: "ctrl+alt" },
        { value: "ctrl+shift" },
        { value: "cmd+shift", macOnly: true },
        { value: "alt", macOnly: true },
        { value: "ctrl", macOnly: true },
    ];

    const chordKey = value => String(value || "").toLowerCase().split("+")
        .map(s => CHORD_ALIASES[s.trim()] || s.trim())
        .filter(m => CHORD_TOKENS.includes(m)).sort().join("+");

    const chordModName = (m, msg) => {
        if (m === "alt") return msg(IS_MAC ? "chordModAltMac" : "chordModAltOther");
        if (m === "cmd") return msg("chordModCmd");
        if (m === "ctrl") return msg("chordModCtrl");
        return msg("chordModShift");
    };

    const chordLabel = (value, msg) =>
        CHORD_ORDER.filter(m => value.split("+").includes(m))
            .map(m => chordModName(m, msg)).join(" + ");

    // ---------------- row builders ----------------

    const buildCheckboxRow = (doc, item, msg) => {
        const sc = doc.createElementNS(HTML_NS, "setting-control");

        const cb = doc.createElementNS(HTML_NS, "moz-checkbox");
        cb.setAttribute("data-baycat-pref", item.pref);
        cb.setAttribute("label", msg(item.labelKey));
        cb.checked = getVal(item.pref, item.def, item.kind);

        if (item.descKey) {
            const d = doc.createElementNS(HTML_NS, "div");
            d.slot = "description";
            d.className = "description text-deemphasized";
            d.textContent = msg(item.descKey);
            cb.appendChild(d);
        }

        // moz-controls may deliver both change and command; the duplicate
        // write is the same value, so it's harmless.
        const onToggle = () => {
            setVal(item.pref, cb.checked, item.kind);
            if (item.pref === KEYS_PREF) {
                const sel = doc.querySelector("[data-baycat-chord]");
                if (sel) sel.disabled = !cb.checked;
            }
        };
        cb.addEventListener("change", onToggle);
        cb.addEventListener("command", onToggle);

        sc.appendChild(cb);
        return sc;
    };

    const buildNumberRow = (doc, item, msg) => {
        const NUM_MIN = 200;
        const NUM_MAX = 800;
        const sc = doc.createElementNS(HTML_NS, "setting-control");

        const inp = doc.createElementNS(HTML_NS, "moz-input-number");
        inp.setAttribute("data-baycat-pref", item.pref);
        inp.setAttribute("label", msg(item.labelKey));
        inp.style.setProperty("--input-text-max-width", "var(--select-max-width, 20rem)");
        inp.value = String(getVal(item.pref, item.def, item.kind));

        if (item.descKey) {
            const d = doc.createElementNS(HTML_NS, "div");
            d.slot = "description";
            d.className = "description text-deemphasized";
            d.textContent = msg(item.descKey);
            inp.appendChild(d);
        }

        inp.addEventListener("change", () => {
            const num = parseInt(inp.value, 10);
            if (Number.isNaN(num)) return;
            const clamped = Math.min(NUM_MAX, Math.max(NUM_MIN, num));
            if (clamped === getVal(item.pref, item.def, item.kind)) return;
            setVal(item.pref, clamped, item.kind);
            log(item.pref, "->", clamped);
        });

        sc.appendChild(inp);
        return sc;
    };

    const buildSelectRow = (doc, item, msg) => {
        const sel = doc.createElementNS(HTML_NS, "moz-select");
        sel.setAttribute("data-baycat-pref", item.pref);
        sel.setAttribute("label", msg(item.labelKey));

        for (const opt of item.options || []) {
            const o = doc.createElementNS(HTML_NS, "moz-option");
            o.setAttribute("label", msg(opt.labelKey));
            o.value = String(opt.value);
            sel.appendChild(o);
        }

        if (item.descKey) {
            const d = doc.createElementNS(HTML_NS, "div");
            d.slot = "description";
            d.className = "description text-deemphasized";
            d.textContent = msg(item.descKey);
            sel.appendChild(d);
        }

        sel.value = String(getVal(item.pref, item.def, item.kind));

        sel.addEventListener("change", () => {
            const current = String(getVal(item.pref, item.def, item.kind));
            if (sel.value === current) return; // no-op write guard

            if (item.kind === "int") {
                const num = parseInt(sel.value, 10);
                if (Number.isNaN(num)) return;
                // History re-anchors its session cutoff on ANY pref write:
                // only genuine value changes may reach the pref.
                setVal(item.pref, num, item.kind);
            } else {
                setVal(item.pref, sel.value, item.kind);
            }
            log(item.pref, "->", sel.value);
        });

        return sel;
    };

    const buildChordSelect = (doc, item, msg) => {
        const sel = doc.createElementNS(HTML_NS, "moz-select");
        sel.setAttribute("data-baycat-pref", item.pref);
        sel.setAttribute("data-baycat-chord", "true");
        sel.setAttribute("label", msg(item.labelKey));

        for (const opt of CHORD_OPTIONS) {
            if (opt.macOnly && !IS_MAC) continue;
            const o = doc.createElementNS(HTML_NS, "moz-option");
            o.setAttribute("label", chordLabel(opt.value, msg));
            o.value = chordKey(opt.value);
            sel.appendChild(o);
        }

        const stored = chordRead();
        const key = chordKey(stored.join("+"));
        const listed = CHORD_OPTIONS.some(o => (!o.macOnly || IS_MAC) &&
            chordKey(o.value) === key);
        // Stored chord outside the list (hand-edited or platform-hidden):
        // show it as-is rather than snapping the select to a neighbour.
        if (!listed) {
            const o = doc.createElementNS(HTML_NS, "moz-option");
            o.setAttribute("label", chordLabel(stored.join("+"), msg));
            o.value = key;
            sel.insertBefore(o, sel.firstChild);
        }
        // Assign after the element has upgraded and read its option nodes;
        // a pre-upgrade value is not matched by moz-select's willUpdate.
        sel.updateComplete?.then(() => { sel.value = key; });
        Promise.resolve().then(() => { sel.value = key; });

        if (item.descKey) {
            const d = doc.createElementNS(HTML_NS, "div");
            d.slot = "description";
            d.className = "description text-deemphasized";
            d.textContent = msg(item.descKey);
            sel.appendChild(d);
        }

        sel.addEventListener("change", () => {
            const next = chordKey(sel.value);
            if (!next || next === chordKey(chordRead().join("+"))) return; // no-op write guard
            chordWrite(next.split("+"));
        });

        return sel;
    };

    const buildRow = (doc, item, msg) => {
        if (item.kind === "chord") return buildChordSelect(doc, item, msg);
        if (item.kind === "number") return buildNumberRow(doc, item, msg);
        return (item.kind === "int" || item.kind === "select-string") ?
            buildSelectRow(doc, item, msg) :
            buildCheckboxRow(doc, item, msg);
    };

    const buildStockRows = (doc, msg) => {
        const frag = doc.createDocumentFragment();
        const current = stockList();

        for (const entry of STOCK_IDS) {
            const sc = doc.createElementNS(HTML_NS, "setting-control");

            const cb = doc.createElementNS(HTML_NS, "moz-checkbox");
            cb.setAttribute("data-baycat-stock", entry.id);
            cb.setAttribute("label", msg(entry.labelKey));
            cb.checked = current.includes(entry.id);

            cb.addEventListener("change", () => {
                const ids = stockList();
                if (cb.checked === ids.includes(entry.id)) return; // no-op write guard
                writeStockList(cb.checked ?
                    [...ids, entry.id] :
                    ids.filter(x => x !== entry.id));
            });

            sc.appendChild(cb);
            frag.appendChild(sc);
        }
        return frag;
    };

    // ---------------- backup card ----------------

    // Action card per the firefoxLabs.mjs idiom: createElement +
    // attributes + addEventListener + append. moz-button is the stock
    // vocabulary (translations.js uses it the same way); the sync toggle
    // is the same moz-checkbox pattern as every pref row in the pane.
    const buildBackupCard = (doc, win, msg) => {
        const BWB = getBackupApi(win);

        const card = doc.createElementNS(HTML_NS, "moz-card");
        const fieldset = doc.createElementNS(HTML_NS, "moz-fieldset");
        fieldset.label = msg("settingsSectionBackup");
        fieldset.headingLevel = 3;
        fieldset.iconSrc = CARD_ICONS.backup;

        // Static intro description - never overwritten.
        const intro = doc.createElementNS(HTML_NS, "div");
        intro.className = "description-deemphasized";
        intro.textContent = msg("backupIntro");
        fieldset.appendChild(intro);

        // Workspaces section. ------------------------------
        const wsFieldset = doc.createElementNS(HTML_NS, "moz-fieldset");
        wsFieldset.label = msg("backupWorkspacesSection");
        wsFieldset.headingLevel = 4;
        fieldset.appendChild(wsFieldset);

        const wsStatus = doc.createElementNS(HTML_NS, "div");
        wsStatus.id = "baycat-backup-status";
        wsStatus.className = "description text-deemphasized";
        const meta = readBackupMeta();
        wsStatus.textContent = meta?.ts ?
            msg("backupStatusLast", { time: fmtBackupTs(meta.ts) }) :
            msg("backupStatusNone");
        wsFieldset.appendChild(wsStatus);

        const wsRow = doc.createElementNS(HTML_NS, "div");

        const backupBtn = doc.createElementNS(HTML_NS, "moz-button");
        backupBtn.id = "baycat-backup-button";
        backupBtn.setAttribute("label", msg("backupButtonLabel"));
        backupBtn.addEventListener("click", async () => {
            const api = getBackupApi(win);
            if (!api) {
                wsStatus.textContent = msg("backupStatusFailed", {
                    reason: "backup.js not loaded"
                });
                return;
            }
            const res = await api.backup();
            wsStatus.textContent = res?.ok ?
                msg("backupStatusSaved", {
                    workspaces: res.workspaces,
                    pins: res.pins
                }) :
                msg("backupStatusFailed", { reason: res?.reason || "?" });
        });
        wsRow.appendChild(backupBtn);
        wsRow.appendChild(doc.createTextNode(" "));

        const restoreBtn = doc.createElementNS(HTML_NS, "moz-button");
        restoreBtn.id = "baycat-restore-button";
        restoreBtn.setAttribute("label", msg("restoreButtonLabel"));
        restoreBtn.disabled = !backupExists() || !BWB;
        restoreBtn.addEventListener("click", async () => {
            const api = getBackupApi(win);
            if (!api) {
                wsStatus.textContent = msg("restoreStatusFailed", {
                    reason: "backup.js not loaded"
                });
                return;
            }
            const res = await api.restore();
            if (res?.reason === "cancelled") return;
            if (res?.ok) {
                wsStatus.textContent = msg("restoreStatusDone", {
                    workspaces: res.workspacesTotal,
                    pins: res.rePinned,
                    closed: res.closed
                });
            } else {
                wsStatus.textContent = msg("restoreStatusFailed", {
                    reason: res?.reason || "?"
                });
            }
        });
        wsRow.appendChild(restoreBtn);
        wsFieldset.appendChild(wsRow);

        const syncSc = doc.createElementNS(HTML_NS, "setting-control");
        const syncCb = doc.createElementNS(HTML_NS, "moz-checkbox");
        syncCb.setAttribute("data-baycat-sync-pref", SYNC_HINT_PREF);
        syncCb.setAttribute("label", msg("backupSyncLabel"));

        const syncDesc = doc.createElementNS(HTML_NS, "div");
        syncDesc.slot = "description";
        syncDesc.className = "description text-deemphasized";
        syncDesc.textContent = msg("backupSyncDesc");
        syncCb.appendChild(syncDesc);

        syncCb.checked = Services.prefs.getBoolPref(SYNC_HINT_PREF, false);
        syncCb.disabled = !backupExists();

        const onSyncToggle = () =>
            Services.prefs.setBoolPref(SYNC_HINT_PREF, syncCb.checked);
        syncCb.addEventListener("change", onSyncToggle);
        syncCb.addEventListener("command", onSyncToggle);

        syncSc.appendChild(syncCb);
        wsFieldset.appendChild(syncSc);

        // Web panels section. ------------------------------
        const pFieldset = doc.createElementNS(HTML_NS, "moz-fieldset");
        pFieldset.label = msg("backupPanelsSection");
        pFieldset.headingLevel = 4;
        fieldset.appendChild(pFieldset);

        const pStatus = doc.createElementNS(HTML_NS, "div");
        pStatus.id = "baycat-panelbackup-status";
        pStatus.className = "description text-deemphasized";
        const pMeta = readPanelBackupMeta();
        pStatus.textContent = pMeta?.ts ?
            msg("backupStatusLast", { time: fmtBackupTs(pMeta.ts) }) :
            msg("backupStatusNone");
        pFieldset.appendChild(pStatus);

        const pRow = doc.createElementNS(HTML_NS, "div");

        const pBackupBtn = doc.createElementNS(HTML_NS, "moz-button");
        pBackupBtn.id = "baycat-panelbackup-button";
        pBackupBtn.setAttribute("label", msg("backupPanelsButtonLabel"));
        pBackupBtn.addEventListener("click", async () => {
            const api = getBackupApi(win);
            if (!api) {
                pStatus.textContent = msg("backupStatusFailed", {
                    reason: "backup.js not loaded"
                });
                return;
            }
            const res = await api.panelBackup();
            pStatus.textContent = res?.ok ?
                msg("backupPanelsSaved", { panels: res.panels }) :
                msg("backupStatusFailed", { reason: res?.reason || "?" });
        });
        pRow.appendChild(pBackupBtn);
        pRow.appendChild(doc.createTextNode(" "));

        const pRestoreBtn = doc.createElementNS(HTML_NS, "moz-button");
        pRestoreBtn.id = "baycat-panelrestore-button";
        pRestoreBtn.setAttribute("label", msg("restoreButtonLabel"));
        pRestoreBtn.disabled = !panelBackupExists() || !BWB;
        pRestoreBtn.addEventListener("click", async () => {
            const api = getBackupApi(win);
            if (!api) {
                pStatus.textContent = msg("restoreStatusFailed", {
                    reason: "backup.js not loaded"
                });
                return;
            }
            const res = await api.panelRestore();
            if (res?.reason === "cancelled") return;
            pStatus.textContent = res?.ok ?
                msg("restorePanelsDone", { panels: res.panels }) :
                msg("restoreStatusFailed", { reason: res?.reason || "?" });
        });
        pRow.appendChild(pRestoreBtn);
        pFieldset.appendChild(pRow);

        const pSyncSc = doc.createElementNS(HTML_NS, "setting-control");
        const pSyncCb = doc.createElementNS(HTML_NS, "moz-checkbox");
        pSyncCb.setAttribute("data-baycat-panel-sync-pref", PANEL_SYNC_HINT_PREF);
        pSyncCb.setAttribute("label", msg("backupSyncLabel"));

        const pSyncDesc = doc.createElementNS(HTML_NS, "div");
        pSyncDesc.slot = "description";
        pSyncDesc.className = "description text-deemphasized";
        pSyncDesc.textContent = msg("backupSyncDesc");
        pSyncCb.appendChild(pSyncDesc);

        pSyncCb.checked = Services.prefs.getBoolPref(PANEL_SYNC_HINT_PREF, false);
        pSyncCb.disabled = !panelBackupExists();

        const onPSyncToggle = () =>
            Services.prefs.setBoolPref(PANEL_SYNC_HINT_PREF, pSyncCb.checked);
        pSyncCb.addEventListener("change", onPSyncToggle);
        pSyncCb.addEventListener("command", onPSyncToggle);

        pSyncSc.appendChild(pSyncCb);
        pFieldset.appendChild(pSyncSc);

        card.appendChild(fieldset);
        return card;
    };

    // ---------------- containers card ----------------

    // Suite globals live on THIS window (the loader's browser window).
    // win.opener is null when prefs opens as a tab - never rely on it.
    const buildContainersCard = (doc, win, msg) => {
        const BC = window.BaycatContainers || null;

        const card = doc.createElementNS(HTML_NS, "moz-card");
        const fieldset = doc.createElementNS(HTML_NS, "moz-fieldset");
        fieldset.label = msg("containersSection");
        fieldset.headingLevel = 3;
        fieldset.iconSrc = CARD_ICONS.containers;

        // Static intro description - never overwritten.
        const intro = doc.createElementNS(HTML_NS, "div");
        intro.className = "description-deemphasized";
        intro.textContent = msg("containersIntro");
        fieldset.appendChild(intro);

        // Native enforcement toggle: the master switch for in-navigation
        // container switching AND the native site-association UI card.
        // Reads the EFFECTIVE value (cfg defaultPref or stock dark alike);
        // writes the user pref, leaving the default owned by the cfg.
        const switchSc = doc.createElementNS(HTML_NS, "setting-control");
        const switchCb = doc.createElementNS(HTML_NS, "moz-checkbox");
        switchCb.setAttribute("data-baycat-container-switch", SWITCH_NAV_PREF);
        switchCb.setAttribute("label", msg("containersSwitchLabel"));

        const switchDesc = doc.createElementNS(HTML_NS, "div");
        switchDesc.slot = "description";
        switchDesc.className = "description text-deemphasized";
        switchDesc.textContent = msg("containersSwitchDesc");
        switchCb.appendChild(switchDesc);

        switchCb.checked = Services.prefs.getBoolPref(SWITCH_NAV_PREF, false);

        const onSwitchToggle = () =>
            Services.prefs.setBoolPref(SWITCH_NAV_PREF, switchCb.checked);
        switchCb.addEventListener("change", onSwitchToggle);
        switchCb.addEventListener("command", onSwitchToggle);

        switchSc.appendChild(switchCb);
        fieldset.appendChild(switchSc);

        // Transient feedback line - the only element clicks write to.
        const status = doc.createElementNS(HTML_NS, "div");
        status.id = "baycat-containers-status";
        status.className = "description text-deemphasized";

        const describeResult = res => {
            if (!res.ok) {
                return msg("containersStatusFailed", {
                    name: res.name,
                    reason: res.reason || "?"
                });
            }
            if (res.hostsFailed.length) {
                return msg("containersStatusPartial", {
                    name: res.name,
                    added: res.hostsAdded,
                    failed: res.hostsFailed.length
                });
            }
            if (res.created) {
                return msg("containersStatusCreated", {
                    name: res.name,
                    added: res.hostsAdded
                });
            }
            return msg("containersStatusMerged", {
                name: res.name,
                added: res.hostsAdded,
                skipped: res.hostsSkipped
            });
        };

        const run = fn => async () => {
            const api = window.BaycatContainers;
            if (!api) return;
            await api.ready;
            status.textContent = msg("containersStatusWorking");
            // Await: Add-all is async (yielding fillAll) and must resolve to its final string.
            status.textContent = await fn(api);
        };

        // Add-all zone.
        const row1 = doc.createElementNS(HTML_NS, "div");
        const addAll = doc.createElementNS(HTML_NS, "moz-button");
        addAll.id = "baycat-containers-add-all";
        addAll.setAttribute("label", msg("containersAddAll"));
        addAll.disabled = !BC;
        addAll.addEventListener("click", run(async api => {
            const results = await api.fillAll((done, total, name) => {
                status.textContent = msg("containersStatusProgress", {
                    current: done + 1,
                    total,
                    name
                });
            });
            const failed = results.filter(r => !r.ok);
            if (failed.length) {
                return msg("containersAddAllFailed", { count: failed.length });
            }
            const added = results.reduce((n, r) => n + r.hostsAdded, 0);
            return msg("containersAddAllDone", {
                count: results.length,
                added
            });
        }));
        row1.appendChild(addAll);
        fieldset.appendChild(row1);

        // Pick-some description.
        const pickDesc = doc.createElementNS(HTML_NS, "div");
        pickDesc.className = "description-deemphasized";
        pickDesc.textContent = msg("containersAddSomeDesc");
        fieldset.appendChild(pickDesc);

        // Per-container buttons, wrapped flex.
        const row2 = doc.createElementNS(HTML_NS, "div");
        row2.setAttribute("style",
            "display:flex; flex-wrap:wrap; gap:.5em;");
        if (BC) {
            for (const def of BC.list()) {
                const btn = doc.createElementNS(HTML_NS, "moz-button");
                btn.setAttribute("label", def.name);
                btn.addEventListener("click", run(api =>
                    describeResult(api.fill(def.name))));
                row2.appendChild(btn);
            }
        }
        fieldset.appendChild(row2);

        // Stock-duplicates hint: static, always visible. A fresh profile's
        // nameless stock containers are invisible to fill()'s name-match,
        // so add-all can mint twins (see CHANGELOG).
        const stockHint = doc.createElementNS(HTML_NS, "div");
        stockHint.className = "description-deemphasized";
        stockHint.textContent = msg("containersStockDuplicateHint");
        fieldset.appendChild(stockHint);

        // Feedback line, last.
        fieldset.appendChild(status);

        card.appendChild(fieldset);
        return card;
    };

    // ---------------- containers transfer card ----------------
    // Action card per the backup idiom: intro description, button row,
    // transient status line last. The heavy lifting (file picker, replace
    // confirm) lives in containers.js; this card only calls and reports.
    // Guards on the METHOD, not just the global, so a stale deploy fails
    // loudly here instead of throwing mid-handler.

    const buildContainersTransferCard = (doc, win, msg) => {
        const card = doc.createElementNS(HTML_NS, "moz-card");
        const fieldset = doc.createElementNS(HTML_NS, "moz-fieldset");
        fieldset.label = msg("containersTransferSection");
        fieldset.headingLevel = 3;
        fieldset.iconSrc = CARD_ICONS.containersTransfer;

        // Static intro description - never overwritten.
        const intro = doc.createElementNS(HTML_NS, "div");
        intro.className = "description-deemphasized";
        intro.textContent = msg("containersTransferDesc");
        fieldset.appendChild(intro);

        const status = doc.createElementNS(HTML_NS, "div");
        status.id = "baycat-containers-transfer-status";
        status.className = "description text-deemphasized";

        const row = doc.createElementNS(HTML_NS, "div");

        const mkButton = (id, labelKey, onClick) => {
            const btn = doc.createElementNS(HTML_NS, "moz-button");
            btn.id = id;
            btn.setAttribute("label", msg(labelKey));
            btn.addEventListener("click", onClick);
            return btn;
        };

        row.appendChild(mkButton(
            "baycat-containers-export", "containersExportButton", async () => {
                const api = window.BaycatContainers;
                if (!api?.exportToFile) {
                    status.textContent = msg("containersTransferFailed", { reason: "containers.js not loaded" });
                    return;
                }
                status.textContent = msg("containersStatusWorking");
                const res = await api.exportToFile();
                if (res?.ok) {
                    status.textContent = msg("containersExportDone", {
                        containers: res.containers,
                        sites: res.sites
                    });
                } else if (res?.reason === "cancelled") {
                    status.textContent = "";
                } else {
                    status.textContent = msg("containersTransferFailed", { reason: res?.reason || "?" });
                }
            }));
        row.appendChild(doc.createTextNode(" "));

        row.appendChild(mkButton(
            "baycat-containers-import", "containersImportButton", async () => {
                const api = window.BaycatContainers;
                if (!api?.importFromFile) {
                    status.textContent = msg("containersTransferFailed", { reason: "containers.js not loaded" });
                    return;
                }
                status.textContent = msg("containersStatusWorking");
                const res = await api.importFromFile();
                if (res?.ok) {
                    status.textContent = msg("containersImportDone", {
                        removed: res.removed,
                        created: res.created,
                        added: res.added,
                        failed: res.failed
                    });
                } else if (res?.reason === "cancelled") {
                    status.textContent = "";
                } else {
                    status.textContent = msg("containersTransferFailed", { reason: res?.reason || "?" });
                }
            }));

        fieldset.appendChild(row);
        fieldset.appendChild(status);
        card.appendChild(fieldset);
        return card;
    };

    // ---------------- search engines card ----------------
    // Action card per the containers idiom: static intro, Add-all
    // zone, add-some description, per-engine buttons, transient status
    // line last. Guards on the METHOD (api?.add). Native search
    // settings own removal and default selection.
    const buildSearchEnginesCard = (doc, win, msg) => {
        const BSE = window.BaycatSearchEngines || null;

        const card = doc.createElementNS(HTML_NS, "moz-card");
        const fieldset = doc.createElementNS(HTML_NS, "moz-fieldset");
        fieldset.label = msg("searchEnginesSection");
        fieldset.headingLevel = 3;
        fieldset.iconSrc = CARD_ICONS.searchEngines;

        const intro = doc.createElementNS(HTML_NS, "div");
        intro.className = "description-deemphasized";
        intro.textContent = msg("searchEnginesIntro");
        fieldset.appendChild(intro);

        const status = doc.createElementNS(HTML_NS, "div");
        status.id = "baycat-searchengines-status";
        status.className = "description text-deemphasized";

        const run = fn => async () => {
            const api = window.BaycatSearchEngines;
            if (!api?.add) {
                status.textContent = msg("searchEnginesMissing");
                return;
            }
            status.textContent = msg("searchEnginesWorking");
            status.textContent = await fn(api);
        };

        const row1 = doc.createElementNS(HTML_NS, "div");
        const addAll = doc.createElementNS(HTML_NS, "moz-button");
        addAll.id = "baycat-searchengines-add-all";
        addAll.setAttribute("label", msg("searchEnginesAddAll"));
        addAll.disabled = !BSE;
        addAll.addEventListener("click", run(async api => {
            const res = await api.addAll();
            return res.ok ?
                msg("searchEnginesAddedAll", { added: res.added, skipped: res.skipped }) :
                msg("searchEnginesAddAllFailed", { count: res.failed.length });
        }));
        row1.appendChild(addAll);
        fieldset.appendChild(row1);

        const pickDesc = doc.createElementNS(HTML_NS, "div");
        pickDesc.className = "description-deemphasized";
        pickDesc.textContent = msg("searchEnginesAddSomeDesc");
        fieldset.appendChild(pickDesc);

        const row2 = doc.createElementNS(HTML_NS, "div");
        row2.setAttribute("style", "display:flex; flex-wrap:wrap; gap:.5em;");
        if (BSE) {
            for (const entry of BSE.list()) {
                const name = msg(entry.labelKey);
                const btn = doc.createElementNS(HTML_NS, "moz-button");
                btn.setAttribute("label", name);
                btn.addEventListener("click", run(async api => {
                    const res = await api.add(entry.id);
                    if (res.already)
                        return msg("searchEnginesAlready", { name });
                    if (res.ok)
                        return msg("searchEnginesAdded", { name });
                    return msg("searchEnginesFailed", { name, reason: res.reason || "?" });
                }));
                row2.appendChild(btn);
                row2.appendChild(doc.createTextNode(" "));
            }
        }
        fieldset.appendChild(row2);

        fieldset.appendChild(status);
        card.appendChild(fieldset);
        return card;
    };

    // ---------------- pane population ----------------

    // Only called after the pane's first Lit render: the setting-pane
    // template replaces any children appended earlier. Marker prevents
    // duplicate cards across retries.
    const populatePane = (pane, win, doc, msg) => {
        if (pane.hasAttribute("data-baycat-populated")) return;
        const section = pane.querySelector(":scope > section") || pane;

        for (const group of SECTIONS) {
            try {
                const items = PREFS.filter(p => p.section === group.id);
                if (!items.length) continue;

                const card = doc.createElementNS(HTML_NS, "moz-card");
                const fieldset = doc.createElementNS(HTML_NS, "moz-fieldset");
                fieldset.label = msg(group.labelKey);
                fieldset.headingLevel = 3;
                fieldset.iconSrc = CARD_ICONS[group.id];

                for (const item of items) {
                    try {
                        fieldset.appendChild(buildRow(doc, item, msg));
                    } catch (e) {
                        log(`Row for ${item.pref} failed; skipped:`, e);
                    }
                }

                if (group.id === "sidePanel") {
                    try {
                        const stockFieldset = doc.createElementNS(HTML_NS, "moz-fieldset");
                        stockFieldset.setAttribute("label", msg("settingsStockPanels"));
                        stockFieldset.setAttribute("headinglevel", "4");
                        stockFieldset.setAttribute("hasheading", "");
                        stockFieldset.appendChild(buildStockRows(doc, msg));
                        fieldset.appendChild(doc.createElementNS(HTML_NS, "br"));
                        fieldset.appendChild(stockFieldset);
                    } catch (e) {
                        log("Stock panels block failed; skipped:", e);
                    }
                }

                card.appendChild(fieldset);
                section.appendChild(card);
            } catch (e) {
                log(`Card "${group.labelKey}" failed; skipped:`, e);
            }
        }

        // Containers card: button-per-catalogue-entry, rendered from
        // window.BaycatContainers (skipped silently when absent - mirrors
        // the Backup card's degradation for backup.js).
        try {
            section.appendChild(buildContainersCard(doc, win, msg));
        } catch (e) {
            log("Containers card failed; skipped:", e);
        }

        // Containers transfer card: export/import, between the catalogue
        // card and Backup so the three read as a cluster.
        try {
            section.appendChild(buildContainersTransferCard(doc, win, msg));
        } catch (e) {
            log("Containers transfer card failed; skipped:", e);
        }

        // Search engines card: the last action card.
        try {
            section.appendChild(buildSearchEnginesCard(doc, win, msg));
        } catch (e) {
            log("Search engines card failed; skipped:", e);
        }

        // Backup card: an action card, appended after the pref sections.
        try {
            section.appendChild(buildBackupCard(doc, win, msg));
        } catch (e) {
            log("Backup card failed; skipped:", e);
        }

        pane.setAttribute("data-baycat-populated", "true");
        refreshStamped(doc, msg);
    };





    const refreshStamped = (doc, msg) => {
        // Master gate (v0.6.3): every side-panel-card row below the
        // enable toggle is dead while the rail is hidden.
        const spOn = getVal("baycat.sidePanel.enabled", true, "bool");
        for (const el of doc.querySelectorAll("[data-baycat-pref]")) {
            const pref = el.getAttribute("data-baycat-pref");
            const item = PREFS.find(p => p.pref === pref);
            if (!item) continue;
            if (item.kind === "chord") continue; // owns its own value
            if (item.kind === "bool") {
                el.checked = getVal(item.pref, item.def, item.kind);
            } else {
                el.value = String(getVal(item.pref, item.def, item.kind));
            }
            el.disabled = pref !== "baycat.sidePanel.enabled" &&
                pref.startsWith("baycat.sidePanel.") && !spOn;
        }
        // Keyboard-shortcuts card: the chord select is live only while the
        // checkbox is ticked, and its value is reasserted here because a
        // pre-upgrade assignment is not matched by moz-select's willUpdate.
        const keysOn = getVal(KEYS_PREF, true, "bool");
        const chordNow = chordKey(chordRead().join("+"));
        for (const el of doc.querySelectorAll("[data-baycat-chord]")) {
            el.disabled = !keysOn;
            el.value = chordNow;
        }
        const current = stockList();
        for (const el of doc.querySelectorAll("[data-baycat-stock]")) {
            el.checked = current.includes(el.getAttribute("data-baycat-stock"));
            el.disabled = !spOn;
        }

        // Backup card live state: the sync checkbox follows the pref, and
        // the restore button enables as soon as a backup exists.
        for (const el of doc.querySelectorAll("[data-baycat-sync-pref]")) {
            el.checked = Services.prefs.getBoolPref(SYNC_HINT_PREF, false);
            el.disabled = !backupExists();
        }
        const restoreBtn = doc.getElementById("baycat-restore-button");
        if (restoreBtn) restoreBtn.disabled = !backupExists() || !window.BaycatBackup;
        for (const el of doc.querySelectorAll("[data-baycat-panel-sync-pref]")) {
            el.checked = Services.prefs.getBoolPref(PANEL_SYNC_HINT_PREF, false);
            el.disabled = !panelBackupExists();
        }
        const pRestoreBtn = doc.getElementById("baycat-panelrestore-button");
        if (pRestoreBtn) pRestoreBtn.disabled = !panelBackupExists() || !window.BaycatBackup;

        // Containers enforcement toggle follows the native pref's
        // effective value (cfg default or stock dark alike).
        for (const el of doc.querySelectorAll("[data-baycat-container-switch]")) {
            el.checked = Services.prefs.getBoolPref(SWITCH_NAV_PREF, false);
        }
    };

    // ---------------- nav button ----------------

    // Must install only after registration succeeds: a visible button
    // wired to an unregistered category throws in gotoPref. Inserted
    // before MozPageNav's <hr> (after the last primary pane button);
    // the <hr> anchor survives upstream pane reorderings. Fallback:
    // after the last pane button.
    const installNavButton = doc => {
        if (doc.getElementById(NAV_ID)) return true;
        const model = [...doc.querySelectorAll("moz-page-nav-button")]
            .find(el =>
                /^pane/i.test(el.getAttribute("view") || "") &&
                !el.hidden &&
                el.getBoundingClientRect().height > 0);
        if (!model) return false;

        const cat = model.cloneNode(true);
        cat.id = NAV_ID;
        cat.removeAttribute("hidden");
        cat.setAttribute("view", CATEGORY);
        cat.setAttribute("iconsrc", ICON);
        cat.removeAttribute("data-l10n-id");
        cat.querySelectorAll("[data-l10n-id]").forEach(n =>
            n.removeAttribute("data-l10n-id"));
        cat.textContent = "Baycat";

        const hr = doc.querySelector("moz-page-nav hr");
        if (hr) {
            hr.before(cat);
        } else {
            const last = [...doc.querySelectorAll("moz-page-nav-button")]
                .filter(el =>
                    /^pane/i.test(el.getAttribute("view") || "") && !el.hidden)
                .pop();
            if (last) last.after(cat);
            else model.after(cat);
        }
        return true;
    };

    // ---------------- injection ----------------

    const inject = async (win, attempt = 0) => {
        const doc = win.document;

        // Restart survival: on a session-restored prefs window the native
        // router reads #baycat BEFORE the pane is registered, fails to find
        // the category, and clobbers the hash to a fallback (#sync et al).
        // Capture the intent on the first inject() attempt, before the
        // native router can destroy the evidence, and replay it after
        // registration once the category exists.
        if (attempt === 0 && win.location.hash === "#baycat") {
            win.__baycatPendingDeepLink = true;
        }

        // Completion guard: the nav button is the final artifact. Guarding
        // on anything created mid-injection lets retries short-circuit
        // before the button lands.
        if (doc.getElementById(NAV_ID)) {
            log("Settings pane already present.");
            return;
        }
        if (win.__baycatPaneBusy) return;
        win.__baycatPaneBusy = true;

        try {
            // The managers must be the prefs window's OWN instances: any
            // other module instance is bound to the wrong document and its
            // registerPane dies before register_module runs.
            const managers = win.SettingPaneManager;
            const groups = win.SettingGroupManager;
            if (!managers?._data || !managers?.registerPane ||
                !groups?.registerGroup) {
                if (attempt < WAIT_MAX) {
                    win.setTimeout(() => inject(win, attempt + 1), WAIT_MS);
                    return;
                }
                log("SettingPaneManager/SettingGroupManager not on the prefs " +
                    "window - pane NOT injected (about:preferences architecture " +
                    "changed?).");
                return;
            }

            const msg = await ensureI18n(win);

            if (!groups.has(GROUP_ID)) {
                groups.registerGroup(GROUP_ID, {
                    items: [],
                    hidden: true,
                });
            }
            if (!managers._data.has(PANE_ID)) {
                try {
                    managers.registerPane(PANE_ID, {
                        groupIds: [GROUP_ID],
                        iconSrc: ICON,
                    });
                } catch (e) {
                    // A failed registration must not leave a nav button behind.
                    log("registerPane failed; aborting injection:", e);
                    return;
                }
            }

            const pane = doc.querySelector(
                'setting-pane[data-category="' + CATEGORY + '"]');
            if (!pane) {
                log("SettingPaneManager registered but pane element absent.");
                return;
            }

            try { pane.init(); } catch (e) { log("pane.init threw:", e); }
            await pane.updateComplete;

            // The heading is set through moz-page-header's own property -
            // no Fluent; this is the pane title's only source.
            try {
                const header = pane.pageHeaderEl;
                if (header && !header.heading) {
                    header.heading = msg("settingsPaneName");
                    await header.updateComplete;
                }
            } catch (e) {
                log("Heading set failed (continuing):", e);
            }

            populatePane(pane, win, doc, msg);

            if (!installNavButton(doc)) {
                if (attempt < WAIT_MAX) {
                    win.setTimeout(() => inject(win, attempt + 1), WAIT_MS);
                    return;
                }
                log("No visible nav buttons - aborting.");
                return;
            }

            // Deep links delegate to the native router; we only initiate.
            win.addEventListener("hashchange", () => {
                if (win.closed) return;
                if (win.location.hash === "#baycat") {
                    try { win.gotoPref(CATEGORY); } catch (e) { log("gotoPref(hash) failed:", e); }
                }
            });

            // Replay the restart-survival intent captured at attempt 0. The
            // category now exists; gotoPref routes natively and rewrites the
            // hash itself, exactly as if the user had clicked the rail.
            if (win.__baycatPendingDeepLink) {
                delete win.__baycatPendingDeepLink;
                win.setTimeout(() => {
                    if (win.closed) return;
                    try {
                        win.gotoPref(CATEGORY);
                        log("Restart deep-link replayed.");
                    } catch (e) { log("Deep-link replay failed:", e); }
                }, DL_DELAY);
            }

            const watch = [
                ...PREFS.map(p => p.pref),
                STOCK_PREF,
                SYNC_HINT_PREF,
                BACKUP_PREF_READ,
                PANEL_BACKUP_PREF_READ,
                PANEL_SYNC_HINT_PREF,
                SWITCH_NAV_PREF,
            ];
            const observers = watch.map(name => {
                const fn = () => refreshStamped(doc, msg);
                Services.prefs.addObserver(name, fn);
                return [name, fn];
            });
            win.addEventListener("unload", () => {
                for (const [name, fn] of observers) {
                    try { Services.prefs.removeObserver(name, fn); } catch (e) {}
                }
            }, { once: true });

            log("Settings pane injected OK.");
        } catch (e) {
            log("Injection failed:", e);
        } finally {
            win.__baycatPaneBusy = false;
        }
    };

    // ---------------- hook ----------------

    const TOPIC = "chrome-document-global-created";

    const isPrefsUrl = href => {
        try {
            return new URL(href).pathname.replace(/^\/+/, "").endsWith("preferences");
        } catch (e) { return false; }
    };

    const onGlobalCreated = subject => {
        const win = subject;
        let href = "";
        try { href = win.location && win.location.href; } catch (e) { return; }

        if (!href || !isPrefsUrl(href)) return;
        log("Matched about:preferences (" + win.document.readyState + ").");

        if (win.document.readyState === "loading") {
            win.document.addEventListener(
                "DOMContentLoaded", () => inject(win), { once: true });
        } else {
            inject(win);
        }
    };

    Services.obs.addObserver(onGlobalCreated, TOPIC);
    log("Hook registered; pane will inject when about:preferences opens.");
})();
