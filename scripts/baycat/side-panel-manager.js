// ==UserScript==
// @name           Baycat Side Panel Manager
// @description    Baycat side panel. v0.6.3: workspace icons with a
//                 PANEL-based picker (menupopups zero-sized; a panel
//                 sizes to content). Call-time pack resolution,
//                 XUL-safe disabled, URL normalisation, favicon heal,
//                 dim poller, never-disabled nav, keep-alive, per-panel
//                 width, currentURL persistence, i18n gate.
// @author         Conor
// @license        MPL-2.0
// @include        main
// @version        0.6.3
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
  const WS_STORE_PREF  = "baycat.workspaces.store";
  const WS_ACTIVE_PREF = "baycat.workspaces.active";

  const ID_RE         = /^[a-z0-9-]{1,32}$/;
  const DEFAULT_WIDTH = 340;
  const MIN_WIDTH     = 200;
  const MAX_WIDTH     = 800;
  const DIM_POLL_MS   = 300;
  const PICKER_COLS   = 5;

  const doc = window.document;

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
    const panel = parsePanels().find(p => p.id === activeId());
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
    const panel = parsePanels().find(p => p.id === activeId());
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
  const wsResetIcon  = el("menuitem");
  const wsSep        = el("menuseparator");
  wsMenu.appendChild(wsChangeIcon);
  wsMenu.appendChild(wsResetIcon);
  wsMenu.appendChild(wsSep);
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
    wsResetIcon.setAttribute("label", msg("sidePanelResetIcon"));
    if (packReady && ws) {
      wsChangeIcon.removeAttribute("disabled");
    } else {
      wsChangeIcon.setAttribute("disabled", "true");
    }
    if (packReady && ws && ws.icon) {
      wsResetIcon.removeAttribute("disabled");
    } else {
      wsResetIcon.setAttribute("disabled", "true");
    }
  });

  wsChangeIcon.addEventListener("command", () => {
    if (!ctxWsId) return;
    buildPickerRows();
    const wsBtn =
      wsSection.querySelector(`[data-baycat-ws="${ctxWsId}"]`);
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
      log("picker state:", wsPicker.state,
        "children:", wsPickerBody.childElementCount,
        "rect:", JSON.stringify(wsPicker.getBoundingClientRect()));
    }, 0);
  });

  wsResetIcon.addEventListener("command", () => {
    if (!ctxWsId) return;
    if (BW.setWorkspaceIcon(ctxWsId, null)) {
      log("Workspace", ctxWsId, "icon reset to default.");
    }
  });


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

    // ---------------- favicon heal ----------------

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

    const fallbackNetworkIcon = (panelId, pageURI, pageSpec) => {
      const btn = buttonForPanel(panelId);
      if (!btn) return;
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
          btn.setAttribute("image", resolved);
          log("favicon fallback set for", pageSpec, "->", resolved);
        })
        .catch(e => log("favicon fallback failed for", pageSpec, ":", e));
    };

    const healFavicon = (panelId, b) => {
      const btn = buttonForPanel(panelId);
      if (!btn) return;
      let spec = null;
      try { spec = b.currentURI?.spec; } catch (e) {}
      if (!spec || spec === "about:blank") return;

      let uri;
      try { uri = Services.io.newURI(spec); } catch (e) { return; }

      const PU = getPlacesUtils();
      if (!PU) { log("favicon heal: PlacesUtils unavailable."); return; }

      const attempt = step => {
        if (!buttonForPanel(panelId)) return;
        try {
          PU.favicons.getFaviconURLForPage(uri, iconURI => {
            if (iconURI) {
              btn.setAttribute("image", iconURI.spec);
              log("favicon set for", spec, "->", iconURI.spec);
            } else if (step < FAVICON_RETRY_DELAYS.length) {
              log("favicon heal: no icon yet for", spec,
                "(attempt", step + 1, "of", FAVICON_RETRY_DELAYS.length + ")");
              setTimeout(() => attempt(step + 1), FAVICON_RETRY_DELAYS[step]);
            } else {
              log("favicon heal: Places has no icon for", spec,
                "after all retries - trying network fallback.");
              fallbackNetworkIcon(panelId, uri, spec);
            }
          });
        } catch (e) {
          log("favicon heal failed:", e);
        }
      };
      attempt(0);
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
        healFavicon(panel.id, b);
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

      panelBox.hidden = true === false && true; // placeholder never true
      panelBox.hidden = false;
      splitter.hidden = false;
      panelBox.setAttribute("data-active-panel", panel.id);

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
    rail.addEventListener("contextmenu", e => {
      const wsBtn = e.target.closest("[data-baycat-ws]");
      ctxWsId = wsBtn ? wsBtn.getAttribute("data-baycat-ws") : null;
      const pBtn = e.target.closest("[data-baycat-panel]");
      ctxTargetId = pBtn ? pBtn.getAttribute("data-baycat-panel") : null;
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
        side(), "; workspaces:", BW ? "yes" : "no",
        "; icon pack:", pack() ? "yes" : "no");
    };

    if (window.BaycatI18n?.ready &&
        typeof window.BaycatI18n.ready.then === "function") {
      window.BaycatI18n.ready.then(boot, boot);
    } else {
      boot();
    }
  })();
