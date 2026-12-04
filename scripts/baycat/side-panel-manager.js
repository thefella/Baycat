// ==UserScript==
// @name           Baycat Side Panel Manager
// @description    Baycat side panel: web panels, stock browser panels,
//                 workspace integration, and float mode, driven by
//                 prefs in the baycat.sidePanel.* namespace. See
//                 CHANGELOG.md for history and rationale.
// @author         Conor
// @license        MPL-2.0
// @include        main
// @version        0.8.5
// ==/UserScript==

(() => {
  "use strict";
  if (window.__baycatSidePanel) return;
  window.__baycatSidePanel = true;

  const TAG = "[Baycat][SidePanel]";
  const log = (...a) => console.log(TAG, ...a);

  const msg = (key, vars) => {
    const I = window.BaycatI18n;
    if (!I) return key;
    const out = I.format(key, vars);
    if (out === key) console.warn(TAG, "Unresolved i18n key:", key);
    return out;
  };
  const BW = window.BaycatWorkspaces;
  const pack = () => window.BaycatIconPack;

  const DATA_PREF      = "baycat.sidePanel.panels";
  const ENABLED_PREF   = "baycat.sidePanel.enabled";
  const SIDE_PREF      = "baycat.sidePanel.side";
  const STOCK_PREF     = "baycat.sidePanel.stockPanels";
  const WS_STORE_PREF  = "baycat.workspaces.store";
  const WS_ACTIVE_PREF = "baycat.workspaces.active";
  const FLOAT_PREF     = "baycat.sidePanel.float";
  const FWIDTH_PREF    = "baycat.sidePanel.floatWidth";

  const ID_RE         = /^[a-z0-9-]{1,32}$/;
  const DEFAULT_WIDTH = 340;
  const MIN_WIDTH     = 200;
  const MAX_WIDTH     = 800;
  const DIM_POLL_MS   = 300;
  const PICKER_COLS   = 5;
  const SHIM_RETRIES  = 30;        // ~30s of 1s-interval retries
  const SHIM_RETRY_MS = 1000;

  const doc = window.document;

  // ---------------- stock panel registry ----------------

  const STOCK_PANELS = [
    {
      id: "bookmarks",
      url: "chrome://browser/content/sidebar/sidebar-bookmarks.html",
      icon: "chrome://browser/skin/bookmark-hollow.svg",
      labelKey: "stockPanelBookmarks",
      contextMenuId: "sidebar-bookmarks-context-menu",
      // v0.7.1: gate removed. sidebar.updatedBookmarks.enabled only
      // selects which URL the NATIVE sidebar opens; the revamp page
      // itself never reads it. It also ships release-default-false,
      // which wrongly suppressed this button entirely.
      gate: () => true,
      visibleByDefault: true,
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
      // v0.7.1: correct chrome URL - downloads.svg lives in a
      // subdirectory (see browser/themes/shared/jar.inc.mn).
      icon: "chrome://browser/skin/downloads/downloads.svg",
      labelKey: "stockPanelDownloads",
      contextMenuId: null,
      gate: () => true,
      visibleByDefault: true,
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

  const visibleStock = () => {
    let raw = [];
    try {
      raw = Services.prefs.getStringPref(STOCK_PREF, "")
        .split(",").map(s => s.trim()).filter(Boolean);
    } catch (e) {}
    const ids = raw.length
      ? raw.filter(id => stockById(id))
      : STOCK_PANELS.filter(s => s.visibleByDefault).map(s => s.id);
    return STOCK_PANELS.filter(s => ids.includes(s.id) && s.gate());
  };

  // ---------------- SidebarController shim ----------------
  //
  // SidebarPage.connectedCallback resolves its context menu via
  // SidebarController.currentContextMenu, whose stock getter returns
  // null whenever the native sidebar is closed -> addContextMenuListeners
  // throws -> the revamp page never constructs (blank panel).
  //
  // v0.7.1 hardening: install is attempted as soon as panelBox exists,
  // retried on a timer while window.SidebarController is undefined
  // (browser-sidebar.js may not have run yet at suite-load time), and
  // attempted once more lazily in showPanel() before any chrome-kind
  // load. The getter delegates to the original whenever no Baycat
  // stock panel is active, so native sidebar behaviour is untouched.

  let shimInstalled = false;

  const installContextMenuShim = () => {
    if (shimInstalled) return true;
    const SC = window.SidebarController;
    if (!SC || !panelBox) return false;

    const desc = Object.getOwnPropertyDescriptor(SC, "currentContextMenu");
    if (!desc?.get) {
      // Not an own property? Walk the prototype chain one level.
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
          const baycatId = panelBox.hidden
            ? null : panelBox.getAttribute("data-active-panel");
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
          const baycatId = panelBox.hidden
            ? null : panelBox.getAttribute("data-active-panel");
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
    if (!/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(s)) s = "https://" + s;
    let u;
    try {
      u = new URL(s);
    } catch (e) {
      return null;
    }
    if (u.protocol !== "https:" && u.protocol !== "http:") return null;
    if (!u.hostname || !u.hostname.includes(".")) return null;
    return u.href.replace(/\/$/, "");
  };

  // ---------------- panel store ----------------

  const normalise = p => {
      if (!p || typeof p.id !== "string" || !ID_RE.test(p.id)) return null;
      const kind = p.kind === "chrome" ? "chrome" : "web";
      const home = typeof p.homeURL === "string" ? p.homeURL
        : typeof p.url === "string" ? p.url : null;
      if (!home) return null;
      if (kind === "web" && !/^https?:/.test(home)) return null;
      const entry = {
        id: p.id,
        kind,
        homeURL: home,
        currentURL: typeof p.currentURL === "string" ? p.currentURL : home,
      };
      if (typeof p.name === "string") entry.name = p.name;
      if (Number.isFinite(p.width)) entry.width = p.width;
      if (typeof p.favicon === "string" && /^(https?|data):/.test(p.favicon)) {
        entry.favicon = p.favicon;
      }
      return entry;
    };

  const parsePanels = () => {
    let raw;
    try {
      raw = JSON.parse(Services.prefs.getStringPref(DATA_PREF, "[]"));
    } catch (e) { return []; }
    if (!Array.isArray(raw)) return [];
    return raw.map(normalise).filter(Boolean);
  };

  const writePanels = panels =>
    Services.prefs.setStringPref(DATA_PREF, JSON.stringify(panels));

  const enabled = () => Services.prefs.getBoolPref(ENABLED_PREF, true);
  const side    = () => Services.prefs.getStringPref(SIDE_PREF, "end");

  const domainOf = url => {
    try { return new URL(url).hostname.replace(/^www\./, ""); }
    catch (e) { return url; }
  };

  const labelFor = p => (p.name && p.name.trim()) || domainOf(p.homeURL);

  // ---------------- DOM scaffolding ----------------

  const el = (name, attrs = {}) => {
    const node = doc.createXULElement(name);
    for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, v);
    return node;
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
  const wsSection     = el("vbox", { id: "baycat-rail-workspaces", class: "baycat-rail-section" });
  const panelSection  = el("vbox", { id: "baycat-rail-panels",    class: "baycat-rail-section" });
  const railSpacer    = el("spacer", { class: "baycat-rail-spacer", flex: "1" });
  const railSpacer2    = el("spacer", { class: "baycat-rail-spacer", flex: "1" });
  const bottomSection = el("vbox", { id: "baycat-rail-bottom",    class: "baycat-rail-section" });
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
    collapse: "before",
    hidden: "true",
  });

  // v0.8.0: float-mode edge-drag grip. Abs-positioned by CSS; visible
  // only while data-float is set on panelBox. Drags adjust the single
    // shared float width pref - all panels share one size in float mode,
  // per the uniform-behaviour design.
  const floatGrip = el("hbox", { id: "baycat-sidepanel-grip" });
  panelBox.appendChild(floatGrip);

  mainBox.appendChild(rail);
  mainBox.appendChild(panelBox);
  mainBox.appendChild(splitter);

  // v0.7.1: shim install starts HERE - immediately after panelBox exists,
  // with retries while SidebarController is still undefined.
  scheduleShimInstall();

  // ---------------- placement ----------------
    //
    // v0.7.4: SidebarController.setPosition() assigns style.order to EVERY
    // child of #browser (init, native side flips, vertical-tabs toggles).
    // When it runs after us it re-stamps our elements with DOM-index
    // orders (i + 1), pushing panelBox to the wrong side of the rail.
    // Fix: write orders only on change, and re-assert after any foreign
    // stomp via observers on our style attributes and on the
    // sidebar-positionend marker setPosition() toggles on <html>.

    const desiredOrders = () => {
      const others = [...mainBox.children]
        .filter(n => n !== rail && n !== panelBox && n !== splitter)
        .map(n => parseFloat(getComputedStyle(n).order) || 0);
      const max = others.length ? Math.max(...others) : 0;
      const min = others.length ? Math.min(...others) : 0;
      return side() === "start"
        ? { rail: min - 3, panelBox: min - 2, splitter: min - 1 }
        : { splitter: max + 1, panelBox: max + 2, rail: max + 3 };
    };

    const applyOrder = (node, value) => {
      // Write only on change - keeps the style observer loop-free.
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
          panelBox.style.left  = railW + "px";
        } else {
          panelBox.style.left  = "auto";
          panelBox.style.right = railW + "px";
        }
      } else {
        panelBox.style.left  = "";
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
  const btnClose = navButton("baycat-nav-close", () => hidePanel());

  // ---------------- navigation ----------------

  const refreshDim = () => {
    let back = false, fwd = false;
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
    btnBack.setAttribute("baycat-dim", back ? "false" : "true");
    btnForward.setAttribute("baycat-dim", fwd ? "false" : "true");
  };

  let dimTimer = null;

  const startDimPoller = () => {
    stopDimPoller();
    dimTimer = setInterval(refreshDim, DIM_POLL_MS);
  };

  const stopDimPoller = () => {
    if (dimTimer) { clearInterval(dimTimer); dimTimer = null; }
  };

  const doNav = what => {
    const b = activeBrowser;
    if (!b) return log(what + ": no active browser.");
    try {
      if (what === "back" && b.canGoBack)      { b.goBack();      log("goBack ok."); return; }
      if (what === "forward" && b.canGoForward){ b.goForward();   log("goForward ok."); return; }
      if (what === "reload")                   { b.reload();      log("reload ok."); return; }
      const bc = b.browsingContext;
      if (what === "back" && bc && bc.canGoBack)   { bc.goBack();    log("bc goBack ok."); return; }
      if (what === "forward" && bc && bc.canGoForward) { bc.goForward(); log("bc goForward ok."); return; }
      log(what + ": browser reports nothing to go to.",
        "canGoBack=" + b.canGoBack, "canGoForward=" + b.canGoForward,
        "uri=" + (b.currentURI ? b.currentURI.spec : "?"));
    } catch (e) {
      log(what + " failed:", e);
    }
    refreshDim();
  };

  const updateTitleFromBrowser = b => {
    if (b.hidden) return;
    let title = null;
    try { title = b.contentTitle; } catch (e) {}
    if (title && !/^https?:\/\//.test(title)) { setTitle(title); return; }
    const panel = allPanels().find(p => p.id === activeId());
    setTitle(panel ? labelFor(panel) : (title || ""));
  };

  // ---------------- workspaces section ----------------

  const DEFAULT_WS_ICON = "chrome://global/skin/icons/defaultFavicon.svg";

  const wsIconURL = ws => {
    const P = pack();
    if (P?.urlFor) {
      try { return P.urlFor(ws); } catch (e) {}
    }
    return DEFAULT_WS_ICON;
  };

  const updateWorkspaceChecks = () => {
    if (!BW) return;
    for (const btn of wsSection.querySelectorAll("[data-baycat-ws]")) {
      btn.setAttribute("checked",
        btn.getAttribute("data-baycat-ws") === BW.currentWorkspace
          ? "true" : "false");
    }
  };

  const buildWorkspaceSection = () => {
    wsSection.replaceChildren();
    if (!BW) return;
    for (const ws of BW.listWorkspaces()) {
      const btn = el("toolbarbutton", {
        class: "baycat-rail-button",
        label: ws.name,
        image: wsIconURL(ws),
        tooltiptext: ws.name,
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
      BW.switchWorkspace(BW.createWorkspace(name));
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

  // XUL booleans: setAttribute(x,"true") / removeAttribute(x), never "false".
  const wsMenu = el("menupopup", { id: "baycat-ws-context" });
  const wsChangeIcon = el("menuitem");
  const wsSep        = el("menuseparator");
  const wsRename     = el("menuitem");
  const wsMoveUp     = el("menuitem");
  const wsMoveDown   = el("menuitem");
  const wsSep2       = el("menuseparator");
  const wsDelete     = el("menuitem");
  wsMenu.appendChild(wsChangeIcon);
  wsMenu.appendChild(wsSep);
  wsMenu.appendChild(wsRename);
  wsMenu.appendChild(wsMoveUp);
  wsMenu.appendChild(wsMoveDown);
  wsMenu.appendChild(wsSep2);
  wsMenu.appendChild(wsDelete);
  rail.appendChild(wsMenu);

  // PICKER IS A PANEL (not menupopup): popups zero-sized, panels size to
  // their content. Lives at rail level with its own vbox body.
  const wsPicker = el("panel", { id: "baycat-ws-picker" });
  const wsPickerBody = el("vbox", { id: "baycat-ws-picker-body" });
  wsPicker.appendChild(wsPickerBody);
  rail.appendChild(wsPicker);

  wsMenu.addEventListener("popupshowing", () => {
    const P = pack();
    const packReady = !!(P?.all && BW?.setWorkspaceIcon);
    const ws = BW
      ? BW.listWorkspaces().find(w => w.id === ctxWsId) : null;
    log("ws menu: packReady=", packReady,
      "iconPack=", !!P,
      "setWorkspaceIcon=", typeof BW?.setWorkspaceIcon,
      "ctxWsId=", ctxWsId,
      "wsFound=", !!ws);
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


    // v0.7.5: delete is offered for any non-default workspace (the
    // manager refuses to remove the default). Disabled, not hidden,
    // on Default so the menu's shape stays stable.
    wsDelete.setAttribute("label", msg("sidePanelDeleteWorkspace"));
    if (ctxWsId && BW && ctxWsId !== BW.defaultWorkspace) {
      wsDelete.removeAttribute("disabled");
    } else {
      wsDelete.setAttribute("disabled", "true");
    }
  });

  // v0.7.5 RESTORED: both command handlers below were dropped from the
  // v0.7.0 multipart delivery; the menu items existed but did nothing.

  wsChangeIcon.addEventListener("command", () => {
    if (!ctxWsId) return;
    buildPickerRows();
    const wsBtn = wsSection.querySelector(`[data-baycat-ws="${ctxWsId}"]`);
    log("Opening icon picker for", ctxWsId,
      "row count:", wsPickerBody.childElementCount,
      "anchor:", !!wsBtn);
    setTimeout(() => {
      // Defer one tick so the closing wsMenu cannot suppress the open.
      const r = wsBtn ? wsBtn.getBoundingClientRect() : null;
      const x = r
        ? Math.round(window.mozInnerScreenX + r.right + 4)
        : -1;
      const y = r
        ? Math.round(window.mozInnerScreenY + r.top)
        : -1;
      wsPicker.openPopupAtScreen(x, y, false);
    }, 0);
  });

  // v0.7.5 NEW: delete the right-clicked workspace. Reuses the
  // deleteConfirm* i18n keys from workspace-ui.js (same confirmation
  // copy, same semantics - the manager closes the workspace's tabs).
  wsDelete.addEventListener("command", () => {
    if (!ctxWsId || !BW) return;
    if (ctxWsId === BW.defaultWorkspace) return; // belt-and-braces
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
      log(ok ? `Workspace ${ctxWsId} deleted.`
             : `Workspace ${ctxWsId} could not be deleted.`);
    }
  });


  wsRename.addEventListener("command", () => {
    if (!ctxWsId || !BW) return;
    const ws = BW.listWorkspaces().find(w => w.id === ctxWsId);
    if (!ws) return;
    let name = null;
    // Seed with the current name; re-prompt on clash (exceptId so the
    // workspace's own name never counts as taken).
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
    if (!name || name === ws.name.trim()) return; // cancel or unchanged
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
    //
    // chrome-kind browsers (stock panels) are NON-REMOTE and do not get
    // maychangeremoteness: revamp pages are parent-process Lit apps that
    // must not be out-of-process. This mirrors the native #sidebar browser.

    const browsers = new Map();

    const pruneBrowsers = keepIds => {
      for (const [id, b] of browsers) {
        if (!keepIds.has(id)) {
          try { b.remove(); } catch (e) {}
          browsers.delete(id);
        }
      }
    };

    const applyWidth = panel => {
        const width = floatMode()
          ? Math.min(MAX_WIDTH, Math.max(MIN_WIDTH,
              Services.prefs.getIntPref(FWIDTH_PREF, DEFAULT_WIDTH)))
          : Math.min(MAX_WIDTH, Math.max(MIN_WIDTH, panel.width || DEFAULT_WIDTH));
        panelBox.style.width = width + "px";
    };

    const loadInto = (b, panel, url) => {
      if (panel.kind === "chrome") {
        b.setAttribute("src", url);
        return;
      }
      const uri = Services.io.newURI(url);
      b.fixupAndLoadURIString(url, {
        triggeringPrincipal:
          Services.scriptSecurityManager.createContentPrincipal(uri, {}),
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
        const panels = allPanels();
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

    const buttonForPanel = id =>
      panelSection.querySelector(`[data-baycat-panel="${id}"]`);

    const persistFavicon = (panelId, spec) => {
      const panels = allPanels();
      const p = panels.find(x => x.id === panelId);
      if (!p || p.favicon === spec) return;
      p.favicon = spec;
      writePanels(panels);
      log("favicon persisted for", panelId, "->", spec);
    };

    const setPanelIcon = (panelId, spec) => {
      const btn = buttonForPanel(panelId);
      if (btn) btn.setAttribute("image", spec);
      persistFavicon(panelId, spec);
    };

    const fallbackNetworkIcon = (panelId, pageSpec) => {
      window.fetch(pageSpec, { credentialless: true })
        .then(resp => resp.text())
        .then(html => {
          const linkMatch = html.match(
            /<link\b[^>]*\brel\s*=\s*["'](?:shortcut\s+)?icon["'][^>]*>/i);
          if (!linkMatch) {
            log("favicon fallback: no <link rel=icon> found on", pageSpec);
            return;
          }
          const hrefMatch = linkMatch[0].match(/\bhref\s*=\s*["']([^"']+)["']/i);
          if (!hrefMatch) {
            log("favicon fallback: link tag had no href on", pageSpec);
            return;
          }
          const resolved = new URL(hrefMatch[1], pageSpec).href;
          setPanelIcon(panelId, resolved);
          log("favicon fallback set for", pageSpec, "->", resolved);
        })
        .catch(e => log("favicon fallback failed for", pageSpec, ":", e));
    };

    // v0.8.2: rewritten around PU.favicons.getFaviconForPage (promise).
    // The old mozIAsyncFavicons.getFaviconURLForPage callback API no
    // longer exists on current builds; its TypeError also killed
    // persistCurrentURL in the same load listener. Queries the
    // browser's CURRENT uri (post-redirect), so panels whose homeURL is
    // an apex domain (bbc.co.uk) resolve via the URL actually loaded.
    const healFavicon = async (panelId, b) => {
      let spec = null;
      try { spec = b.currentURI?.spec; } catch (e) {}
      if (!spec || spec === "about:blank") return;
      const uri = b.currentURI;

      const PU = getPlacesUtils();
      if (!PU?.favicons?.getFaviconForPage) {
        log("favicon heal: getFaviconForPage unavailable.");
        return;
      }

      for (let step = 0; step <= FAVICON_RETRY_DELAYS.length; step++) {
        let icon = null;
        try { icon = await PU.favicons.getFaviconForPage(uri); }
        catch (e) { log("favicon heal query failed:", e); }
        if (icon?.uri?.spec) {
          setPanelIcon(panelId, icon.uri.spec);
          log("favicon set for", spec, "->", icon.uri.spec);
          return;
        }
        if (step < FAVICON_RETRY_DELAYS.length) {
          await new Promise(r => setTimeout(r, FAVICON_RETRY_DELAYS[step]));
        }
      }
      log("favicon heal: Places has no icon for", spec,
        "- trying network fallback.");
      fallbackNetworkIcon(panelId, spec);
    };

    const getBrowserFor = panel => {
      if (browsers.has(panel.id)) return browsers.get(panel.id);

      const b = el("browser", { flex: "1", hidden: "true" });

      if (panel.kind === "chrome") {
        // v0.7.2: chrome-typed browser, mirroring the native #sidebar
        // element in browser-box.inc.xhtml exactly. NO type="content":
        // a content-typed docshell isolates the browsing-context tree,
        // so sidebar-page.mjs resolves documentGlobal.top to a global
        // with no SidebarController on it - the exact TypeError seen on
        // the history panel. A chrome docshell keeps the page inside
        // the chrome window's hierarchy, where SidebarController,
        // gBrowser and the menupopups all live.
        b.setAttribute("autoscroll", "false");
        b.setAttribute("disablehistory", "true");
        b.setAttribute("disablefullscreen", "true");
        b.setAttribute("tooltip", "aHTMLTooltip");
      } else {
        // Web panels: content-typed, remote. nodefaultsrc stays here -
        // the native #sidebar has no nodefaultsrc, but web panels manage
        // their own first load via loadInto().
        b.setAttribute("type", "content");
        b.setAttribute("maychangeremoteness", "true");
        b.setAttribute("remote", "true");
        b.setAttribute("nodefaultsrc", "true");
      }

      b.addEventListener("DOMTitleChanged", () => {
        updateTitleFromBrowser(b);
        refreshDim();
      });

      // v0.8.3/v0.8.4: remote browsers do NOT propagate DOM load events
      // to the element (only a forwarded whitelist - DOMTitleChanged
      // et al), so the old load listener NEVER fired and favicon
      // healing / currentURL persistence never ran. WebProgress
      // listeners are the native mechanism and fire for remote and
      // non-remote alike. webProgress doesn't exist until the first
      // document starts loading, so attach with retries.
      const onPanelLoad = () => {
        updateTitleFromBrowser(b);
        refreshDim();
        if (panel.kind === "web") {
          persistCurrentURL(panel.id);
          try { healFavicon(panel.id, b); }
          catch (e) { log("favicon heal failed:", e); }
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

      let webProgTries = 0;
      const attachWebProgress = () => {
        if (browsers.get(panel.id) !== b) return; // pruned/rebuilt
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
      // v0.7.1: lazy shim attempt - guarantees the getter is patched
      // before any chrome-kind page constructs, even if every retry
      // window was somehow missed.
      if (panel.kind === "chrome") installContextMenuShim();

      for (const b of browsers.values()) b.hidden = true;
      const b = getBrowserFor(panel);
      b.hidden = false;
      activeBrowser = b;

      const isChrome = panel.kind === "chrome";
      btnBack.hidden    = isChrome;
      btnForward.hidden = isChrome;
      btnHome.hidden    = isChrome;

      applyWidth(panel);
      updateTitleFromBrowser(b);

      panelBox.hidden = false;
      splitter.hidden = floatMode();
      panelBox.setAttribute("data-active-panel", panel.id);

      let loaded = false;
      try {
        loaded = b.currentURI && b.currentURI.spec !== "about:blank";
      } catch (e) {}
      if (!loaded) loadInto(b, panel, panel.currentURL || panel.homeURL);

      // v0.8.5: the web-progress listener may attach AFTER the first
      // STATE_STOP (attach retries at 250ms; loads complete faster), so
      // the opening load would never heal. Fire the heal directly on
      // open with a delay - after the page settles and Places has
      // registered the icon for the loaded (post-redirect) URL.
      if (panel.kind === "web") {
        setTimeout(() => {
          try { healFavicon(panel.id, b); }
          catch (e) { log("favicon heal failed:", e); }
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
      refreshDim();
      updatePanelChecks();
    };

    const updatePanelChecks = () => {
      const id = activeId();
      for (const btn of panelSection.querySelectorAll("[data-baycat-panel]")) {
        btn.setAttribute("checked",
          btn.getAttribute("data-baycat-panel") === id ? "true" : "false");
      }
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
      return [...stock, ...web];
    };

    const buildPanelSection = () => {
      panelSection.replaceChildren();

      for (const stock of visibleStock()) {
        const btn = el("toolbarbutton", {
          class: "baycat-rail-button",
          label: msg(stock.labelKey),
          image: stock.icon,
          tooltiptext: msg(stock.labelKey),
          "data-baycat-panel": stock.id,
          "data-baycat-stock": "true",
        });
        btn.addEventListener("command", () => {
          const panel = allPanels().find(p => p.id === stock.id);
          if (activeId() === stock.id) hidePanel();
          else if (panel) showPanel(panel);
        });
        panelSection.appendChild(btn);
      }

      if (visibleStock().length && parsePanels().length) {
        panelSection.appendChild(el("menuseparator", { orient: "horizontal" }));
      }

      for (const panel of parsePanels()) {
          const btn = el("toolbarbutton", {
            class: "baycat-rail-button",
            label: labelFor(panel),
            image: panel.favicon || "page-icon:" + panel.homeURL,
            tooltiptext: labelFor(panel),
            "data-baycat-panel": panel.id,
            context: "baycat-webpanel-context",
          });
          btn.addEventListener("command", () => {
            if (activeId() === panel.id) hidePanel();
            else showPanel(panel);
          });
          panelSection.appendChild(btn);
      }

      const addBtn = el("toolbarbutton", {
        class: "baycat-rail-button",
        label: msg("sidePanelAddTitle"),
        image: "chrome://global/skin/icons/plus.svg",
        tooltiptext: msg("sidePanelAddTitle"),
      });
      addBtn.addEventListener("command", () => {
        const urlIn = { value: "" };
        const okUrl = Services.prompt.prompt(
          window, msg("sidePanelAddTitle"),
          msg("sidePanelAddPrompt"), urlIn, null, {});
        if (!okUrl) return;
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
        const railSep   = el("menuseparator");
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

      const panelMenu = el("menupopup", { id: "baycat-webpanel-context" });
      const ctxRemove = el("menuitem");
      panelMenu.appendChild(ctxRemove);
      rail.appendChild(panelMenu);
      panelMenu.addEventListener("popupshowing", () => {
        ctxRemove.setAttribute("label", msg("sidePanelRemoveTitle"));
      });
      rail.addEventListener("contextmenu", e => {
        const wsBtn = e.target.closest("[data-baycat-ws]");
        ctxWsId = wsBtn ? wsBtn.getAttribute("data-baycat-ws") : null;
        const pBtn = e.target.closest("[data-baycat-panel]");
        ctxTargetId = pBtn ? pBtn.getAttribute("data-baycat-panel") : null;
      });
      ctxRemove.addEventListener("command", () => {
        if (!ctxTargetId) return;
        if (stockById(ctxTargetId)) return; // stock panels aren't removable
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
          const panels = parsePanels();
          const p = panels.find(x => x.id === id);
          if (p && w >= MIN_WIDTH && w <= MAX_WIDTH) {
            p.width = w;
            writePanels(panels);
          }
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
            if (frameId !== null) { cancelAnimationFrame(frameId); applyFrame(); }
            Services.prefs.setIntPref(FWIDTH_PREF,
              Math.round(panelBox.getBoundingClientRect().width));
          };
          doc.addEventListener("mousemove", move);
          doc.addEventListener("mouseup", up);
        });

      // ---------------- pref observers ----------------

      const onPanelPrefChange = () => {
        const panels = parsePanels();
        const id = activeId();
        if (id && stockById(id)) return; // stock active - unaffected
        if (id && !panels.some(p => p.id === id)) hidePanel();
        buildPanelSection();
        updatePanelChecks();
      };

      const onStockPrefChange = () => {
        const id = activeId();
        if (id && stockById(id) && !visibleStock().some(s => s.id === id)) {
          hidePanel(); // active stock panel was just hidden/unlisted
        }
        buildPanelSection();
        updatePanelChecks();
      };

      const onEnabledChange = () => {
        const on = enabled();
        rail.hidden = !on;
        if (!on) hidePanel();
        else buildPanelSection();
      };

      const onSideChange  = () => applyFloat();
      const onFloatChange = () => applyFloat();

      Services.prefs.addObserver(DATA_PREF,    onPanelPrefChange);
      Services.prefs.addObserver(ENABLED_PREF, onEnabledChange);
      Services.prefs.addObserver(SIDE_PREF,     onSideChange);
      Services.prefs.addObserver(STOCK_PREF,    onStockPrefChange);
      Services.prefs.addObserver(FLOAT_PREF,    onFloatChange);
      if (BW) {
        const onWsPref = () => {
          buildWorkspaceSection();
          buildPanelSection();
        };
        Services.prefs.addObserver(WS_STORE_PREF, onWsPref);
        Services.prefs.addObserver(WS_ACTIVE_PREF, updateWorkspaceChecks);
      }

      // ---------------- public API ----------------

      const api = {
        addWebPanel(url, name = null) {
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
          log("Added web panel", id, norm);
          return id;
        },
        removeWebPanel(id) {
          writePanels(parsePanels().filter(p => p.id !== id));
          log("Removed web panel", id);
        },
        listWebPanels() { return parsePanels().map(p => ({ ...p })); },
        listStockPanels() { return visibleStock().map(s => ({ ...s })); },
        setStockVisible(id, visible) {
          const stock = stockById(id);
          if (!stock) return false;
          let current;
          try {
            current = Services.prefs.getStringPref(STOCK_PREF, "")
              .split(",").map(s => s.trim()).filter(Boolean);
          } catch (e) { current = []; }
          const defaults = STOCK_PANELS.filter(s => s.visibleByDefault)
            .map(s => s.id);
          const base = current.length ? current : defaults;
          const next = visible
            ? [...new Set([...base, id])]
            : base.filter(x => x !== id);
          Services.prefs.setStringPref(STOCK_PREF, next.join(","));
          log("Stock panel", id, visible ? "shown" : "hidden");
          return true;
        },
        get openPanelId() { return activeId(); },
        openPanel(id) {
          const panel = allPanels().find(p => p.id === id);
          if (panel) showPanel(panel);
        },
        closePanel() { hidePanel(); },
      };
      window.BaycatSidePanels = api;

      // ---------------- boot ----------------

      const boot = () => {
        rail.hidden = !enabled();
        applyFloat();
        buildWorkspaceSection();
        buildPanelSection();
        buildBottomSection();

        btnBack.setAttribute("tooltiptext", msg("sidePanelBack"));
        btnForward.setAttribute("tooltiptext", msg("sidePanelForward"));
        btnReload.setAttribute("tooltiptext", msg("sidePanelReload"));
        btnHome.setAttribute("tooltiptext", msg("sidePanelHome"));
        btnClose.setAttribute("tooltiptext", msg("sidePanelClose"));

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
