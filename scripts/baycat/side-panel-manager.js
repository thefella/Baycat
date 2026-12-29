// ==UserScript==
// @name           Baycat Side Panel Manager
// @description    Baycat side panel: web panels with per-panel
//                 auto-reload and UA modes, stock browser panels,
//                 and the Quick Panel, driven by prefs in the
//                 baycat.sidePanel.* namespace. See CHANGELOG.md
//                 for history and rationale.
// @author         Conor
// @license        MPL-2.0
// @include        main
// @version        0.15.2
// ==/UserScript==

(() => {
    "use strict";
    if (window.__baycatSidePanel) return;
    window.__baycatSidePanel = true;

    const TAG = "[Baycat][SidePanel]";
    const log = (...a) => { if (window.BaycatDebug?.()) console.log(TAG, ...a); };

    const msg = (key, vars) => {
        const I = window.BaycatI18n;
        if (!I) return key;
        const out = I.format(key, vars);
        if (out === key && window.BaycatDebug?.()) console.warn(TAG, "Unresolved i18n key:", key);
        return out;
    };
    const BW = window.BaycatWorkspaces;
    const pack = () => window.BaycatIconPack;

    const DATA_PREF = "baycat.sidePanel.panels";
    const ENABLED_PREF = "baycat.sidePanel.enabled";
    const SIDE_PREF = "baycat.sidePanel.side";
    const STOCK_PREF = "baycat.sidePanel.stockPanels";
    const WS_STORE_PREF = "baycat.workspaces.store";
    const WS_ACTIVE_PREF = "baycat.workspaces.active";
    const WS_ENABLED_PREF = "baycat.workspaces.enabled";
    const FLOAT_PREF = "baycat.sidePanel.float";
    const DWIDTH_PREF = "baycat.sidePanel.defaultWidth";
    const QWIDTHS_PREF = "baycat.sidePanel.quickWidths";
    const DYN_PREF = "baycat.sidePanel.quickPanel";
    const QN_PREF = "baycat.sidePanel.quickNotes";
    const QUICK_NOTES_ID = "quick-notes";
    const QUICK_NOTES_ICON = "chrome://userChrome/content/baycat/icons/file-text-bolt.svg";
    const DYNAMIC_ID = "dynamic";
    const DYNAMIC_ICON = "chrome://userChrome/content/baycat/icons/layout-columns.svg";
    const DYNAMIC_PLACEHOLDER_BASE = "chrome://userscripts/content/baycat/panels/quick-panel.html";
    const QUICK_NOTES_URL = "chrome://userscripts/content/baycat/panels/quick-notes.html";
    const CLEAR_ICON = "chrome://browser/skin/forget.svg";

    const ID_RE = /^[a-z0-9-]{1,32}$/;
    const DEFAULT_WIDTH = 340;
    const MIN_WIDTH = 200;
    const MAX_WIDTH = 800;
    const clampWidth = w => Math.min(MAX_WIDTH, Math.max(MIN_WIDTH, w));
    const defaultWidth = () =>
        clampWidth(Services.prefs.getIntPref(DWIDTH_PREF, DEFAULT_WIDTH));
    const DIM_POLL_MS = 300;
    const PICKER_COLS = 5;
    const SHIM_RETRIES = 30; // ~30s of 1s-interval retries
    const SHIM_RETRY_MS = 1000;
    const MAX_WEBPANELS = 10;
    const UA_MOBILE = "mobile";
    const UA_DESKTOP = "desktop";
    const RELOAD_TICK_MS = 500; // countdown paint cadence
    const RELOAD_MIN_INTERVAL = 30000;  // 30-second clamp
    const RELOAD_LADDER = [1, 2, 5, 10, 30, 60, 90]; // minutes; 0 = Disable
    const ZOOM_PREF = "baycat.sidePanel.quickZooms";
    // Firefox's own ladder (toolkit.zoomManager.zoomValues) and bounds.
    const ZOOM_VALUES = [0.3, 0.5, 0.67, 0.8, 0.9, 1, 1.1, 1.2, 1.33, 1.5,
        1.7, 2, 2.4, 3, 4, 5];
    const ZOOM_MIN = 0.3;
    const ZOOM_MAX = 5;
    const clampZoom = z => Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, z));
    const SPOOF_ANDROID_VERSION = "16";
    const ANDROID_VERSION_PREF = "baycat.sidePanel.mobileAndroidVersion";

    const doc = window.document;

    // ---------------- stock panel registry ----------------

    const STOCK_PANELS = [{
            id: "bookmarks",
            url: "chrome://browser/content/sidebar/sidebar-bookmarks.html",
            icon: "chrome://browser/skin/bookmark-hollow.svg",
            labelKey: "stockPanelBookmarks",
            contextMenuId: "sidebar-bookmarks-context-menu",
            gate: () => true,
            visibleByDefault: true,
            extraButton: {
                icon: "chrome://browser/skin/places/folder-smart.svg",
                tooltipKey: "stockPanelManageBookmarks",
                onClick: w => {
                    const hook = w.PlacesCommandHook;
                    if (hook?.showPlacesOrganizer) {
                        hook.showPlacesOrganizer();
                        return;
                    }
                    w.openDialog(
                        "chrome://browser/content/places/places.xhtml",
                        "", "chrome,extrachrome,dialog=no,resizable",
                        "BookmarksMenu");
                },
            },
        },
        {
            id: "history",
            url: "chrome://browser/content/sidebar/sidebar-history.html",
            icon: "chrome://browser/skin/history.svg",
            labelKey: "stockPanelHistory",
            contextMenuId: "sidebar-history-context-menu",
            gate: () => true,
            visibleByDefault: true,
        },
        {
            id: "downloads",
            url: "about:downloads",
            icon: "chrome://browser/skin/downloads/downloads.svg",
            labelKey: "stockPanelDownloads",
            contextMenuId: null,
            gate: () => true,
            visibleByDefault: true,
            extraButton: {
                icon: CLEAR_ICON,
                tooltipKey: "stockPanelClearDownloads",
                onClick: async () => {
                    const { Downloads } = ChromeUtils.importESModule(
                        "resource://gre/modules/Downloads.sys.mjs");
                    const list = await Downloads.getList(Downloads.PUBLIC);
                    list.removeFinished();
                    const { PlacesUtils } = ChromeUtils.importESModule(
                        "resource://gre/modules/PlacesUtils.sys.mjs");
                    PlacesUtils.history
                        .removeVisitsByFilter({
                            transition: PlacesUtils.history.TRANSITIONS.DOWNLOAD,
                        })
                        .catch(console.error);
                },
            },
        },
        {
            id: "syncedtabs",
            url: "chrome://browser/content/sidebar/sidebar-syncedtabs.html",
            icon: "chrome://browser/skin/synced-tabs.svg",
            labelKey: "stockPanelSyncedTabs",
            contextMenuId: "sidebar-synced-tabs-context-menu",
            gate: () => true,
            visibleByDefault: false,
        },
        {
            id: "opentabs",
            url: "chrome://browser/content/sidebar/sidebar-opentabs.html",
            icon: "chrome://browser/skin/open-tabs.svg",
            labelKey: "stockPanelOpenTabs",
            contextMenuId: "sidebar-opentabs-context-menu",
            gate: () => true,
            visibleByDefault: false,
        },
    ];

    const stockById = id => STOCK_PANELS.find(s => s.id === id) || null;

    // Stock pref: JSON array of {id, visible?, width?}. Empty string =
    // registry defaults; [] = all hidden. Legacy CSV still parses.
    const parseStock = () => {
        let raw = "";
        try { raw = Services.prefs.getStringPref(STOCK_PREF, ""); }
        catch (e) { return []; }
        const s = raw.trim();
        if (!s) return [];
        if (s.startsWith("[")) {
            try {
                const arr = JSON.parse(s);
                return Array.isArray(arr) ? arr.filter(o => o &&
                    typeof o.id === "string" && stockById(o.id)) : [];
            } catch (e) { return []; }
        }
        const ids = s.split(",").map(x => x.trim()).filter(Boolean);
        if (ids.includes("__none__")) return [];
        return ids.filter(id => stockById(id)).map(id => ({ id }));
    };
    const writeStock = list =>
        Services.prefs.setStringPref(STOCK_PREF, JSON.stringify(list));
    const stockIsExplicit = () => {
        try {
            return Services.prefs.getStringPref(STOCK_PREF, "").trim() !== "";
        } catch (e) { return false; }
    };
    const stockVisible = id => {
        const o = parseStock().find(x => x.id === id);
        if (o && typeof o.visible === "boolean") return o.visible;
        const r = stockById(id);
        return r ? r.visibleByDefault : false;
    };
    const visibleStock = () => {
        let ids;
        if (stockIsExplicit()) {
            const list = parseStock();
            ids = list.filter(o => {
                const e = list.find(x => x.id === o.id);
                return e && typeof e.visible === "boolean" ?
                    e.visible : (stockById(o.id)?.visibleByDefault ?? false);
            }).map(o => o.id);
        } else {
            ids = STOCK_PANELS.filter(s => s.visibleByDefault).map(s => s.id);
        }
        const idSet = new Set(ids);
        return STOCK_PANELS.filter(s => idSet.has(s.id) && s.gate());
    };
    const stockWidth = id => {
        const o = parseStock().find(x => x.id === id);
        return o && Number.isFinite(o.width) ? o.width : null;
    };
    // The list a write should mutate: an implicit "registry defaults" pref
    // must be materialised first, or a partial write drops the rest.
    const stockListForWrite = () => {
        if (stockIsExplicit()) return parseStock();
        return STOCK_PANELS.filter(s => s.visibleByDefault)
            .map(s => ({ id: s.id }));
    };
    const writeStockWidth = (id, w) => {
        const list = stockListForWrite();
        let o = list.find(x => x.id === id);
        if (!o) { o = { id }; list.push(o); }
        if (w === null) delete o.width;
        else o.width = clampWidth(Math.round(w));
        writeStock(list);
    };

    // ---------------- SidebarController shim ----------------

    let shimInstalled = false;
    let shimGetter = null;
    let shimOriginalDesc = null;
    let shimOriginalOnProto = false;

    const installContextMenuShim = () => {
        if (shimInstalled) return true;
        const SC = window.SidebarController;
        if (!SC || !panelBox) return false;

        const desc = Object.getOwnPropertyDescriptor(SC, "currentContextMenu");
        if (!desc?.get) {
            const proto = Object.getPrototypeOf(SC);
            const protoDesc =
                proto && Object.getOwnPropertyDescriptor(proto, "currentContextMenu");
            if (!protoDesc?.get) {
                log("WARNING: currentContextMenu getter not found - revamp",
                    "pages will fail while the native sidebar is closed.");
                return false;
            }
            Object.defineProperty(SC, "currentContextMenu", {
                configurable: true,
                get() {
                    const baycatId = panelBox.hidden ?
                        null : panelBox.getAttribute("data-active-panel");
                    if (baycatId) {
                        const stock = stockById(baycatId);
                        if (stock && stock.contextMenuId) {
                            return doc.getElementById(stock.contextMenuId);
                        }
                    }
                    return protoDesc.get.call(SC);
                },
            });
        } else {
            Object.defineProperty(SC, "currentContextMenu", {
                configurable: true,
                get() {
                    const baycatId = panelBox.hidden ?
                        null : panelBox.getAttribute("data-active-panel");
                    if (baycatId) {
                        const stock = stockById(baycatId);
                        if (stock && stock.contextMenuId) {
                            return doc.getElementById(stock.contextMenuId);
                        }
                    }
                    return desc.get.call(SC);
                },
            });
        }
        shimInstalled = true;
        // Remember the getter that preceded OUR install so unload can
        // restore it: the shim lands on the WINDOW-INDEPENDENT singleton,
        // so without restoration the singleton keeps routing through a
        // closed window's closures until another window reinstalls.
        shimGetter = SC.currentContextMenu; // our getter, for the unload check
        shimOriginalDesc = desc?.get ? desc : null;
        shimOriginalOnProto = !desc?.get;
        log("SidebarController.currentContextMenu shim installed.");
        return true;
    };

    const scheduleShimInstall = () => {
        if (installContextMenuShim()) return;
        let tries = 0;
        const retry = () => {
            if (installContextMenuShim()) return;
            if (++tries < SHIM_RETRIES) setTimeout(retry, SHIM_RETRY_MS);
            else log("Shim not installed: SidebarController never appeared.");
        };
        setTimeout(retry, SHIM_RETRY_MS);
    };

    // ---------------- URL normalisation ----------------

    const normaliseURL = input => {
        if (typeof input !== "string") return null;
        let s = input.trim();
        if (!s) return null;
        const explicitScheme = /^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(s);
        if (!explicitScheme) s = "https://" + s;
        let u;
        try {
            u = new URL(s);
        } catch (e) {
            return null;
        }
        if (u.protocol !== "https:" && u.protocol !== "http:") return null;
        if (!u.hostname) return null;
        // Dotless hostnames (localhost, bare intranet names) are valid
        // panel targets when the scheme was EXPLICIT; auto-prefixed
        // input still requires a dot so typo-garbage can't mint a panel.
        if (!explicitScheme && !u.hostname.includes(".")) return null;
        return u.href.replace(/\/$/, "");
    };

    // ---------------- per-panel user agent ----------------

    // Desktop Firefox version derives live from the desktop UA so it
    // self-bumps with Firefox updates. Derived on demand (applyUA path)
    // so pref edits take effect at the next panel toggle - no observer.
    const deriveMobileUA = () => {
        let av = null;
        try {
            const p = Services.prefs.getStringPref(ANDROID_VERSION_PREF, "");
            if (/^\d+$/.test(p.trim())) av = p.trim();
        } catch (e) {}
        if (!av) av = SPOOF_ANDROID_VERSION;
        try {
            const hh = Cc["@mozilla.org/network/protocol;1?name=http"]
                .getService(Ci.nsIHttpProtocolHandler);
            const ver = hh.userAgent.match(/Firefox\/(\d+(?:\.\d+)?)/)?.[1];
            if (ver) {
                return "Mozilla/5.0 (Android " + av + "; Mobile; rv:" + ver +
                    ") Gecko/" + ver + " Firefox/" + ver;
            }
        } catch (e) {}
        return null;
    };

    const mobileUA = () => deriveMobileUA();

    // Missing field = mobile; `desktop: true` is the only stored state.
    const wantsDesktop = p => p.desktop === true;

    // Set the override on an existing BC. Returns true when content is
    // already loaded under a different UA and a reload is warranted.
    // Desktop clears the override (probe P4: "" is a true reset).
    const setUA = (panel, b) => {
        if (panel.kind !== "web" || panel.id === DYNAMIC_ID) return false;
        const bc = b.browsingContext;
        if (!bc) return false;
        const want = wantsDesktop(panel) ? "" : (mobileUA() || "");
        if (bc.customUserAgent === want) return false;
        bc.customUserAgent = want;
        log("UA applied for", panel.id, want ? "(mobile)" : "(desktop)");
        let spec = "";
        try { spec = bc.currentURI?.spec || ""; } catch (e) {}
        return !!spec && spec !== "about:blank";
    };

    // A remote browser's BC is not born until its first load starts
    // (v0.8.4), so open-time application retries until it exists.
    // Idempotent: safe to call on every open.
    const applyUA = (panel, b) => {
        let tries = 0;
        const tryApply = () => {
            if (browsers.get(panel.id) !== b) return;
            if (setUA(panel, b)) {
                try { b.reload(); } catch (e) {}
                return;
            }
            if (!b.browsingContext && ++tries < 40) {
                setTimeout(tryApply, 250);
            }
        };
        tryApply();
    };

    const setPanelUA = (id, desktop) => {
        const panels = parsePanels();
        const p = panels.find(x => x.id === id);
        if (!p) return false;
        p.desktop = desktop === true;
        writePanels(panels);
        const b = browsers.get(id);
        if (b && setUA(p, b)) {
            try { b.reload(); } catch (e) {}
        }
        syncUAButton(p);
        log("Panel", id, "UA ->", p.desktop ? UA_DESKTOP : UA_MOBILE);
        return true;
    };

    // ---------------- panel store ----------------

    const normalise = p => {
        if (!p || typeof p.id !== "string" || !ID_RE.test(p.id)) return null;
        const kind = p.kind === "chrome" ? "chrome" : "web";
        const home = typeof p.homeURL === "string" ? p.homeURL :
            typeof p.url === "string" ? p.url : null;
        if (!home) return null;
        if (kind === "web" && !/^https?:/.test(home)) return null;
        const entry = {
            id: p.id,
            kind,
            homeURL: home,
            currentURL: typeof p.currentURL === "string" ? p.currentURL : home,
        };
        if (typeof p.name === "string") entry.name = p.name;
        if (typeof p.title === "string") entry.title = p.title;
        if (Number.isFinite(p.width)) entry.width = p.width;
        if (Number.isFinite(p.zoom) && p.zoom > 0) entry.zoom = clampZoom(p.zoom);
        if (typeof p.favicon === "string" && /^(https?|data):/.test(p.favicon)) {
            entry.favicon = p.favicon;
        }
        if (p.desktop === true) entry.desktop = true;
        if (Number.isFinite(p.autoReload) && p.autoReload > 0) {
            entry.autoReload = p.autoReload;
        }
        return entry;
    };

    const parsePanels = () => {
        let raw;
        try {
            raw = JSON.parse(Services.prefs.getStringPref(DATA_PREF, "[]"));
        } catch (e) { return []; }
        if (!Array.isArray(raw)) return [];
        return raw.map(normalise).filter(Boolean)
            .filter(p => p.kind === "web");
    };

    const writePanels = panels =>
        Services.prefs.setStringPref(DATA_PREF, JSON.stringify(panels));

    const enabled = () => Services.prefs.getBoolPref(ENABLED_PREF, true);
    const side = () => Services.prefs.getStringPref(SIDE_PREF, "end");

    const domainOf = url => {
        try { return new URL(url).hostname.replace(/^www\./, ""); } catch (e) { return url; }
    };

    const labelFor = p =>
        (p.name && p.name.trim()) || p.title || domainOf(p.homeURL);

    // v0.13.4: rail tooltips show "Page Title - url" (owner request).
    // Title via the label chain; url prefers the panel's current
    // location, homeURL otherwise. Built at build time from the store.
    const tooltipFor = p =>
        labelFor(p) + " - " + (p.currentURL || p.homeURL);

    // Auto-reload cadence rides the accessible name; empty when off.
    const reloadSuffix = p =>
        p.autoReload > 0 ?
            " " + msg("sidePanelRefreshesEvery", { minutes: p.autoReload }) : "";

    // Shortcut suffix for tooltip surfaces, workspace-style. Empty when
    // keyboard-shortcuts.js is absent or keys are disabled.
    const keySuffix = code => {
            const K = window.BaycatShortcutKeys;
            if (!K || !code) return "";
        try {
            const label = K.shortcutLabel(code);
            return label ? ` (${label})` : "";
        } catch (e) {
            return "";
        }
    };

    // ---------------- dynamic (Quick) panel placeholder ----------------

    const dynamicEntry = () =>
        parsePanels().find(p => p.id === DYNAMIC_ID) || null;

    // "Blank" = no store entry, or one whose current URL carries no
    // content (empty / about:blank). A valid stored URL still loads.
    const dynamicBlank = entry =>
        !entry || !entry.currentURL || entry.currentURL === "about:blank";

    // Synthetic panel for the placeholder. kind "chrome" so it rides a
    // chrome-typed browser (v0.7.2 lesson) and never touches the container
    // or persistence machinery; "placeholder" flags the browser for the
    // v0.9.5 rebuild check to destroy on the first real send.
    const placeholderPanel = () => ({
        id: DYNAMIC_ID,
        kind: "chrome",
        name: msg("dynamicPanelTitle"),
        placeholderMsg: msg("quickPanelPlaceholderMsg"),
        homeURL: DYNAMIC_PLACEHOLDER_BASE,
        currentURL: DYNAMIC_PLACEHOLDER_BASE,
        placeholder: true,
    });

    // v0.9.7: CSP strips inline scripts from chrome://userscripts
    // documents, so the parent writes the placeholder text after
    // load. Privileged parent mutating a chrome child is outside
    // CSP's jurisdiction.
    const writePlaceholderText = (panel, b) => {
        let tries = 0;
        const write = () => {
            if (browsers.get(panel.id) !== b) return; // stop on panel removal/replacement
            try {
                const d = b.browsingContext?.window?.document;
                const el = d?.getElementById("msg");
                if (el && !el.textContent) {
                    el.textContent = panel.placeholderMsg;
                    d.title = panel.name;
                    log("placeholder text written.");
                    return;
                }
                if (!el && ++tries < 40) setTimeout(write, 250);
            } catch (e) {
                if (++tries < 40) setTimeout(write, 250);
            }
        };
        write();
    };

    // ---------------- DOM scaffolding ----------------

    const el = (name, attrs = {}) => {
        const node = doc.createXULElement(name);
        for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, v);
        return node;
    };

    // Countdown bars are native <progress> elements: implicit progressbar
    // semantics with a real value, replacing the track+fill hbox pair.
    // Styling lives in side-panel.css.
    const bar = () => {
        const p = doc.createElementNS(
            "http://www.w3.org/1999/xhtml", "progress");
        p.setAttribute("class", "baycat-reload-bar");
        p.setAttribute("max", "100");
        p.setAttribute("aria-valuemin", "0");
        p.setAttribute("aria-valuemax", "100");
        return p;
    };

    // Value and its ARIA mirror in lockstep at every write site.
    const setBar = (p, pct) => {
        p.value = pct;
        p.setAttribute("aria-valuenow", String(Math.round(pct)));
    };

    const mainBox = doc.getElementById("browser");
    if (!mainBox) {
        console.error(TAG, "#browser box not found - side panel not installed.");
        return;
    }

    const rail = el("vbox", {
        id: "baycat-sidepanel-rail",
        context: "baycat-rail-context",
    });
    const wsSection = el("vbox", { id: "baycat-rail-workspaces", class: "baycat-rail-section" });
    const panelSection = el("vbox", { id: "baycat-rail-panels", class: "baycat-rail-section" });
    const railSpacer = el("spacer", { class: "baycat-rail-spacer", flex: "1" });
    const railSpacer2 = el("spacer", { class: "baycat-rail-spacer", flex: "1" });
    const bottomSection = el("vbox", { id: "baycat-rail-bottom", class: "baycat-rail-section" });
    rail.appendChild(wsSection);
    rail.appendChild(railSpacer2);
    rail.appendChild(panelSection);
    rail.appendChild(railSpacer);
    rail.appendChild(bottomSection);

    const panelBox = el("vbox", { id: "baycat-sidepanel-box", hidden: "true" });

    const header = el("hbox", { id: "baycat-sidepanel-header" });
    const headerTitle = el("label", { class: "baycat-panel-title", flex: "1" });
    header.appendChild(headerTitle);
    panelBox.appendChild(header);

    const splitter = el("splitter", {
        id: "baycat-sidepanel-splitter",
        resizebefore: "sibling",
        resizeafter: "none",
        hidden: "true",
    });

    const floatGrip = el("hbox", { id: "baycat-sidepanel-grip" });
    panelBox.appendChild(floatGrip);

    mainBox.appendChild(rail);
    mainBox.appendChild(panelBox);
    mainBox.appendChild(splitter);

    scheduleShimInstall();

    // ---------------- placement ----------------

    const desiredOrders = () => {
        const others = [...mainBox.children]
            .filter(n => n !== rail && n !== panelBox && n !== splitter)
            .map(n => parseFloat(getComputedStyle(n).order) || 0);
        const max = others.length ? Math.max(...others) : 0;
        const min = others.length ? Math.min(...others) : 0;
        return side() === "start" ?
            { rail: min - 3, panelBox: min - 2, splitter: min - 1 } :
            { splitter: max + 1, panelBox: max + 2, rail: max + 3 };
    };

    const applyOrder = (node, value) => {
        if ((parseFloat(node.style.order) || 0) !== value) {
            node.style.order = String(value);
        }
    };

    const floatMode = () => Services.prefs.getBoolPref(FLOAT_PREF, false);

    const placeBox = () => {
        const want = desiredOrders();
        applyOrder(rail, want.rail);
        applyOrder(panelBox, want.panelBox);
        applyOrder(splitter, want.splitter);

        if (floatMode()) {
            const railW = Math.round(rail.getBoundingClientRect().width);
            if (side() === "start") {
                panelBox.style.right = "auto";
                panelBox.style.left = railW + "px";
            } else {
                panelBox.style.left = "auto";
                panelBox.style.right = railW + "px";
            }
        } else {
            panelBox.style.left = "";
            panelBox.style.right = "";
        }
    };

    const applyFloat = () => {
        const on = floatMode();
        if (on) panelBox.setAttribute("data-float", "true");
        else panelBox.removeAttribute("data-float");
        panelBox.setAttribute("data-side", side());
        placeBox();
        if (activeId()) {
            splitter.hidden = on;
            const panel = allPanels().find(p => p.id === activeId());
            if (panel) applyWidth(panel);
        }
    };

    const orderGuard = new MutationObserver(() => placeBox());
    for (const node of [rail, panelBox, splitter]) {
        orderGuard.observe(node, { attributes: true, attributeFilter: ["style"] });
    }

    const positionWatcher = new MutationObserver(() => placeBox());
    positionWatcher.observe(doc.documentElement, {
        attributes: true,
        attributeFilter: ["sidebar-positionend"],
    });

    // ---------------- helpers ----------------

    const setTitle = t => headerTitle.setAttribute("value", t);

    let activeBrowser = null;
    const activeId = () =>
        panelBox.hidden ? null : panelBox.getAttribute("data-active-panel");

    const navButton = (id, onClick) => {
        const b = el("toolbarbutton", { id, class: "baycat-header-button" });
        b.addEventListener("command", onClick);
        header.appendChild(b);
        return b;
    };

    // v0.12.0: per-stock-panel extra header buttons, built once at scaffold
    // time alongside the other header buttons. Hidden until their stock
    // panel is the active one; visibility synced in showPanel/hidePanel.
    const stockExtraButtons = {};
    for (const stock of STOCK_PANELS) {
        const def = stock.extraButton;
        if (!def) continue;
        const b = navButton("baycat-extra-" + stock.id, () => {
            def.onClick(window);
        });
        b.setAttribute("image", def.icon);
        b.setAttribute("hidden", "true");
        stockExtraButtons[stock.id] = b;
    }
    const syncStockExtraButtons = (id = null) => {
        for (const stock of STOCK_PANELS) {
            const b = stockExtraButtons[stock.id];
            if (b) b.hidden = id !== stock.id;
        }
        for (const [panelId, buttons] of panelActions) {
            for (const b of buttons) b.hidden = id !== panelId;
        }
    };

    // Registered per-panel header actions (module-owned), same visibility
    // contract as the stock extras: built at registration, hidden until
    // their panel is the active one.
    const panelActions = new Map();
    const registerPanelActions = (panelId, defs) => {
        if (panelActions.has(panelId)) return;
        const buttons = [];
        for (const def of defs) {
            const b = navButton("baycat-act-" + panelId + "-" + def.id,
                () => def.onCommand?.());
            b.setAttribute("image", def.icon);
            b.setAttribute("tooltiptext", msg(def.tooltipKey));
            b.setAttribute("label", msg(def.tooltipKey));
            b.setAttribute("hidden", "true");
            header.insertBefore(b, closeBtn);
            buttons.push(b);
        }
        panelActions.set(panelId, buttons);
        return buttons;
    };

    const syncUAButton = panel => {
        if (!panel || panel.kind !== "web" ||
            panel.id === DYNAMIC_ID) return;
        const desktop = wantsDesktop(panel);
        btnUA.setAttribute("data-ua", desktop ? UA_DESKTOP : UA_MOBILE);
        const uaTip = desktop ?
            msg("sidePanelRequestMobile") : msg("sidePanelRequestDesktop");
        btnUA.setAttribute("tooltiptext", uaTip);
        btnUA.setAttribute("label", uaTip);
    };

    // ---------------- header buttons ----------------

    const btnBack = navButton("baycat-nav-back", () => doNav("back"));
    const btnForward = navButton("baycat-nav-forward", () => doNav("forward"));
    const btnReload = navButton("baycat-nav-reload", () => doNav("reload"));
    const btnHome = navButton("baycat-nav-home", () => {
        if (!activeBrowser) return log("Home: no active panel.");
        const panel = allPanels().find(p => p.id === activeId());
        if (!panel) return log("Home: no panel entry for", activeId());
        loadInto(activeBrowser, panel, panel.homeURL);
        log("Home:", panel.homeURL);
    });
    const btnClear = navButton("baycat-nav-clear", () => {
        if (dynamicEntry()) api.removeWebPanel(DYNAMIC_ID);
        showDynamicPanel();
        log("Quick Panel cleared.");
    });
    btnClear.setAttribute("image", CLEAR_ICON);
    btnClear.setAttribute("hidden", "true");
    const btnUA = navButton("baycat-nav-ua", () => {
        const id = activeId();
        if (!id || stockById(id) || id === DYNAMIC_ID) return;
        const panel = allPanels().find(p => p.id === id);
        if (panel) setPanelUA(id, !wantsDesktop(panel));
    });
    const btnClose = navButton("baycat-nav-close", () => hidePanel());
    // Panel action buttons (registered later by modules) are inserted
    // before Close so Close always stays the rightmost header button.
    const closeBtn = btnClose;

    // ---------------- navigation ----------------

    const refreshDim = () => {
        let back = false,
            fwd = false;
        const b = activeBrowser;
        if (b) {
            try { back = !!b.canGoBack; } catch (e) {}
            try { fwd = !!b.canGoForward; } catch (e) {}
            if (!back || !fwd) {
                try {
                    const bc = b.browsingContext;
                    if (bc) {
                        if (!back) back = !!bc.canGoBack;
                        if (!fwd) fwd = !!bc.canGoForward;
                    }
                } catch (e) {}
            }
        }
        // Native disabled: skipped by focus order and announced as
        // unavailable; the dim styling rides the existing [disabled] rule.
        btnBack.disabled = !back;
        btnForward.disabled = !fwd;
    };

    let dimTimer = null;

    const startDimPoller = () => {
        stopDimPoller();
        dimTimer = setInterval(refreshDim, DIM_POLL_MS);
    };

    const stopDimPoller = () => {
        if (dimTimer) { clearInterval(dimTimer);
            dimTimer = null; }
    };

    const doNav = what => {
        const b = activeBrowser;
        if (!b) return log(what + ": no active browser.");
        try {
            if (what === "back" && b.canGoBack) { b.goBack();
                log("goBack ok."); return; }
            if (what === "forward" && b.canGoForward) { b.goForward();
                log("goForward ok."); return; }
            if (what === "reload") {
                // Placeholder frames repaint nothing on reload; re-show
                // instead, which re-runs the placeholder writer.
                if (b.getAttribute("data-baycat-placeholder") === "true") {
                    showDynamicPanel();
                    return;
                }
                b.reload();
                log("reload ok.");
                return;
            }
            const bc = b.browsingContext;
            if (what === "back" && bc && bc.canGoBack) { bc.goBack();
                log("bc goBack ok."); return; }
            if (what === "forward" && bc && bc.canGoForward) { bc.goForward();
                log("bc goForward ok."); return; }
            log(what + ": browser reports nothing to go to.",
                "canGoBack=" + b.canGoBack, "canGoForward=" + b.canGoForward,
                "uri=" + (b.currentURI ? b.currentURI.spec : "?"));
        } catch (e) {
            log(what + " failed:", e);
        }
        refreshDim();
    };

    // v0.13.3: real page titles are persisted into the panel entry the
    // moment a panel browser reports one, so headers and rail tooltips
    // survive restart without opening each panel (browsers are born
    // unloaded after restart; contentTitle only exists post-load).
    // Same store hygiene as persistFavicon: Quick Panel excluded,
    // junk entries guarded, no write when unchanged.
    const persistTitle = (panelId, title) => {
        if (panelId === DYNAMIC_ID) return;
        if (!title || /^https?:\/\//.test(title)) return;
        const panels = parsePanels();
        const p = panels.find(x => x.id === panelId);
        if (!p || p.title === title) return;
        p.title = title;
        writePanels(panels);
        const btn = panelSection.querySelector(
            `[data-baycat-panel="${panelId}"]`);
        if (btn) {
            btn.setAttribute("label", labelFor(p));
            btn.setAttribute("tooltiptext", tooltipFor(p));
        }
    };

    const updateTitleFromBrowser = b => {
        if (b.hidden) return;
        let title = null;
        try { title = b.contentTitle; } catch (e) {}
        if (title && !/^https?:\/\//.test(title)) {
            setTitle(title);
            persistTitle(activeId(), title);
            return;
        }
        const panel = allPanels().find(p => p.id === activeId());
        setTitle(panel ? labelFor(panel) : (title || ""));
    };

    // ---------------- workspaces section ----------------

    const DEFAULT_WS_ICON = "chrome://userChrome/content/baycat/icons/file-text.svg";

    const wsIconURL = ws => {
        const P = pack();
        if (P?.urlFor) {
            try { return P.urlFor(ws); } catch (e) {}
        }
        return DEFAULT_WS_ICON;
    };

    const updateWorkspaceChecks = () => {
        if (!BW || !Services.prefs.getBoolPref(WS_ENABLED_PREF, true)) return;
        for (const btn of wsSection.querySelectorAll("[data-baycat-ws]")) {
            btn.setAttribute("checked",
                btn.getAttribute("data-baycat-ws") === BW.currentWorkspace ?
                "true" : "false");
        }
    };

    const buildWorkspaceSection = () => {
        wsSection.replaceChildren();
        // Disabled: rows stay cleared (the pref observer below drives the
        // flip, so this gate doubles as the wipe on disable).
        if (!BW || !Services.prefs.getBoolPref(WS_ENABLED_PREF, true)) return;

        for (const [idx, ws] of BW.listWorkspaces().entries()) {
            const btn = el("toolbarbutton", {
                class: "baycat-rail-button",
                label: ws.name,
                image: wsIconURL(ws),
                tooltiptext: ws.name + (idx < 9 && window.BaycatShortcutKeys ? ` (${window.BaycatShortcutKeys.shortcutLabel(idx + 1)})` : ""),
                "data-baycat-ws": ws.id,
                context: "baycat-ws-context",
            });
            btn.addEventListener("command", () => BW.switchWorkspace(ws.id));
            wsSection.appendChild(btn);
        }
        const addWs = el("toolbarbutton", {
            class: "baycat-rail-button",
            label: msg("newWorkspace"),
            image: "chrome://global/skin/icons/plus.svg",
            tooltiptext: msg("newWorkspace"),
        });

        addWs.addEventListener("command", () => {
            // v0.9.2: refuse at the button, before asking for a name.
            // The v0.9.1 tail guard survives for cross-window races.
            if (BW.listWorkspaces().length >= BW.maxWorkspaces) {
                Services.prompt.alert(window,
                    msg("newWorkspace"),
                    msg("workspaceLimitReached", { limit: BW.maxWorkspaces }));
                return;
            }
            const input = { value: "" };
            const ok = Services.prompt.prompt(
                window, msg("newWorkspace"), msg("sidePanelNamePrompt"),
                input, null, {});
            const name = ok ? input.value.trim() : "";
            if (!name) return;
            if (BW.isNameTaken(name)) {
                Services.prompt.alert(window,
                    msg("nameTakenTitle"), msg("nameTakenMsg", { name }));
                return;
            }
            // v0.9.1: creation cap - createWorkspace returns null on refusal.
            const id = BW.createWorkspace(name);
            if (id) BW.switchWorkspace(id);
            else Services.prompt.alert(window,
                msg("newWorkspace"),
                msg("workspaceLimitReached", { limit: BW.maxWorkspaces }));
        });
        wsSection.appendChild(addWs);
        updateWorkspaceChecks();
    };

    // ---------------- workspace icon picker ----------------

    let ctxWsId = null;
    let ctxTargetId = null;

    const buildPickerRows = () => {
        wsPickerBody.replaceChildren();
        const P = pack();
        const icons = P ? P.all() : [];
        if (!icons.length) return;
        const ws = BW ? BW.listWorkspaces().find(w => w.id === ctxWsId) : null;
        const currentIcon = ws?.icon || null;
        for (let i = 0; i < icons.length; i += PICKER_COLS) {
            const row = el("hbox", { class: "baycat-picker-row" });
            for (const icon of icons.slice(i, i + PICKER_COLS)) {
                const btn = el("toolbarbutton", {
                    class: "baycat-rail-button baycat-picker-icon",
                    image: icon.url,
                    label: icon.label,
                    tooltiptext: icon.label,
                    ...(currentIcon === icon.id ? { checked: "true" } : {}),
                });
                btn.addEventListener("command", () => {
                    if (BW.setWorkspaceIcon(ctxWsId, icon.id)) {
                        log("Workspace", ctxWsId, "icon ->", icon.id);
                    } else {
                        log("setWorkspaceIcon rejected", icon.id);
                    }
                    wsPicker.hidePopup();
                });
                row.appendChild(btn);
            }
            wsPickerBody.appendChild(row);
        }
    };

    const wsMenu = el("menupopup", { id: "baycat-ws-context" });
    const wsChangeIcon = el("menuitem");
    const wsSep = el("menuseparator");
    const wsRename = el("menuitem");
    const wsMoveUp = el("menuitem");
    const wsMoveDown = el("menuitem");
    const wsSep2 = el("menuseparator");
    const wsDelete = el("menuitem");
    wsMenu.appendChild(wsChangeIcon);
    wsMenu.appendChild(wsSep);
    wsMenu.appendChild(wsRename);
    wsMenu.appendChild(wsMoveUp);
    wsMenu.appendChild(wsMoveDown);
    wsMenu.appendChild(wsSep2);
    wsMenu.appendChild(wsDelete);
    rail.appendChild(wsMenu);

    const wsPicker = el("panel", { id: "baycat-ws-picker" });
    const wsPickerBody = el("vbox", { id: "baycat-ws-picker-body" });
    wsPicker.appendChild(wsPickerBody);
    rail.appendChild(wsPicker);

    wsMenu.addEventListener("popupshowing", () => {
        const P = pack();
        const packReady = !!(P?.all && BW?.setWorkspaceIcon);
        const ws = BW ?
            BW.listWorkspaces().find(w => w.id === ctxWsId) : null;
        wsChangeIcon.setAttribute("label", msg("sidePanelChangeIcon"));
        if (packReady && ws) {
            wsChangeIcon.removeAttribute("disabled");
        } else {
            wsChangeIcon.setAttribute("disabled", "true");
        }

        wsRename.setAttribute("label", msg("sidePanelRenameWorkspace"));
        wsRename.removeAttribute("disabled");

        const list = BW ? BW.listWorkspaces() : [];
        const pos = list.findIndex(w => w.id === ctxWsId);
        wsMoveUp.setAttribute("label", msg("sidePanelMoveUp"));
        wsMoveDown.setAttribute("label", msg("sidePanelMoveDown"));
        if (pos > 0) wsMoveUp.removeAttribute("disabled");
        else wsMoveUp.setAttribute("disabled", "true");
        if (pos >= 0 && pos < list.length - 1) wsMoveDown.removeAttribute("disabled");
        else wsMoveDown.setAttribute("disabled", "true");

        wsDelete.setAttribute("label", msg("sidePanelDeleteWorkspace"));
        if (ctxWsId && BW && ctxWsId !== BW.defaultWorkspace) {
            wsDelete.removeAttribute("disabled");
        } else {
            wsDelete.setAttribute("disabled", "true");
        }
    });

    wsChangeIcon.addEventListener("command", () => {
        if (!ctxWsId) return;
        buildPickerRows();
        const wsBtn = wsSection.querySelector(`[data-baycat-ws="${ctxWsId}"]`);
        setTimeout(() => {
            const r = wsBtn ? wsBtn.getBoundingClientRect() : null;
            const x = r ?
                Math.round(window.mozInnerScreenX + r.right + 4) :
                -1;
            const y = r ?
                Math.round(window.mozInnerScreenY + r.top) :
                -1;
            wsPicker.openPopupAtScreen(x, y, false);
        }, 0);
    });

    wsDelete.addEventListener("command", () => {
        if (!ctxWsId || !BW) return;
        if (ctxWsId === BW.defaultWorkspace) return;
        const ws = BW.listWorkspaces().find(w => w.id === ctxWsId);
        if (!ws) return;
        const pressed = Services.prompt.confirmEx(
            window,
            msg("deleteConfirmTitle"),
            msg("deleteConfirmMsg", { name: ws.name }),
            Services.prompt.STD_YES_NO_BUTTONS,
            null, null, null, null, {}
        );
        if (pressed === 0) {
            const ok = BW.deleteWorkspace(ctxWsId);
            log(ok ? `Workspace ${ctxWsId} deleted.` :
                `Workspace ${ctxWsId} could not be deleted.`);
        }
    });

    wsRename.addEventListener("command", () => {
        if (!ctxWsId || !BW) return;
        const ws = BW.listWorkspaces().find(w => w.id === ctxWsId);
        if (!ws) return;
        let name = null;
        const ask = initial => {
            const input = { value: initial || "" };
            const ok = Services.prompt.prompt(
                window, msg("sidePanelRenameWorkspace"),
                msg("sidePanelNamePrompt"), input, null, {});
            return ok ? input.value.trim() : null;
        };
        name = ask(ws.name);
        while (name && BW.isNameTaken(name, ctxWsId)) {
            Services.prompt.alert(window,
                msg("nameTakenTitle"), msg("nameTakenMsg", { name }));
            name = ask(name);
        }
        if (!name || name === ws.name.trim()) return;
        BW.renameWorkspace(ctxWsId, name);
    });

    wsMoveUp.addEventListener("command", () => {
        if (!ctxWsId) return;
        BW.moveWorkspaceRelative(ctxWsId, -1);
    });

    wsMoveDown.addEventListener("command", () => {
        if (!ctxWsId) return;
        BW.moveWorkspaceRelative(ctxWsId, 1);
    });

    // ---------------- panel host ----------------

    const browsers = new Map();
    const progressListeners = new Map();

    const dropProgressListener = b => {
        const pl = progressListeners.get(b);
        if (!pl) return;
        try { b.webProgress.removeProgressListener(pl); } catch (e) {}
        progressListeners.delete(b);
    };

    const pruneBrowsers = keepIds => {
        for (const [id, b] of browsers) {
            if (!keepIds.has(id)) {
                dropProgressListener(b);
                try { b.remove(); } catch (e) {}
                browsers.delete(id);
            }
        }
    };

    const quickWidths = () => {
        try {
            const o = JSON.parse(
                Services.prefs.getStringPref(QWIDTHS_PREF, "{}"));
            return o && typeof o === "object" ? o : {};
        } catch (e) { return {}; }
    };
    const setQuickWidth = (id, w) => {
        const o = quickWidths();
        if (w === null) delete o[id];
        else o[id] = clampWidth(Math.round(w));
        Services.prefs.setStringPref(QWIDTHS_PREF, JSON.stringify(o));
    };
    // One width rule for every panel kind: recorded width, else default.
    const recordedWidthFor = panel => {
        if (panel.id === DYNAMIC_ID || panel.id === QUICK_NOTES_ID) {
            const w = quickWidths()[panel.id];
            return Number.isFinite(w) ? clampWidth(w) : null;
        }
        if (stockById(panel.id)) return stockWidth(panel.id);
        return Number.isFinite(panel.width) ? panel.width : null;
    };
    const widthFor = panel => {
        const w = recordedWidthFor(panel);
        return w === null ? defaultWidth() : clampWidth(w);
    };
    const recordWidth = (id, w) => {
        if (id === DYNAMIC_ID || id === QUICK_NOTES_ID) setQuickWidth(id, w);
        else if (stockById(id)) writeStockWidth(id, w);
        else {
            const panels = parsePanels();
            const p = panels.find(x => x.id === id);
            if (p) { p.width = clampWidth(Math.round(w)); writePanels(panels); }
        }
    };
    const clearWidth = id => {
        if (id === DYNAMIC_ID || id === QUICK_NOTES_ID) setQuickWidth(id, null);
        else if (stockById(id)) writeStockWidth(id, null);
        else {
            const panels = parsePanels();
            const p = panels.find(x => x.id === id);
            if (p) { delete p.width; writePanels(panels); }
        }
    };
    const applyWidth = panel => {
        panelBox.style.width = widthFor(panel) + "px";
    };

    const quickZooms = () => {
        try {
            const o = JSON.parse(
                Services.prefs.getStringPref(ZOOM_PREF, "{}"));
            return o && typeof o === "object" ? o : {};
        } catch (e) { return {}; }
    };
    const setQuickZoom = (id, z) => {
        const o = quickZooms();
        if (z === null) delete o[id];
        else o[id] = clampZoom(z);
        Services.prefs.setStringPref(ZOOM_PREF, JSON.stringify(o));
    };
    const recordedZoomFor = panel => {
        if (panel.id === DYNAMIC_ID || panel.id === QUICK_NOTES_ID) {
            const z = quickZooms()[panel.id];
            return Number.isFinite(z) ? clampZoom(z) : null;
        }
        if (stockById(panel.id)) return null;
        return Number.isFinite(panel.zoom) ? clampZoom(panel.zoom) : null;
    };
    const recordZoom = (id, z) => {
        if (id === DYNAMIC_ID || id === QUICK_NOTES_ID) setQuickZoom(id, z);
        else if (stockById(id)) return;
        else {
            const panels = parsePanels();
            const p = panels.find(x => x.id === id);
            if (p) {
                if (z === null) delete p.zoom;
                else p.zoom = clampZoom(z);
                writePanels(panels);
            }
        }
    };
    const clearZoom = id => recordZoom(id, null);
    // fullZoom lives on the browsing context; a browser without one yet is
    // re-applied on first load (same shape as applyUA).
    const applyZoom = (panel, b) => {
        const z = recordedZoomFor(panel);
        if (z === null) return;
        try {
            if (b?.browsingContext) b.fullZoom = z;
        } catch (e) {}
    };
    const stepZoom = (id, dir) => {
        const panel = allPanels().find(p => p.id === id);
        if (!panel) return;
        const cur = recordedZoomFor(panel) ?? 1;
        let i = ZOOM_VALUES.findIndex(v => v >= cur);
        if (i < 0) i = ZOOM_VALUES.length - 1;
        const next = ZOOM_VALUES[Math.min(ZOOM_VALUES.length - 1,
            Math.max(0, i + dir))];
        recordZoom(id, next);
        const b = browsers.get(id);
        if (b && activeId() === id) {
            try { if (b.browsingContext) b.fullZoom = next; } catch (e) {}
        }
    };

    const loadInto = (b, panel, url) => {
        if (panel.kind === "chrome") {
            b.setAttribute("src", url);
            return;
        }
        // v0.9.5: the browser's container is fixed at CONSTRUCTION -
        // getBrowserFor stamps the lowercase usercontextid attribute
        // before appendChild (XUL attribute names are case-sensitive;
        // camelCase is a different attribute and is ignored - verified
        // live). Load options cannot retarget a live context: the v0.9.4
        // attempt logged its id but left the context at 0 and the
        // wrong-container machinery still cancelled the load.
        const uri = Services.io.newURI(url);
        b.fixupAndLoadURIString(url, {
            triggeringPrincipal: Services.scriptSecurityManager.createContentPrincipal(uri, {}),
        });
    };

    let navSaveTimer = null;
    const persistCurrentURL = panelId => {
        if (navSaveTimer) clearTimeout(navSaveTimer);
        navSaveTimer = setTimeout(() => {
            const b = browsers.get(panelId);
            if (!b) return;
            let url = null;
            try { url = b.currentURI?.spec; } catch (e) {}
            if (!url || url === "about:blank") return;
            // v0.8.6: parsePanels(), NOT allPanels() - the latter merges in
            // the stock panels, which pass normalise and got written into
            // the store as junk "browser" entries on every persist.
            const panels = parsePanels();
            const p = panels.find(x => x.id === panelId);
            if (p && p.currentURL !== url) {
                p.currentURL = url;
                writePanels(panels);
            }
        }, 500);
    };

    // ---------------- favicon heal (web panels only) ----------------

    const getPlacesUtils = () => {
        try {
            if (typeof PlacesUtils !== "undefined") return PlacesUtils;
        } catch (e) {}
        try {
            return ChromeUtils.importESModule(
                "resource://gre/modules/PlacesUtils.sys.mjs").PlacesUtils;
        } catch (e) {
            return null;
        }
    };

    const FAVICON_RETRY_DELAYS = [2000, 5000, 10000, 20000, 40000, 60000];
    const faviconHealGen = new Map();

    const buttonForPanel = id =>
        panelSection.querySelector(`[data-baycat-panel="${id}"]`);

    const persistFavicon = (panelId, spec) => {
        // v0.9.8: the Quick Panel's rail button is a FIXED glyph - the
        // favicon machinery never touches its button or store entry.
        if (panelId === DYNAMIC_ID) return;
        // v0.8.6: parsePanels(), NOT allPanels() - same junk-entry bug as
        // persistCurrentURL.
        const panels = parsePanels();
        const p = panels.find(x => x.id === panelId);
        if (!p || p.favicon === spec) return;
        p.favicon = spec;
        writePanels(panels);
        log("favicon persisted for", panelId, "->", spec);
    };

    const setPanelIcon = (panelId, spec) => {
        if (panelId === DYNAMIC_ID) return; // v0.9.8: fixed glyph
        const btn = buttonForPanel(panelId);
        if (btn) btn.setAttribute("image", spec);
        persistFavicon(panelId, spec);
    };

    // v0.9.0: panels register favicons into Places themselves - panel
    // loads never write to the favicon DB (that's tab-driven), so
    // never-visited sites had nothing for page-icon: to find.
    // setFaviconForPage keys the icon so the NATIVE page-icon: lookup
    // resolves it; the persisted entry then paints it on every build.
    // Fetching follows redirects, so response.url is the post-redirect
    // URL (the key Places/the heal actually query).

    const HTML_CAP = 262144; // 256 KB: a head is all the icon link needs
    const FETCH_TIMEOUT_MS = 8000;
    const iconSpecFromPage = async pageSpec => {
        const ctrl = new AbortController();
        const timer = setTimeout(() => ctrl.abort(), FETCH_TIMEOUT_MS);
        let resp, html;
        try {
            resp = await window.fetch(pageSpec,
                { credentialless: true, signal: ctrl.signal });
            if (!resp.ok) return null;
            const len = parseInt(resp.headers.get("content-length") || "0", 10);
            if (len > HTML_CAP) return null;
            html = (await resp.text()).slice(0, HTML_CAP);
        } catch (e) {
            log("iconSpec: fetch failed for", pageSpec, e);
            return null;
        } finally {
            clearTimeout(timer);
        }
        const link = html.match(
            /<link\b[^>]*\brel\s*=\s*["'](?:shortcut\s+)?icon["'][^>]*>/i)?.[0];
        const href = link?.match(/\bhref\s*=\s*["']([^"']+)["']/i)?.[1];
        if (!href) return null;
        return { finalURL: resp.url, iconURL: new URL(href, resp.url).href };
    };

    const bytesToDataURL = (bytes, mime) => {
        let bin = "";
        const CHUNK = 0x8000;
        for (let i = 0; i < bytes.length; i += CHUNK) {
            bin += String.fromCharCode.apply(null, bytes.subarray(i, i + CHUNK));
        }
        return "data:" + (mime || "image/png") + ";base64," + btoa(bin);
    };

    // v0.13.1: setFaviconForPage's backend (FetchPageInfo in
    // FaviconHelpers.cpp) bails NS_ERROR_NOT_AVAILABLE when the page has
    // no Places row - remote panel browsers never create one (docshell
    // global-history exclusion), so never-visited panels failed. Seed a
    // real TRANSITION_LINK visit for each key first: the panel load is a
    // genuine visit, this only records it.
    const ensurePlacesRow = async (PU, specs) => {
        for (const key of [...new Set(specs)]) {
            try {
                if (await PU.history.fetch(key)) continue;
            } catch (e) {
                log("favicon seed: fetch failed for", key, e);
                continue;
            }
            try {
                await PU.history.insert({
                    url: key,
                    visits: [{
                        transition: Ci.nsINavHistoryService.TRANSITION_LINK
                    }]
                });
                log("favicon seed: visit inserted for", key);
            } catch (e) {
                log("favicon seed: insert failed for", key, e);
            }
        }
    };

    const registerPanelFavicon = async (panelId, pageSpec) => {

        if (panelId === DYNAMIC_ID) return false; // v0.9.8: fixed glyph - no fetch, no register

        try {
            const loc = await iconSpecFromPage(pageSpec);
            if (!loc) {
                log("favicon register: no link icon on", pageSpec);
                return false;
            }
            const img = await window.fetch(loc.iconURL, { credentialless: true });
            if (!img.ok) {
                log("favicon register: icon fetch failed", img.status);
                return false;
            }
            const blob = await img.blob();
            if (blob.size > 65536) { // nsIFaviconService::MAX_FAVICON_BUFFER_SIZE
                log("favicon register: icon too big", blob.size);
                return false;
            }
            const dataURL = bytesToDataURL(
                new Uint8Array(await blob.arrayBuffer()), blob.type);
            const PU = getPlacesUtils();
            if (!PU?.favicons?.setFaviconForPage) {
                log("favicon register: setFaviconForPage unavailable");
                return false;
            }
            if (!PU.history?.fetch || !PU.history?.insert) {
                log("favicon register: history API unavailable");
            } else {
                await ensurePlacesRow(PU, [pageSpec, loc.finalURL]);
            }
            // Register under BOTH keys: the stored homeURL (what the rail
            // button's build-time page-icon: lookup uses) and the final
            // post-redirect URL (what the heal and page loads query).
            for (const key of [...new Set([pageSpec, loc.finalURL])]) {
                await PU.favicons.setFaviconForPage(
                    Services.io.newURI(key),
                    Services.io.newURI(loc.iconURL),
                    Services.io.newURI(dataURL));
            }
            persistFavicon(panelId, "page-icon:" + loc.finalURL);
            log("favicon registered for", panelId, "->", loc.iconURL);
            return true;
        } catch (e) {
            log("favicon register failed for", panelId, ":", e);
            return false;
        }
    };

    // v0.8.2: rewritten around PU.favicons.getFaviconForPage (promise).
    // v0.12.5: generation-guarded - a newer heal for the same panel (or a
    // disable) supersedes any still-running ladder at its next sleep wake.
    const faviconHealCancel = new Map();
    const healFavicon = async (panelId, b) => {
        let spec = null;
        try { spec = b.currentURI?.spec; } catch (e) {}
        if (!spec || spec === "about:blank") return;
        const uri = b.currentURI;
        const gen = (faviconHealGen.get(panelId) || 0) + 1;
        faviconHealGen.set(panelId, gen);
        const prev = faviconHealCancel.get(panelId);
        if (prev) prev();
        const PU = getPlacesUtils();
        if (!PU?.favicons?.getFaviconForPage) {
            log("favicon heal: getFaviconForPage unavailable.");
            return;
        }

        const superseded = () => faviconHealGen.get(panelId) !== gen;
        try {
            for (let step = 0; step <= FAVICON_RETRY_DELAYS.length; step++) {
                if (superseded()) {
                    log("favicon heal superseded for", spec, "- aborting ladder.");
                    return;
                }
                let icon = null;
                try { icon = await PU.favicons.getFaviconForPage(uri); } catch (e) { log("favicon heal query failed:", e); }
                if (superseded()) return; // died mid-await: don't write a stale icon
                if (icon?.uri?.spec) {
                    setPanelIcon(panelId, icon.uri.spec);
                    log("favicon set for", spec, "->", icon.uri.spec);
                    return;
                }
                if (step < FAVICON_RETRY_DELAYS.length) {
                    await new Promise(r => {
                        const timer = setTimeout(r, FAVICON_RETRY_DELAYS[step]);
                        faviconHealCancel.set(panelId, () => {
                            clearTimeout(timer);
                            r();
                        });
                    });
                    faviconHealCancel.delete(panelId);
                }
            }
            if (superseded()) return;
            log("favicon heal: Places has no icon for", spec,
                "- trying direct registration.");
            registerPanelFavicon(panelId, spec);
        } finally {
            faviconHealCancel.delete(panelId);
        }
    };

    // ---------------- download progress adornment (v0.13.2) ----------------
    // Self-contained block (extraction candidate if the manager is ever
    // sub-modularised): registers a view on the native indicator-data
    // provider and paints the aggregate percentComplete onto the
    // downloads rail button's reload-class fill. The provider notifies
    // by plain property assignment, so a setter is the hook - the same
    // technique as the native toolbar indicator. Idle (percent -1)
    // paints 0%: the track's empty fill shows nothing visible.
    // buildPanelSection calls initDlProgress on every rebuild; the guard
    // keeps exactly one view registered for the window's lifetime.
    const dlProgress = { view: null, last: 0 };

    const paintDlFill = pct => {
        for (const p of panelSection.querySelectorAll(
            '.baycat-reload-bar[data-baycat-panel="downloads"]')) {
            // Native hidden discipline: attribute on at 0%, off above it.
            if (pct) p.removeAttribute("hidden");
            else p.setAttribute("hidden", "true");
            setBar(p, pct);
        }
    };

    const initDlProgress = () => {
        if (dlProgress.view) return;
        try {
            const { DownloadsCommon } = ChromeUtils.importESModule(
                "moz-src:///browser/components/downloads/DownloadsCommon.sys.mjs");
            log("download progress view registered.");
            dlProgress.view = {
                onDownloadAdded() {},
                onDownloadChanged() {},
                onDownloadRemoved() {},
                get percentComplete() { return dlProgress.last; },
                set percentComplete(v) {
                    const pct = v >= 0 ? v : 0;
                    if (pct === dlProgress.last) return;
                    dlProgress.last = pct;
                    paintDlFill(pct);
                },
                set attention(v) {},
                set hasDownloads(v) {},
            };
            DownloadsCommon.getIndicatorData(window).addView(dlProgress.view);
        } catch (e) {
            log("download progress view unavailable:", e);
        }
    };

    const unloadDlProgress = () => {
        if (!dlProgress.view) return;
        try {
            const { DownloadsCommon } = ChromeUtils.importESModule(
            "moz-src:///browser/components/downloads/DownloadsCommon.sys.mjs");
            DownloadsCommon.getIndicatorData(window)
                .removeView(dlProgress.view);
        } catch (e) { /* provider already gone */ }
        dlProgress.view = null;
    };

    // ---------------- auto-reload engine (v0.11.4) ----------------

    // Schedule state, keyed on panel id: epoch ms of the last fire and
    // of the next. Deliberately NOT tied to any button object — bars
    // are re-attached statelessly on every rebuild and painted off
    // this Map alone.
    const nextFire = new Map();
    const lastFire = new Map();
    let reloadTicker = null;

    const reloadIntervalMs = p =>
        Math.max(RELOAD_MIN_INTERVAL, p.autoReload * 60 * 1000);

    const armReload = (panelId, p, from = Date.now()) => {
        lastFire.set(panelId, from);
        nextFire.set(panelId, from + reloadIntervalMs(p));
    };

    const disarmReload = panelId => {
        nextFire.delete(panelId);
        lastFire.delete(panelId);
    };

    // Aligns the schedule with the store. Called from buildPanelSection
    // on every rebuild, so add/remove/change all converge here.
    const syncReloadSchedules = () => {
        const live = new Map(
            parsePanels().filter(p => p.autoReload > 0).map(p => [p.id, p]));
        for (const id of [...nextFire.keys()]) {
            if (!live.has(id)) disarmReload(id);
        }
        for (const [id, p] of live) {
            if (!nextFire.has(id)) armReload(id, p);
        }
    };

    const paintReloadBars = now => {
        if (!nextFire.size) return;
        for (const p of panelSection.querySelectorAll(".baycat-reload-bar")) {
            const id = p.getAttribute("data-baycat-panel");
            const fire = nextFire.get(id);
            if (fire === undefined) continue;
            const start = lastFire.get(id) ?? fire;
            const total = fire - start;
            const frac = total > 0 ?
                Math.min(1, Math.max(0, (fire - now) / total)) : 0;
            setBar(p, Math.round(frac * 100));
        }
    };

    const tickReload = () => {
        const now = Date.now();
        for (const id of [...nextFire.keys()]) {
            if (now < nextFire.get(id)) continue;
            const panel = parsePanels().find(p => p.id === id);
            if (!panel || !(panel.autoReload > 0)) { disarmReload(id); continue; }
            let b = browsers.get(id);
            if (!b) {
                // Reload-even-hidden: a panel on schedule that was never
                // opened still gets its browser — built hidden, loaded,
                // and the fresh load IS this cycle's refresh.
                b = getBrowserFor(panel);
                loadInto(b, panel, panel.currentURL || panel.homeURL);
                armReload(id, panel, now);
                continue;
            }
            try { b.reload(); } catch (e) { log("auto-reload failed:", id, e); }
            armReload(id, panel, now);
        }
        paintReloadBars(now);
    };

    const syncReloadTicker = () => {
        if (enabled() &&
            parsePanels().some(p => p.autoReload > 0)) {
            if (!reloadTicker) {
                reloadTicker = setInterval(tickReload, RELOAD_TICK_MS);
            }
        } else if (reloadTicker) {
            clearInterval(reloadTicker);
            reloadTicker = null;
        }
    };

    // Full teardown for the disable path: kill the ticker, forget every
    // schedule, and destroy all panel browsers - a feature switched off
    // must not keep hidden remote frames loading on a timer.
    const stopReloadEngine = () => {
        if (reloadTicker) {
            clearInterval(reloadTicker);
            reloadTicker = null;
        }
        for (const id of [...nextFire.keys()]) disarmReload(id);
        activeBrowser = null;
        pruneBrowsers(new Set());
        // Also cut any winding-down favicon heal ladders: supersede every
        // panel's generation and fire any pending sleep's cancel so the
        // ladder wakes immediately instead of after its remaining delay.
        for (const id of [...faviconHealGen.keys()]) {
            faviconHealGen.set(id, (faviconHealGen.get(id) || 0) + 1);
        }
        for (const [id, cancel] of [...faviconHealCancel]) {
            try { cancel(); } catch (e) {}
            faviconHealCancel.delete(id);
        }
    };

    // v0.9.5: resolve the panel URL's container BEFORE construction.
    // A browser's context (cookie jar) is fixed at birth; the lowercase
    // usercontextid attribute is the spell Gecko reads.
    const containerIdFor = panel => {
        try {
            const id = window.BaycatContainers?.containerForURL?.(
                panel.currentURL || panel.homeURL);
            return id || 0;
        } catch (e) {
            return 0;
        }
    };

    const getBrowserFor = panel => {
        const wantId = panel.kind === "web" ? containerIdFor(panel) : 0;

        const existing = browsers.get(panel.id);
        if (existing) {
            const placeholderBorn =
                existing.getAttribute("data-baycat-placeholder") === "true";
            let haveId = 0;
            try {
                haveId = parseInt(existing.getAttribute("usercontextid"), 10) || 0;
            } catch (e) {}
            if (panel.kind === "web" && placeholderBorn) {
                // v0.9.6: the placeholder browser must never serve real web
                // content — destroy it so a clean web browser is born.
                dropProgressListener(existing);
                try { existing.remove(); } catch (e) {}
                browsers.delete(panel.id);
                if (activeBrowser === existing) activeBrowser = null;
                log("panel", panel.id, ": placeholder rebuilt for web content");
            } else if (panel.placeholder && !placeholderBorn) {
                // v0.11.2: the mirror rule — a web frame must never serve
                // the placeholder; destroy it so a chrome frame is born.
                dropProgressListener(existing);
                try { existing.remove(); } catch (e) {}
                browsers.delete(panel.id);
                if (activeBrowser === existing) activeBrowser = null;
                log("panel", panel.id, ": web frame rebuilt for placeholder");
            } else if (haveId === wantId) {
                return existing;
            } else {
                dropProgressListener(existing);
                try { existing.remove(); } catch (e) {}
                browsers.delete(panel.id);
                if (activeBrowser === existing) activeBrowser = null;
                log("panel", panel.id, ": container", haveId, "->", wantId,
                    "- rebuilding browser");
            }
        }

        const b = el("browser", { flex: "1", hidden: "true" });

        if (panel.placeholder) {
            b.setAttribute("data-baycat-placeholder", "true");
        }

        if (panel.kind === "chrome") {
            b.setAttribute("autoscroll", "false");
            b.setAttribute("disablehistory", "true");
            b.setAttribute("disablefullscreen", "true");
            b.setAttribute("tooltip", "aHTMLTooltip");
        } else {
            b.setAttribute("type", "content");
            b.setAttribute("maychangeremoteness", "true");
            b.setAttribute("remote", "true");
            b.setAttribute("nodefaultsrc", "true");
            if (wantId) {
                // LOWERCASE - do not camelCase; see the v0.9.4 lesson.
                b.setAttribute("usercontextid", String(wantId));
                log("browser for", panel.id, "born in container", wantId);
            }
        }

        b.addEventListener("DOMTitleChanged", () => {
            updateTitleFromBrowser(b);
            refreshDim();
        });

        const onPanelLoad = () => {
            updateTitleFromBrowser(b);
            refreshDim();
            if (panel.placeholder) writePlaceholderText(panel, b);
            if (panel.kind === "web") {
                persistCurrentURL(panel.id);
                try { healFavicon(panel.id, b); } catch (e) { log("favicon heal failed:", e); }
            }
        };

        const progressListener = {
            QueryInterface: ChromeUtils.generateQI([
                "nsIWebProgressListener",
                "nsISupportsWeakReference",
            ]),
            onStateChange(progress, request, flags) {
                if (flags & Ci.nsIWebProgressListener.STATE_STOP &&
                    flags & Ci.nsIWebProgressListener.STATE_IS_NETWORK) {
                    onPanelLoad();
                }
            },
        };
        progressListeners.set(b, progressListener);

        let webProgTries = 0;
        const attachWebProgress = () => {
            if (browsers.get(panel.id) !== b) return;
            try {
                b.webProgress.addProgressListener(progressListener,
                    Ci.nsIWebProgress.NOTIFY_STATE_DOCUMENT);
                log("web progress listener attached for", panel.id);
            } catch (e) {
                if (++webProgTries < 20) setTimeout(attachWebProgress, 250);
                else log("web progress listener never attached for", panel.id, e);
            }
        };
        attachWebProgress();

        panelBox.appendChild(b);
        browsers.set(panel.id, b);
        return b;
    };

    const showPanel = panel => {
        if (panel.kind === "chrome") installContextMenuShim();

        for (const b of browsers.values()) b.hidden = true;
        const b = getBrowserFor(panel);
        b.hidden = false;
        activeBrowser = b;

        const isChrome = panel.kind === "chrome";
        const isUAHost = !isChrome && panel.id !== DYNAMIC_ID;
        btnBack.hidden = isChrome;
        btnForward.hidden = isChrome;
        btnHome.hidden = isChrome;
        btnReload.hidden = isChrome;
        btnUA.hidden = !isUAHost;

        // Active-panel state first: updateTitleFromBrowser's fallback
        // resolves the panel via activeId(), which reads this attribute.
        panelBox.hidden = false;
        panelBox.removeAttribute("collapsed");
        splitter.hidden = floatMode();
        panelBox.setAttribute("data-active-panel", panel.id);
        syncStockExtraButtons(panel.id);

        applyWidth(panel);
        applyZoom(panel, b);
        updateTitleFromBrowser(b);

        // v0.9.4: load whenever the browser's URL differs from the
        // panel's currentURL, not merely when it is blank — a reopen
        // after a failed/diverted load used to show whatever stale
        // page the browser held, silently.
        const wanted = panel.currentURL || panel.homeURL;
        let cur = "";
        try { cur = b.currentURI?.spec || ""; } catch (e) {}
        // Set the UA override BEFORE the load initiates: fixupAndLoadURIString
        // commits the request headers at initiation, so a mid-flight
        // customUserAgent change (the old ordering) never reached the first
        // load - panels booted with the desktop UA despite mobile being
        // stored, fixed only by the next manual toggle.
        if (isUAHost) {
            try {
                const want = wantsDesktop(panel) ? "" : (mobileUA() || "");
                if (b.browsingContext) b.browsingContext.customUserAgent = want;
            } catch (e) {}
        }
        if (cur !== wanted) loadInto(b, panel, wanted);

        // v0.9.7: chrome-type loads may never emit the STATE_STOP the
        // progress listener gates on, so the placeholder write is fired
        // from HERE with its own retry loop, independent of progress
        // events. The onPanelLoad hook stays as belt-and-braces.
        if (panel.placeholder) writePlaceholderText(panel, b);

        if (isUAHost) {
            applyUA(panel, b);
            syncUAButton(panel);
        }

        // v0.8.5: the web-progress listener may attach AFTER the first
        // STATE_STOP, so the opening load never heals. Fire directly.
        if (panel.kind === "web") {
            setTimeout(() => {
                try { healFavicon(panel.id, b); } catch (e) { log("favicon heal failed:", e); }
            }, 3000);
        }

        refreshDim();
        startDimPoller();
        updatePanelChecks();
    };

    const hidePanel = () => {
        stopDimPoller();
        activeBrowser = null;
        panelBox.hidden = true;
        splitter.hidden = true;
        panelBox.removeAttribute("data-active-panel");
        syncStockExtraButtons(null);
        refreshDim();
        updatePanelChecks();
    };

    // v0.9.6: Quick Panel entry point — placeholder when blank, real
    // content otherwise. sendToDynamicPanel still owns the minting.
    const showDynamicPanel = () => {
        const entry = dynamicEntry();
        showPanel(dynamicBlank(entry) ? placeholderPanel() : entry);
    };

    const quickNotesEnabled = () =>
        Services.prefs.getBoolPref(QN_PREF, true);

    // Chrome-typed browser per the v0.7.2 lesson: no type="content".
    const quickNotesPanel = () => ({
        id: QUICK_NOTES_ID,
        kind: "chrome",
        name: msg("quickNotesTitle"),
        homeURL: QUICK_NOTES_URL,
        currentURL: QUICK_NOTES_URL,
    });

    const showQuickNotesPanel = () => {
        showPanel(quickNotesPanel());
    };

    const syncClearButton = () => {
        const b = browsers.get(DYNAMIC_ID);
        const contentShowing =
            dynamicEnabled() &&
            activeId() === DYNAMIC_ID &&
            !!b &&
            b.getAttribute("data-baycat-placeholder") !== "true";
        if (contentShowing) btnClear.removeAttribute("hidden");
        else btnClear.setAttribute("hidden", "true");
    };

    const updatePanelChecks = () => {
        const id = activeId();
        for (const btn of panelSection.querySelectorAll("[data-baycat-panel]")) {
            btn.setAttribute("checked",
                btn.getAttribute("data-baycat-panel") === id ? "true" : "false");
        }
        syncClearButton();
    };

    // ---------------- middle section: stock + web panels ----------------

    const allPanels = () => {
        const stock = visibleStock().map(s => ({
            id: s.id,
            kind: "chrome",
            homeURL: s.url,
            currentURL: s.url,
            stock: true,
            labelKey: s.labelKey,
            icon: s.icon,
        }));
        const web = parsePanels();
        const panels = [...stock, ...web];
        // v0.9.6: the dynamic slot exists even before the first send, so
        // the placeholder browser survives pruneBrowsers.
        if (dynamicEnabled() && !web.some(p => p.id === DYNAMIC_ID)) {
            panels.push(placeholderPanel());
        }
        if (quickNotesEnabled() && !panels.some(p => p.id === QUICK_NOTES_ID)) {
            panels.push(quickNotesPanel());
        }
        return panels;
    };

    const buildPanelSection = () => {
        installTabPanelMenuItem();
        panelSection.replaceChildren();
        const now = Date.now();

        for (const stock of visibleStock()) {
            const STOCK_KEYS = {
                bookmarks: "KeyB",
                history: "KeyH",
                downloads: "KeyD",
                syncedtabs: "KeyS",
                opentabs: "KeyT",
            };
            const btn = el("toolbarbutton", {
                class: "baycat-rail-button",
                label: msg(stock.labelKey),
                image: stock.icon,
                tooltiptext: msg(stock.labelKey) + keySuffix(STOCK_KEYS[stock.id]),
                "data-baycat-panel": stock.id,
                "data-baycat-stock": "true",
                context: "baycat-webpanel-context",
            });
            btn.addEventListener("command", () => {
                const panel = allPanels().find(p => p.id === stock.id);
                if (activeId() === stock.id) hidePanel();
                else if (panel) showPanel(panel);
            });
            // Same wrap/track/fill anatomy as the auto-reload buttons;
            // the downloads fill is driven by the progress view (below).
            // Reusing the reload classes means the paint is identical
            // by construction.
            const wrap = el("hbox", { class: "baycat-rail-button-wrap" });
            wrap.appendChild(btn);
            if (stock.id === "downloads") {
                // Idle (0%): hidden until progress exists to show.
                const p = bar();
                p.setAttribute("data-baycat-panel", stock.id);
                p.setAttribute("aria-label", msg(stock.labelKey));
                setBar(p, dlProgress.last);
                if (!dlProgress.last) p.setAttribute("hidden", "true");
                wrap.appendChild(p);
            }
            panelSection.appendChild(wrap);
        }

        if (visibleStock().length &&
            (parsePanels().length || dynamicEnabled())) {
            panelSection.appendChild(el("menuseparator", { orient: "horizontal" }));
        }

        // v0.9.9: the Quick Panel button renders FIRST among the
        // web-panel entries — its historical v0.9.3 position. Web panels
        // added later land BELOW it, as before the v0.9.6 dedicated-button
        // refactor moved it after the loop.
        if (dynamicEnabled()) {
            const dynBtn = el("toolbarbutton", {
                class: "baycat-rail-button",
                label: msg("dynamicPanelTitle"),
                image: DYNAMIC_ICON,
                tooltiptext: msg("dynamicPanelTitle") + keySuffix("KeyO") + "/" + keySuffix("KeyQ"),
                "data-baycat-panel": DYNAMIC_ID,
                context: "baycat-webpanel-context",
            });
            dynBtn.addEventListener("command", () => {
                if (activeId() === DYNAMIC_ID) hidePanel();
                else showDynamicPanel();
            });
            panelSection.appendChild(dynBtn);
        }

        // Quick Notes rail entry: module-owned chrome panel, built by the
        // manager like the other chrome panels, gated on its own pref.
        if (quickNotesEnabled()) {
            const qnBtn = el("toolbarbutton", {
                class: "baycat-rail-button",
                label: msg("quickNotesTitle"),
                image: QUICK_NOTES_ICON,
                tooltiptext: msg("quickNotesTitle") + keySuffix("KeyN"),
                "data-baycat-panel": QUICK_NOTES_ID,
                context: "baycat-webpanel-context",
            });
            qnBtn.addEventListener("command", () => {
                if (activeId() === QUICK_NOTES_ID) hidePanel();
                else showQuickNotesPanel();
            });
            panelSection.appendChild(qnBtn);
        }

        for (const panel of parsePanels()) {
            if (panel.id === DYNAMIC_ID) continue; // dedicated button above
            const btn = el("toolbarbutton", {
                class: "baycat-rail-button",
                label: labelFor(panel) + reloadSuffix(panel),
                image: panel.favicon || "page-icon:" + panel.homeURL,
                tooltiptext: tooltipFor(panel),
                "data-baycat-panel": panel.id,
                context: "baycat-webpanel-context",
            });

            btn.addEventListener("command", () => {
                if (activeId() === panel.id) hidePanel();
                else showPanel(panel);
            });

            // Reload bar wrapper
            const wrap = el("hbox", { class: "baycat-rail-button-wrap" });
            wrap.appendChild(btn);

            if (panel.autoReload > 0) {
                // Born with the true remaining fraction: mid-cycle
                // rebuilds must not flash at the 0% baseline
                // (the anti-flash fix covers fresh arms only).
                const p = bar();
                p.setAttribute("data-baycat-panel", panel.id);
                p.setAttribute("aria-label", labelFor(panel) + reloadSuffix(panel));
                const fire = nextFire.get(panel.id);
                if (fire !== undefined) {
                    const start = lastFire.get(panel.id) ?? fire;
                    const total = fire - start;
                    const frac = total > 0 ?
                        Math.min(1, Math.max(0, (fire - now) / total)) : 0;
                    setBar(p, Math.round(frac * 100));
                }
                wrap.appendChild(p);
            }
            panelSection.appendChild(wrap);
        }

        const addBtn = el("toolbarbutton", {
            class: "baycat-rail-button",
            label: msg("sidePanelAddTitle"),
            image: "chrome://global/skin/icons/plus.svg",
            tooltiptext: msg("sidePanelAddTitle"),
        });

        addBtn.addEventListener("command", () => {
            // v0.9.2: refuse at the button, before asking for a URL.
            if (parsePanels().length >= MAX_WEBPANELS) {
                Services.prompt.alert(window,
                    msg("sidePanelAddTitle"),
                    msg("sidePanelLimitReached", { limit: MAX_WEBPANELS }));
                return;
            }
            const urlIn = { value: "" };
            const okUrl = Services.prompt.prompt(
                window, msg("sidePanelAddTitle"),
                msg("sidePanelAddPrompt"), urlIn, null, {});
            if (!okUrl) return;
            // v0.9.1: validate the URL ourselves so a null from addWebPanel
            // can only mean "limit reached", never "invalid URL".
            const url = normaliseURL(urlIn.value);
            if (!url) {
                Services.prompt.alert(window,
                    msg("sidePanelAddTitle"), msg("sidePanelInvalidURL"));
                return;
            }
            const id = api.addWebPanel(url);
            const panel = parsePanels().find(p => p.id === id);
            if (panel) showPanel(panel);
        });


        panelSection.appendChild(addBtn);

        syncReloadSchedules();
        initDlProgress();
        syncReloadTicker();

        pruneBrowsers(new Set(allPanels().map(p => p.id)));
    };

    // ---------------- bottom section ----------------

    const buildBottomSection = () => {
        bottomSection.replaceChildren();
        const extBtn = el("toolbarbutton", {
            class: "baycat-rail-button",
            label: msg("sidePanelExtensions"),
            image: "chrome://mozapps/skin/extensions/extension.svg",
            tooltiptext: msg("sidePanelExtensions"),
        });
        extBtn.addEventListener("command", () => {
            window.BrowserAddonUI?.openAddonsMgr("addons://list/extension");
        });
        bottomSection.appendChild(extBtn);
        const settingsBtn = el("toolbarbutton", {
            class: "baycat-rail-button",
            label: msg("sidePanelSettings"),
            image: "chrome://global/skin/icons/settings.svg",
            tooltiptext: msg("sidePanelSettings"),
        });
        settingsBtn.addEventListener("command", () => window.openPreferences());
        bottomSection.appendChild(settingsBtn);
    };

    // ---------------- context menus ----------------

    const railMenu = el("menupopup", { id: "baycat-rail-context" });
    const moveItem = el("menuitem");
    const railSep = el("menuseparator");
    const floatItem = el("menuitem", { type: "checkbox" });
    railMenu.appendChild(moveItem);
    railMenu.appendChild(railSep);
    railMenu.appendChild(floatItem);
    rail.appendChild(railMenu);
    railMenu.addEventListener("popupshowing", () => {
        moveItem.setAttribute("label",
            side() === "end" ? msg("sidePanelMoveLeft") : msg("sidePanelMoveRight"));
        floatItem.setAttribute("label", msg("sidePanelFloatOverPage"));
        if (floatMode()) floatItem.setAttribute("checked", "true");
        else floatItem.removeAttribute("checked");
    });
    moveItem.addEventListener("command", () => {
        Services.prefs.setStringPref(SIDE_PREF, side() === "end" ? "start" : "end");
    });
    floatItem.addEventListener("command", () => {
        Services.prefs.setBoolPref(FLOAT_PREF, !floatMode());
    });

    // v0.10.0: order among web panels. The Quick Panel's store entry
    // (DYNAMIC_ID) renders at a fixed first position (v0.9.9), so it is
    // not part of the movable sequence; the swap operates on
    // neighbouring NON-dynamic entries only, preserving its slot.
    const swapPanelPosition = (id, delta) => {
        const panels = parsePanels();
        const ids = panels.map(p => p.id).filter(x => x !== DYNAMIC_ID);
        const idx = ids.indexOf(id);
        const target = idx + delta;
        if (idx < 0 || target < 0 || target >= ids.length) return false;
        // Single-pass index swap, immune to splice-shift: grab both
        // REAL indices in the store array BEFORE any mutation.
        const from = panels.findIndex(p => p.id === id);
        const to = panels.findIndex(p => p.id === ids[target]);
        [panels[from], panels[to]] = [panels[to], panels[from]];
        writePanels(panels);
        return true;
    };

    // v0.10.0: freshest URL for a panel - the live browser's currentURI
    // when hosted (persistCurrentURL lags 500ms), the store otherwise.
    const liveURLFor = id => {
        const b = browsers.get(id);
        let spec = null;
        try { spec = b?.currentURI?.spec; } catch (e) {}
        if (spec && spec !== "about:blank") return spec;
        const p = parsePanels().find(x => x.id === id);
        return p?.currentURL || null;
    };

    const panelMenu = el("menupopup", { id: "baycat-webpanel-context" });
    const ctxMoveUp = el("menuitem");
    const ctxMoveDown = el("menuitem");
    const ctxSep1 = el("menuseparator");
    const ctxCopyURL = el("menuitem");
    const ctxOpenMain = el("menuitem");
    const ctxUpdateURL = el("menuitem");

    // v0.11.4: Auto-Reload submenu. Own popup, nested <menu>. Disable (0)
    // shares the radio group; Disable All is a plain item after a separator
    // and clears every panel's schedule in ONE store write
    // (not N setAutoReload calls).
    const ctxReload = el("menu");
    const ctxReloadPopup = el("menupopup");
    const ctxReloadItems = RELOAD_LADDER.map(m => {
        const item = el("menuitem", {
            type: "radio",
            name: "baycat-reload",
            "data-minutes": String(m),
        });
        item.addEventListener("command", () => {
            api.setAutoReload(ctxTargetId, m);
        });
        ctxReloadPopup.appendChild(item);
        return item;
    });
    const ctxReloadOff = el("menuitem", {
        type: "radio",
        name: "baycat-reload",
    });
    ctxReloadOff.addEventListener("command", () => {
        api.setAutoReload(ctxTargetId, 0);
    });
    ctxReloadPopup.appendChild(ctxReloadOff);
    ctxReloadPopup.appendChild(el("menuseparator"));
    const ctxReloadAllOff = el("menuitem");
    ctxReloadAllOff.addEventListener("command", () => {
        const panels = parsePanels();
        let cleared = 0;
        for (const p of panels) {
            if (p.autoReload > 0) { delete p.autoReload; cleared++; }
        }
        if (cleared) {
            writePanels(panels);
            log("Auto-reload disabled for", cleared, "panel(s).");
        }
    });
    ctxReloadPopup.appendChild(ctxReloadAllOff);
    ctxReload.appendChild(ctxReloadPopup);

    const ctxSep2 = el("menuseparator");
    const ctxResetWidth = el("menuitem");
    const ctxZoom = el("menu");
    const ctxZoomPopup = el("menupopup");
    const ctxZoomIn = el("menuitem");
    const ctxZoomOut = el("menuitem");
    const ctxZoomReset = el("menuitem");
    const ctxRemove = el("menuitem");

    ctxZoomPopup.appendChild(ctxZoomIn);
    ctxZoomPopup.appendChild(ctxZoomOut);
    ctxZoomPopup.appendChild(ctxZoomReset);
    ctxZoom.appendChild(ctxZoomPopup);
    ctxZoomIn.addEventListener("command", () => {
        if (ctxTargetId) stepZoom(ctxTargetId, 1);
    });
    ctxZoomOut.addEventListener("command", () => {
        if (ctxTargetId) stepZoom(ctxTargetId, -1);
    });
    ctxZoomReset.addEventListener("command", () => {
        if (!ctxTargetId) return;
        clearZoom(ctxTargetId);
        const b = browsers.get(ctxTargetId);
        if (b && activeId() === ctxTargetId) {
            try { if (b.browsingContext) b.fullZoom = 1; } catch (e) {}
        }
    });
    panelMenu.appendChild(ctxMoveUp);
    panelMenu.appendChild(ctxMoveDown);
    panelMenu.appendChild(ctxSep1);
    panelMenu.appendChild(ctxCopyURL);
    panelMenu.appendChild(ctxOpenMain);
    panelMenu.appendChild(ctxUpdateURL);
    panelMenu.appendChild(ctxReload);
    panelMenu.appendChild(ctxSep2);
    panelMenu.appendChild(ctxZoom);
    panelMenu.appendChild(ctxResetWidth);
    panelMenu.appendChild(ctxRemove);
    rail.appendChild(panelMenu);

    panelMenu.addEventListener("popupshowing", () => {
        // Belt-and-braces: the menu only attaches to web-panel buttons,
        // but the API defends itself as if it did not.
        const webOnly = ctxTargetId && ctxTargetId !== DYNAMIC_ID &&
            !stockById(ctxTargetId);
        const panels = parsePanels().filter(p => p.id !== DYNAMIC_ID);
        const pos = panels.findIndex(p => p.id === ctxTargetId);

        ctxMoveUp.setAttribute("label", msg("sidePanelMoveUp"));
        ctxMoveDown.setAttribute("label", msg("sidePanelMoveDown"));
        if (webOnly && pos > 0) ctxMoveUp.removeAttribute("disabled");
        else ctxMoveUp.setAttribute("disabled", "true");
        if (webOnly && pos >= 0 && pos < panels.length - 1) {
            ctxMoveDown.removeAttribute("disabled");
        } else {
            ctxMoveDown.setAttribute("disabled", "true");
        }

        const url = webOnly ? liveURLFor(ctxTargetId) : null;
        ctxCopyURL.setAttribute("label", msg("sidePanelCopyURL"));
        ctxOpenMain.setAttribute("label", msg("sidePanelOpenInMain"));
        ctxUpdateURL.setAttribute("label", msg("sidePanelUpdateURL"));
        for (const item of [ctxCopyURL, ctxOpenMain, ctxUpdateURL]) {
            if (webOnly && url) item.removeAttribute("disabled");
            else item.setAttribute("disabled", "true");
        }
        if (webOnly && url) {
            // Nothing to update when the store is already current.
            const p = parsePanels().find(x => x.id === ctxTargetId);
            if (p && p.currentURL === url) {
                ctxUpdateURL.setAttribute("disabled", "true");
            }
        }

        // v0.11.4: Auto-Reload - labels set here (i18n loads async), and
        // the radio sync uses attribute PRESENCE only: for type=radio
        // menuitems, checked="false" is unreliable - the group can show
        // its last member as checked (XUL quirk, Floorp Tweaks lesson).
        ctxReload.setAttribute("label", msg("sidePanelAutoReload"));
        const cur = webOnly ?
            (parsePanels().find(x => x.id === ctxTargetId)?.autoReload ?? 0) : 0;
        for (const item of ctxReloadItems) {
            const m = parseInt(item.getAttribute("data-minutes"), 10);
            item.setAttribute("label",
                msg("sidePanelAutoReloadMinutes", { minutes: m }));
            if (cur > 0 && m === cur) item.setAttribute("checked", "true");
            else item.removeAttribute("checked");
        }
        ctxReloadOff.setAttribute("label", msg("sidePanelAutoReloadDisable"));
        if (cur === 0) ctxReloadOff.setAttribute("checked", "true");
        else ctxReloadOff.removeAttribute("checked");
        ctxReloadAllOff.setAttribute("label",
            msg("sidePanelAutoReloadDisableAll"));
        if (webOnly) ctxReload.removeAttribute("disabled");
        else ctxReload.setAttribute("disabled", "true");
        if (parsePanels().some(p => p.autoReload > 0)) {
            ctxReloadAllOff.removeAttribute("disabled");
        } else {
            ctxReloadAllOff.setAttribute("disabled", "true");
        }

        ctxResetWidth.setAttribute("label", msg("sidePanelResetWidth"));
        const target = allPanels().find(p => p.id === ctxTargetId) || null;
        if (target && recordedWidthFor(target) !== null) {
            ctxResetWidth.removeAttribute("disabled");
        } else {
            ctxResetWidth.setAttribute("disabled", "true");
        }

        // Zoom submenu: same shape as the native View > Zoom menu.
        ctxZoom.setAttribute("label", msg("sidePanelZoom"));
        ctxZoomIn.setAttribute("label", msg("sidePanelZoomIn"));
        ctxZoomOut.setAttribute("label", msg("sidePanelZoomOut"));
        ctxZoomReset.setAttribute("label", msg("sidePanelZoomReset"));
        const zoomable = ctxTargetId && ctxTargetId !== DYNAMIC_ID &&
            !stockById(ctxTargetId);
        if (zoomable) ctxZoom.removeAttribute("disabled");
        else ctxZoom.setAttribute("disabled", "true");
        const targetZoom = target ? recordedZoomFor(target) : null;
        if (targetZoom !== null) ctxZoomReset.removeAttribute("disabled");
        else ctxZoomReset.setAttribute("disabled", "true");
        if (targetZoom !== null && targetZoom >= ZOOM_MAX) {
            ctxZoomIn.setAttribute("disabled", "true");
        } else {
            ctxZoomIn.removeAttribute("disabled");
        }
        if (targetZoom !== null && targetZoom <= ZOOM_MIN) {
            ctxZoomOut.setAttribute("disabled", "true");
        } else {
            ctxZoomOut.removeAttribute("disabled");
        }

        ctxRemove.setAttribute("label", msg("sidePanelRemoveTitle"));
        if (webOnly) ctxRemove.removeAttribute("disabled");
        else ctxRemove.setAttribute("disabled", "true");
    });

    rail.addEventListener("contextmenu", e => {
        const wsBtn = e.target.closest("[data-baycat-ws]");
        ctxWsId = wsBtn ? wsBtn.getAttribute("data-baycat-ws") : null;
        const pBtn = e.target.closest("[data-baycat-panel]");
        ctxTargetId = pBtn ? pBtn.getAttribute("data-baycat-panel") : null;
    });
    ctxMoveUp.addEventListener("command", () => {
        if (!ctxTargetId) return;
        if (swapPanelPosition(ctxTargetId, -1))
            log("Panel", ctxTargetId, "moved up.");
    });
    ctxMoveDown.addEventListener("command", () => {
        if (!ctxTargetId) return;
        if (swapPanelPosition(ctxTargetId, 1))
            log("Panel", ctxTargetId, "moved down.");
    });
    ctxCopyURL.addEventListener("command", () => {
        const url = liveURLFor(ctxTargetId);
        if (!url) { log("Copy panel URL: nothing to copy."); return; }
        // nsIClipboardHelper.copyString - in-tree verified on this build
        // (widget/nsIClipboardHelper.idl), but guarded per suite policy:
        // a services-API call must never throw uncaught in a command
        // handler, and the log must not claim success that didn't happen.
        // Services.clipboard on this build is the RAW nsIClipboard (setData/
        // getData family, probed live) - copyString lives on the separate
        // nsIClipboardHelper contract, so route through it directly. The
        // widget/nsIClipboardHelper.idl in-tree read MISLED here: it
        // documents the helper interface, not the Services.clipboard
        // property's actual surface.
        try {
            Cc["@mozilla.org/widget/clipboardhelper;1"]
                .getService(Ci.nsIClipboardHelper).copyString(url);
            log("Copied panel URL:", url);
        } catch (e) {
            log("Copy panel URL failed:", e);
        }
    });
    ctxOpenMain.addEventListener("command", () => {
        const url = liveURLFor(ctxTargetId);
        if (url) gBrowser.addTrustedTab(url);
        log("Opened panel URL in main browser:", url);
    });
    ctxUpdateURL.addEventListener("command", () => {
        const url = liveURLFor(ctxTargetId);
        if (!url) return;
        const panels = parsePanels();
        const p = panels.find(x => x.id === ctxTargetId);
        if (p && p.currentURL !== url) {
            p.currentURL = url;
            writePanels(panels);
            log("Panel", ctxTargetId, "URL updated ->", url);
        }
    });
    ctxResetWidth.addEventListener("command", () => {
        if (!ctxTargetId) return;
        if (!allPanels().find(p => p.id === ctxTargetId)) return;
        clearWidth(ctxTargetId);
        const panel = allPanels().find(p => p.id === ctxTargetId);
        if (panel && activeId() === ctxTargetId) applyWidth(panel);
        log("Width reset for", ctxTargetId);
    });
    ctxRemove.addEventListener("command", () => {
        if (!ctxTargetId) return;
        if (stockById(ctxTargetId)) return;
        const panel = parsePanels().find(p => p.id === ctxTargetId);
        if (!panel) return;
        const pressed = Services.prompt.confirmEx(
            window, msg("sidePanelRemoveTitle"),
            msg("sidePanelRemoveMsg", { name: labelFor(panel) }),
            Services.prompt.STD_YES_NO_BUTTONS,
            null, null, null, null, {});
        if (pressed === 0) api.removeWebPanel(ctxTargetId);
    });

    // ---------------- width persistence ----------------

    let widthTimer = null;
    splitter.addEventListener("command", () => {
        if (widthTimer) clearTimeout(widthTimer);
        widthTimer = setTimeout(() => {
            const id = activeId();
            if (!id) return;
            const w = Math.round(panelBox.getBoundingClientRect().width);
            if (w >= MIN_WIDTH && w <= MAX_WIDTH) recordWidth(id, w);
        }, 250);
    });

    // ---------------- float grip ----------------
    floatGrip.addEventListener("mousedown", e => {
        if (!floatMode()) return;
        e.preventDefault();
        try { floatGrip.setPointerCapture(e.pointerId); } catch (err) {}

        const docEl = doc.documentElement;
        docEl.style.setProperty("user-select", "none");
        const isStart = side() === "start";
        const startX = e.clientX;
        const startW = panelBox.getBoundingClientRect().width;
        let frameId = null;
        let pendingW = startW;

        const applyFrame = () => {
            frameId = null;
            panelBox.style.width = pendingW + "px";
        };
        const move = ev => {
            const d = ev.clientX - startX;
            const want = isStart ? startW + d : startW - d;
            pendingW = Math.max(MIN_WIDTH, Math.min(MAX_WIDTH, want));
            if (frameId === null) frameId = requestAnimationFrame(applyFrame);
        };
        const up = () => {
            doc.removeEventListener("mousemove", move);
            doc.removeEventListener("mouseup", up);
            try { floatGrip.releasePointerCapture(e.pointerId); } catch (err) {}
            docEl.style.removeProperty("user-select");
            if (frameId !== null) { cancelAnimationFrame(frameId);
                applyFrame(); }
            const w = Math.round(panelBox.getBoundingClientRect().width);
            if (w >= MIN_WIDTH && w <= MAX_WIDTH) recordWidth(activeId(), w);
        };
        doc.addEventListener("mousemove", move);
        doc.addEventListener("mouseup", up);
    });

    // ---------------- pref observers ----------------

    const onPanelPrefChange = () => {
        const panels = parsePanels();
        const id = activeId();
        if (id && stockById(id)) return;
        if (id && !panels.some(p => p.id === id)) hidePanel();
        buildPanelSection();
        updatePanelChecks();
    };

    const onStockPrefChange = () => {
        const id = activeId();
        if (id && stockById(id) && !visibleStock().some(s => s.id === id)) {
            hidePanel();
        }
        buildPanelSection();
        updatePanelChecks();
    };

    const onEnabledChange = () => {
        const on = enabled();
        rail.hidden = !on;
        if (!on) {
            hidePanel();
            stopReloadEngine();
        } else {
            buildPanelSection();
        }
    };

    const dynamicEnabled = () =>
        Services.prefs.getBoolPref(DYN_PREF, true);

    const onDynamicPrefChange = () => {
        const on = dynamicEnabled();
        if (!on && activeId() === DYNAMIC_ID) hidePanel();
        buildPanelSection();
        updatePanelChecks();
    };

    const onQuickNotesPrefChange = () => {
        const on = quickNotesEnabled();
        if (!on && activeId() === QUICK_NOTES_ID) hidePanel();
        buildPanelSection();
        updatePanelChecks();
    };

    const onSideChange = () => applyFloat();
    const onFloatChange = () => applyFloat();

    const prefObservers = [
        [DATA_PREF, onPanelPrefChange],
        [ENABLED_PREF, onEnabledChange],
        [SIDE_PREF, onSideChange],
        [STOCK_PREF, onStockPrefChange],
        [FLOAT_PREF, onFloatChange],
        [DYN_PREF, onDynamicPrefChange],
        [QN_PREF, onQuickNotesPrefChange],
    ];

    if (BW) {
        // Deferred one tick: observers notify in registration order, and
        // workspace-manager's store-sync observer registers AFTER ours, so
        // a synchronous rebuild here would read the store BEFORE the sync
        // updated it - the rail always showing the PREVIOUS state (a
        // created workspace missing, a deleted one immortal). The timeout
        // lands after the whole notification cycle, past the sync.
        const onWsPref = () => setTimeout(() => {
            buildWorkspaceSection();
            buildPanelSection();
        }, 0);
        prefObservers.push([WS_STORE_PREF, onWsPref]);
        prefObservers.push([WS_ACTIVE_PREF, updateWorkspaceChecks]);
        // Live flip: the rail's workspace section follows the master pref.
        // Off: buildWorkspaceSection's gate leaves the section empty. On: rows rebuild fresh.
        const onWsEnabled = () => {
            buildWorkspaceSection();
        };
        prefObservers.push([WS_ENABLED_PREF, onWsEnabled]);
    }

    for (const [name, fn] of prefObservers) {
        Services.prefs.addObserver(name, fn);
    }

    // The prefs service holds STRONG references: without this removal every
    // window that ever closed pins its closure (rail, panelBox, browsers)
    // until app shutdown. Registered handlers must therefore be named and
    // tracked so unload can remove them.
    window.addEventListener("unload", () => {
        for (const [name, fn] of prefObservers) {
            try { Services.prefs.removeObserver(name, fn); } catch (e) {}
        }
        stopDimPoller();
        stopReloadEngine();
        if (navSaveTimer) { clearTimeout(navSaveTimer); navSaveTimer = null; }
        if (widthTimer) { clearTimeout(widthTimer); widthTimer = null; }
        unloadDlProgress();
        // Restore the shimmed getter IF ours is still the live one: a
        // newer window may have installed over ours (its unload will
        // handle restoration), and Firefox's own code may have redefined
        // the property - in that case ours is already superseded and
        // touching it would clobber the newcomer.
        if (shimInstalled) {
            const SC = window.SidebarController;
            const current = SC &&
                Object.getOwnPropertyDescriptor(SC, "currentContextMenu");
            if (current?.get === shimGetter) {
                // Original was inherited: delete our own property so lookup
                // falls back to the prototype again. Own: restore the descriptor.
                if (shimOriginalOnProto) delete SC.currentContextMenu;
                else if (shimOriginalDesc) {
                    Object.defineProperty(SC, "currentContextMenu", shimOriginalDesc);
                }
            }
            shimInstalled = false;
            shimOriginalDesc = null;
            shimOriginalOnProto = false;
        }
    }, { once: true });

    // ---------------- tab context-menu: create web panel from tab ----------------

    const installTabPanelMenuItem = () => {
        const ctx = document.getElementById("tabContextMenu");
        if (!ctx || document.getElementById("baycat-web-panel-from-tab-item")) return;

        const item = el("menuitem", { label: msg("newWebPanelFromTab") });
        item.id = "baycat-web-panel-from-tab-item";
        ctx.appendChild(item);

        ctx.addEventListener("popupshowing", () => {
            const tab = window.TabContextMenu?.contextTab ||
                window.gBrowser?.selectedTab || null;
            let spec = "";
            try { spec = tab?.linkedBrowser?.currentURI?.spec || ""; } catch (e) {}
            const atLimit = parsePanels().length >= MAX_WEBPANELS;
            item.disabled = !/^https?:/.test(spec) || atLimit;
            item.setAttribute("tooltiptext", atLimit
                ? msg("sidePanelLimitReached", { limit: MAX_WEBPANELS }) : "");
        });

        item.addEventListener("command", () => {
            const tab = window.TabContextMenu?.contextTab ||
                window.gBrowser?.selectedTab || null;
            let spec = "";
            try { spec = tab?.linkedBrowser?.currentURI?.spec || ""; } catch (e) {}
            if (!/^https?:/.test(spec)) return;
            const id = api.addWebPanel(spec);
            const panel = parsePanels().find(p => p.id === id);
            if (panel) showPanel(panel);
        });
    };

    // ---------------- public API ----------------

    const api = {
        addWebPanel(url, name = null) {
            // Max web panels - returns null on refusal
            if (parsePanels().length >= MAX_WEBPANELS) {
                log("Refused web panel creation: limit " + MAX_WEBPANELS);
                return null;
            }
            const norm = normaliseURL(url);
            if (!norm) {
                log("Rejected invalid web panel URL:", url);
                return null;
            }
            const id = "wp-" + Date.now().toString(36) +
                "-" + Math.round(Math.random() * 1e6).toString(36);
            const panels = parsePanels();
            const entry = { id, kind: "web", homeURL: norm, currentURL: norm };
            if (name) entry.name = String(name);
            panels.push(entry);
            writePanels(panels);
            registerPanelFavicon(id, norm); // v0.9.0: icon at add time
            log("Added web panel", id, norm);
            return id;
        },

        sendToDynamicPanel(url) {
            // v0.9.3: find-or-create the reserved "dynamic" entry, then
            // replace its content. Bypasses addWebPanel: no cap, no
            // random-id generation, replace-semantics by design.
            const norm = normaliseURL(url);
            if (!norm) {
                log("dynamic panel: rejected invalid URL:", url);
                return false;
            }
            const panels = parsePanels();
            let entry = panels.find(p => p.id === DYNAMIC_ID);
            let made = false;
            if (!entry) {
                entry = {
                    id: DYNAMIC_ID,
                    kind: "web",
                    homeURL: norm,
                    currentURL: norm,
                };
                panels.push(entry);
                made = true;
            } else {
                entry.homeURL = norm;
                entry.currentURL = norm;
            }
            writePanels(panels);
            registerPanelFavicon(DYNAMIC_ID, norm);
            log("dynamic panel", made ? "created:" : "updated:", norm);
            if (made) {
                buildPanelSection();
                updatePanelChecks();
            }
            // v0.9.5: both routes go through showPanel so getBrowserFor
            // can rebuild the browser when the new URL's container differs
            // from the one it was born in; showPanel's cur!==wanted check
            // (v0.9.4) avoids reloading an identical URL.
            const panel = allPanels().find(p => p.id === DYNAMIC_ID);
            if (panel) showPanel(panel);
            return true;
        },

        removeWebPanel(id) {
            writePanels(parsePanels().filter(p => p.id !== id));
            log("Removed web panel", id);
        },
        setAutoReload(id, minutes) {
            const panels = parsePanels();
            const p = panels.find(x => x.id === id);
            if (!p) return false;
            if (minutes > 0) p.autoReload = minutes;
            else delete p.autoReload; // unset = no auto-reload
            writePanels(panels);
            log("Auto-reload for", id, "->",
                minutes > 0 ? minutes + " min" : "(disabled)");
            return true;
        },
        listWebPanels() { return parsePanels().map(p => ({ ...p })); },
        listStockPanels() { return visibleStock().map(s => ({ ...s })); },
        setStockVisible(id, visible) {
            if (!stockById(id)) return false;
            const list = stockListForWrite();
            let o = list.find(x => x.id === id);
            if (!o) { o = { id }; list.push(o); }
            o.visible = !!visible;
            writeStock(list);
            log("Stock panel", id, visible ? "shown" : "hidden");
            return true;
        },
        isStockVisible(id) { return stockVisible(id); },
        getStockWidth(id) {
            const p = allPanels().find(x => x.id === id);
            return p ? recordedWidthFor(p) : null;
        },
        setStockWidth(id, w) { recordWidth(id, w); return true; },
        resetWidth(id) {
            const p = allPanels().find(x => x.id === id);
            if (!p) return false;
            clearWidth(id);
            if (activeId() === id) applyWidth(p);
            return true;
        },
        get openPanelId() { return activeId(); },
        openPanel(id) {
            const panel = allPanels().find(p => p.id === id);
            if (panel) showPanel(panel);
        },
        zoomIn(id) { stepZoom(id, 1); },
        zoomOut(id) { stepZoom(id, -1); },
        resetZoom(id) {
            const p = allPanels().find(x => x.id === id);
            if (!p) return false;
            clearZoom(id);
            const b = browsers.get(id);
            if (b && activeId() === id) {
                try { if (b.browsingContext) b.fullZoom = 1; } catch (e) {}
            }
            return true;
        },
        getZoom(id) {
            const panel = allPanels().find(p => p.id === id);
            return panel ? recordedZoomFor(panel) : null;
        },
        closePanel() { hidePanel(); },
        registerPanelActions(panelId, defs) {
            const buttons = registerPanelActions(panelId, defs);
            if (buttons && activeId() === panelId) {
                for (const b of buttons) b.hidden = false;
            }
            return buttons;
        },
        get openPanelElement() {
            const id = activeId();
            const b = id ? browsers.get(id) : null;
            try { return b?.contentDocument || null; } catch (e) { return null; }
        },
    };
    window.BaycatSidePanels = api;

    // ---------------- boot ----------------

    const cleanStore = () => {
        let raw;
        try {
            raw = JSON.parse(Services.prefs.getStringPref(DATA_PREF, "[]"));
        } catch (e) { return; }
        if (!Array.isArray(raw)) return;
        const clean = raw.map(normalise).filter(p => p?.kind === "web");
        let dirty = clean.length !== raw.length;
        // v0.9.8: pre-fix sends could persist a favicon onto the
        // dynamic entry; strip it so the fixed-glyph ruling is
        // retroactive.
        for (const p of clean) {
            if (p.id === DYNAMIC_ID && p.favicon) {
                delete p.favicon;
                dirty = true;
            }
        }
        if (dirty) {
            writePanels(clean);
            log("web panel store cleaned:",
                raw.length - clean.length, "junk entries removed");
        }
    };

    const boot = () => {
        rail.hidden = !enabled();
        applyFloat();
        buildWorkspaceSection();
        cleanStore();
        buildPanelSection();
        buildBottomSection();

        btnBack.setAttribute("label", msg("sidePanelBack"));
        btnBack.setAttribute("tooltiptext", msg("sidePanelBack"));
        btnForward.setAttribute("label", msg("sidePanelForward"));
        btnForward.setAttribute("tooltiptext", msg("sidePanelForward"));
        btnReload.setAttribute("label", msg("sidePanelReload"));
        btnReload.setAttribute("tooltiptext", msg("sidePanelReload"));
        btnHome.setAttribute("label", msg("sidePanelHome"));
        btnHome.setAttribute("tooltiptext", msg("sidePanelHome"));
        btnClose.setAttribute("label", msg("sidePanelClose"));
        btnClose.setAttribute("tooltiptext", msg("sidePanelClose"));
        btnClear.setAttribute("label", msg("sidePanelClearPanel"));
        btnClear.setAttribute("tooltiptext", msg("sidePanelClearPanel"));
        for (const stock of STOCK_PANELS) {
            const def = stock.extraButton;
            const b = stockExtraButtons[stock.id];
            if (def && b) {
                const tip = msg(def.tooltipKey);
                b.setAttribute("label", tip);
                b.setAttribute("tooltiptext", tip);
            }
        }

        refreshDim();

        log("Ready.", parsePanels().length, "web panel(s); stock:",
            visibleStock().map(s => s.id).join(",") || "(none)",
            "; side:", side(),
            "; float:", floatMode() ? "on" : "off",
            "; workspaces:", BW ? "yes" : "no",
            "; icon pack:", pack() ? "yes" : "no",
            "; shim:", shimInstalled ? "installed" : "pending");
    };

    if (window.BaycatI18n?.ready &&
        typeof window.BaycatI18n.ready.then === "function") {
        window.BaycatI18n.ready.then(boot, boot);
    } else {
        boot();
    }
})();
