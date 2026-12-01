// ==UserScript==
// @name           Baycat Side Panel Manager
// @description    Baycat side panel (separate from the native sidebar).
//                 v0.5.9: dim indicator now POLL-refreshed (300ms while a
//                 panel is open) instead of event-only - load/
//                 DOMTitleChanged on remote browsers fire unreliably, so
//                 the dim only updated after the first arrow click. Poller
//                 stops when the panel closes. Event refreshes kept as a
//                 fast path. Click contract unchanged: arrows never
//                 disabled, every click navigates or logs why not.
//                 Carried: original header order, live titles, 3 rail
//                 sections, side pref + live flip, keep-alive,
//                 currentURL persistence, per-panel width, i18n gate.
// @author         Conor
// @license        MPL-2.0
// @include        main
// @version        0.5.9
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

  const DATA_PREF      = "baycat.sidePanel.panels";
  const ENABLED_PREF   = "baycat.sidePanel.enabled";
  const SIDE_PREF      = "baycat.sidePanel.side";
  const WS_STORE_PREF  = "baycat.workspaces.store";
  const WS_ACTIVE_PREF = "baycat.workspaces.active";

  const ID_RE         = /^[a-z0-9-]{1,32}$/;
  const DEFAULT_WIDTH = 340;
  const MIN_WIDTH     = 200;
  const MAX_WIDTH     = 800;
  const DIM_POLL_MS   = 300;

  const doc = window.document;

  // ---------------- panel store ----------------

  const normalize = p => {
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
    return entry;
  };

  const parsePanels = () => {
    let raw;
    try {
      raw = JSON.parse(Services.prefs.getStringPref(DATA_PREF, "[]"));
    } catch (e) { return []; }
    if (!Array.isArray(raw)) return [];
    return raw.map(normalize).filter(Boolean);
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
  const bottomSection = el("vbox", { id: "baycat-rail-bottom",    class: "baycat-rail-section" });
  rail.appendChild(wsSection);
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

  mainBox.appendChild(rail);
  mainBox.appendChild(panelBox);
  mainBox.appendChild(splitter);

  const placeBox = () => {
    const orders = [...mainBox.children]
      .filter(n => n !== rail && n !== panelBox && n !== splitter)
      .map(n => parseFloat(getComputedStyle(n).order) || 0);
    const max = orders.length ? Math.max(...orders) : 0;
    const min = orders.length ? Math.min(...orders) : 0;
    if (side() === "start") {
      rail.style.order     = String(min - 3);
      panelBox.style.order = String(min - 2);
      splitter.style.order = String(min - 1);
    } else {
      splitter.style.order = String(max + 1);
      panelBox.style.order = String(max + 2);
      rail.style.order     = String(max + 3);
    }
  };

  // ---------------- helpers ----------------

  const setTitle = t => headerTitle.setAttribute("value", t);

  let activeBrowser = null;
  const activeId = () =>
    panelBox.hidden ? null : panelBox.getAttribute("data-active-panel");

  const navButton = (id, tooltipKey, onClick) => {
    const b = el("toolbarbutton", { id, class: "baycat-header-button" });
    b.addEventListener("command", onClick);
    header.appendChild(b);
    return b;
  };

  // ---------------- header buttons (original order) ----------------

  const btnBack = navButton("baycat-nav-back", "", () => doNav("back"));
  const btnForward = navButton("baycat-nav-forward", "", () => doNav("forward"));
  const btnReload = navButton("baycat-nav-reload", "", () => doNav("reload"));
  const btnHome = navButton("baycat-nav-home", "", () => {
    if (!activeBrowser) return log("Home: no active panel.");
    const panel = parsePanels().find(p => p.id === activeId());
    if (!panel) return log("Home: no panel entry for", activeId());
    loadInto(activeBrowser, panel, panel.homeURL);
    log("Home:", panel.homeURL);
  });
  const btnClose = navButton("baycat-nav-close", "", () => hidePanel());

  // ---------------- navigation ----------------
  // Arrows are NEVER [disabled]; clicks always fire and navigate or log
  // why not. baycat-dim is VISUAL-ONLY and now POLL-refreshed: the load/
  // DOMTitleChanged events on remote browsers proved unreliable, leaving
  // the dim stale until the first click. The poller reads two properties
  // every 300ms while a panel is open - negligible cost, self-correcting
  // no matter how navigation happened (link, redirect, pushState, form).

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
    const panel = parsePanels().find(p => p.id === activeId());
    setTitle(panel ? labelFor(panel) : (title || ""));
  };

  // ---------------- workspaces section ----------------

  const WS_ICON = "chrome://global/skin/icons/defaultFavicon.svg";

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
        image: WS_ICON,
        tooltiptext: ws.name,
        "data-baycat-ws": ws.id,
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

  // ---------------- panel host ----------------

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
    const width = Math.min(MAX_WIDTH,
      Math.max(MIN_WIDTH, panel.width || DEFAULT_WIDTH));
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
      const panels = parsePanels();
      const p = panels.find(x => x.id === panelId);
      if (p && p.currentURL !== url) {
        p.currentURL = url;
        writePanels(panels);
      }
    }, 500);
  };

  const getBrowserFor = panel => {
    if (browsers.has(panel.id)) return browsers.get(panel.id);
    const attrs = {
      class: "baycat-webpanel-browser",
      flex: "1",
      nodefaultsrc: "true",
      hidden: "true",
      type: "content",
    };
    if (panel.kind === "web") {
      Object.assign(attrs, { maychangeremoteness: "true", remote: "true" });
    }
    const b = el("browser", attrs);

    b.addEventListener("DOMTitleChanged", () => {
      updateTitleFromBrowser(b);
      refreshDim();
    });
    b.addEventListener("load", () => {
      updateTitleFromBrowser(b);
      refreshDim();
      persistCurrentURL(panel.id);
    }, { capture: true });

    panelBox.appendChild(b);
    browsers.set(panel.id, b);
    return b;
  };

  const showPanel = panel => {
    for (const b of browsers.values()) b.hidden = true;
    const b = getBrowserFor(panel);
    b.hidden = false;
    activeBrowser = b;

    applyWidth(panel);
    updateTitleFromBrowser(b);

    panelBox.hidden = false;
    splitter.hidden = false;
    panelBox.setAttribute("data-active-panel", panel.id);

    // KEEP-ALIVE: only load if this browser has never shown a page.
    let loaded = false;
    try {
      loaded = b.currentURI && b.currentURI.spec !== "about:blank";
    } catch (e) {}
    if (!loaded) loadInto(b, panel, panel.currentURL);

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

  // ---------------- web panels section ----------------

  const buildPanelSection = () => {
    panelSection.replaceChildren();
    const panels = parsePanels();
    for (const panel of panels) {
      const btn = el("toolbarbutton", {
        class: "baycat-rail-button",
        label: labelFor(panel),
        image: "page-icon:" + panel.homeURL,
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
      const url = okUrl ? urlIn.value.trim() : "";
      if (!/^https?:\/\//.test(url)) return;
      const id = api.addWebPanel(url);
      const panel = parsePanels().find(p => p.id === id);
      if (panel) showPanel(panel);
    });
    panelSection.appendChild(addBtn);
    pruneBrowsers(new Set(panels.map(p => p.id)));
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
  railMenu.appendChild(moveItem);
  rail.appendChild(railMenu);
  railMenu.addEventListener("popupshowing", () => {
    moveItem.setAttribute("label",
      side() === "end" ? msg("sidePanelMoveLeft") : msg("sidePanelMoveRight"));
  });
  moveItem.addEventListener("command", () => {
    Services.prefs.setStringPref(SIDE_PREF, side() === "end" ? "start" : "end");
  });

  const panelMenu = el("menupopup", { id: "baycat-webpanel-context" });
  const ctxRemove = el("menuitem");
  panelMenu.appendChild(ctxRemove);
  rail.appendChild(panelMenu);
  panelMenu.addEventListener("popupshowing", () => {
    ctxRemove.setAttribute("label", msg("sidePanelRemoveTitle"));
  });
  let ctxTargetId = null;
  rail.addEventListener("contextmenu", e => {
    const btn = e.target.closest("[data-baycat-panel]");
    ctxTargetId = btn ? btn.getAttribute("data-baycat-panel") : null;
  });
  ctxRemove.addEventListener("command", () => {
    if (!ctxTargetId) return;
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

  // ---------------- pref observers ----------------

  const onPanelPrefChange = () => {
    const panels = parsePanels();
    const id = activeId();
    if (id && !panels.some(p => p.id === id)) hidePanel();
    buildPanelSection();
    updatePanelChecks();
  };

  const onEnabledChange = () => {
    const on = enabled();
    rail.hidden = !on;
    if (!on) hidePanel();
    else buildPanelSection();
  };

  const onSideChange = () => placeBox();

  Services.prefs.addObserver(DATA_PREF,    onPanelPrefChange);
  Services.prefs.addObserver(ENABLED_PREF, onEnabledChange);
  Services.prefs.addObserver(SIDE_PREF,    onSideChange);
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
      const id = "wp-" + Date.now().toString(36) +
        "-" + Math.round(Math.random() * 1e6).toString(36);
      const panels = parsePanels();
      const entry = { id, kind: "web", homeURL: String(url),
                      currentURL: String(url) };
      if (name) entry.name = String(name);
      panels.push(entry);
      writePanels(panels);
      log("Added web panel", id, url);
      return id;
    },
    removeWebPanel(id) {
      writePanels(parsePanels().filter(p => p.id !== id));
      log("Removed web panel", id);
    },
    listWebPanels() { return parsePanels().map(p => ({ ...p })); },
    get openPanelId() { return activeId(); },
    openPanel(id) {
      const panel = parsePanels().find(p => p.id === id);
      if (panel) showPanel(panel);
    },
    closePanel() { hidePanel(); },
  };
  window.BaycatSidePanels = api;

  // ---------------- boot ----------------

  const boot = () => {
    rail.hidden = !enabled();
    placeBox();
    buildWorkspaceSection();
    buildPanelSection();
    buildBottomSection();

    btnBack.setAttribute("tooltiptext", msg("sidePanelBack"));
    btnForward.setAttribute("tooltiptext", msg("sidePanelForward"));
    btnReload.setAttribute("tooltiptext", msg("sidePanelReload"));
    btnHome.setAttribute("tooltiptext", msg("sidePanelHome"));
    btnClose.setAttribute("tooltiptext", msg("sidePanelClose"));

    refreshDim();

    log("Ready.", parsePanels().length, "web panel(s); side:",
      side(), "; workspaces:", BW ? "yes" : "no");
  };

  if (window.BaycatI18n?.ready &&
      typeof window.BaycatI18n.ready.then === "function") {
    window.BaycatI18n.ready.then(boot, boot);
  } else {
    boot();
  }
})();
