// ==UserScript==
// @name           Baycat Workspace UI
// @description    Native-controls UI over the BaycatWorkspaces API.
//                 Three entry points, built ONLY from native chrome
//                 components (no inline CSS from this script):
//                   1. A section inside the "List all tabs" panelview:
//                      a flat list of toolbarbutton class="subviewbutton"
//                      rows (the vocabulary PanelUI subviews natively
//                      support - menuitems are inert in a panelview, and
//                      menu-into-menupopup drill-downs are poor UX; both
//                      tried in earlier versions). Rows:
//                        toolbarseparator (top, separates from native
//                        items above such as "View All Tabs"),
//                        one subviewbutton per workspace with
//                        checked="true" on the active one - Firefox's
//                        .subviewbutton[checked] rule paints check.svg
//                        into the icon slot; workspace rows carry the
//                        extra attribute data-baycat-workspace="true" so
//                        the Baycat stylesheet can reserve an equal icon
//                        gutter on WORKSPACE ROWS ONLY (action rows
//                        New/Rename/Delete are plain and excluded),
//                        toolbarseparator,
//                        "New workspace...", "Rename current..." (ANY
//                        workspace incl. Default), "Delete current..."
//                        (non-default only).
//                      The section is appended INTO the panelview's
//                      .panel-subview-body vbox (not the panelview root)
//                      so it inherits the native body padding - the
//                      v0.2.8 "not enough padding at the end" bug was
//                      caused by sitting outside that body.
//                      The section is marked with data-baycat-item and
//                      rebuilt fresh on every view open.
//                   2. A Workspaces button in the tabs toolbar, registered
//                      with CustomizableUI as a real toolbar widget:
//                      draggable/rearrangeable in Customize mode, placement
//                      persisted by Firefox.
//                      Widget lifecycle lessons (v0.3.0..v0.3.4):
//                        - the per-window construction callback for
//                          type="custom" widgets is onBuild (NOT "build",
//                          which CUI silently ignores - v0.3.0);
//                        - a widget registered AFTER the toolbars have
//                          built needs its node materialised into each
//                          already-built window via
//                          ensureWidgetPlacedInWindow(aWidgetId, aWindow) -
//                          ID FIRST, WINDOW SECOND (v0.3.0/v0.3.2 passed
//                          them reversed; v0.3.3 fixed);
//                        - REGISTRATION GUARD: never guard createWidget on
//                          truthiness of CUI.getWidget(id) alone. Once a
//                          placement for the id has been saved, CUI's
//                          public getWidget() returns a wrapper object
//                          (provider "xul", isGroup true) for ANY id with
//                          a saved placement - registered or not. Guard on
//                          the returned widget carrying OUR onBuild
//                          instead (v0.3.3 fix);
//                        - DEFAULT POSITION (v0.3.4): on FIRST placement
//                          only (no saved placement exists), the widget is
//                          inserted just LEFT of the native View All Tabs
//                          button (widget id "alltabs-button", confirmed
//                          against gTabsPanel.kElements), via
//                          getWidgetIdsInArea(AREA_TABSTRIP) +
//                          addWidgetToArea(id, area, position). Falls back
//                          to plain append if alltabs-button is absent.
//                          Never runs once a placement is saved, so user
//                          customisations always win.
//                      Menupopup: menuseparator + radio-type workspace
//                      menuitems (native one-of-N checkmarks) + separator
//                      + New/Rename/Delete.
//                   3. A "Move to workspace" submenu in the tab context
//                      menu (menupopup grammar).
//                 All strings come from BaycatI18n (i18n.js + i18n/en.json)
//                 via format(key, vars) with {{placeholder}} interpolation;
//                 no inline user-visible strings remain. Name uniqueness is
//                 enforced via the manager's isNameTaken with a re-prompt
//                 loop (alert + reopen, text preserved; Cancel exits).
//                 Delete confirms via a dialog naming the workspace and
//                 warning it cannot be undone; the manager CLOSES the
//                 workspace's tabs (pins included), it never relocates
//                 them.
//                 The toolbar button is deliberately left without an icon;
//                 css/baycat/ provides one (and the workspace-row gutter
//                 rules noted above).
//                 The all-tabs panel UI is inert markup inside <template
//                 id="allTabsMenu-container"> until stamped; the script
//                 calls gTabsPanel.initElements() FIRST (the template must
//                 still exist when it runs) so Firefox performs the
//                 stamping, ref-caching and flag-setting itself; manual
//                 stamping is only a fallback that mirrors all three steps.
//                 Depends on BaycatWorkspaces (workspace-manager.js) and
//                 BaycatI18n (i18n.js); exits quietly if either is absent.
//                 UI construction awaits BaycatI18n.ready first so locale
//                 packs are in place before any menu is built.
// @author         Conor
// @license        MPL-2.0
// @include        main
// @version        0.3.4
// ==/UserScript==

(() => {
  "use strict";
  if (window.__baycatUI) return;

  const BW = window.BaycatWorkspaces;
  if (!BW) {
    // Loaded before the manager (or the manager failed to load).
    // Do not half-initialise; the loader logs the dependency error already.
    console.log("[Baycat][UI]", "BaycatWorkspaces not found - UI not started.");
    return;
  }
  window.__baycatUI = true;

  const TAG = "[Baycat][UI]";
  const log = (...a) => console.log(TAG, ...a);

  const I18N = window.BaycatI18n;

  // All user-visible text resolves through i18n; see scripts/baycat/i18n/en.json.
  const msg = (key, vars) =>
    I18N ? I18N.format(key, vars) : key;

  const WIDGET_ID = "baycat-workspaces-button";
  const ALLTABS_BUTTON_ID = "alltabs-button"; // native View All Tabs button

  // ---------------- helpers --------------------------------------------------

  const el = (name, attrs = {}) => {
    const node = document.createXULElement(name);
    for (const [k, v] of Object.entries(attrs)) {
      node.setAttribute(k, v);
    }
    return node;
  };

  const promptText = (title, message, initial) => {
    const input = { value: initial || "" };
    const ok = Services.prompt.prompt(
      window, title, message, input, null, { value: false }
    );
    return ok ? input.value.trim() : null;
  };

  const alert = (title, message) => {
    Services.prompt.alert(window, title, message);
  };

  /**
   * Prompt for a workspace name, enforcing uniqueness via the manager's
   * isNameTaken rule with a re-prompt loop: on a clash, alert and reopen
   * with the previous text preserved. Returns the accepted name, or null
   * if the user cancelled/escaped at any point.
   */
  const promptUniqueName = (titleKey, { initial = "", exceptId = null } = {}) => {
    let name = promptText(msg(titleKey), msg(titleKey), initial);
    while (
      name !== null &&
      name !== "" &&
      BW.isNameTaken(name, exceptId)
    ) {
      alert(msg("nameTakenTitle"), msg("nameTakenMsg", { name }));
      name = promptText(msg(titleKey), msg(titleKey), name);
    }
    // Empty or whitespace-only after a cancel-equivalent: treat as cancel.
    return name || null;
  };

  const newWorkspaceFlow = () => {
    const name = promptUniqueName("newWorkspace");
    if (!name) return;
    const id = BW.createWorkspace(name);
    BW.switchWorkspace(id);
  };

  const renameCurrentFlow = () => {
    const id = BW.currentWorkspace;
    const ws = BW.listWorkspaces().find(w => w.id === id);
    const name = promptUniqueName("renameCurrent", {
      initial: ws?.name,
      exceptId: id, // the workspace's own name never clashes with itself
    });
    if (!name) return;
    if (name === (ws?.name || "").trim()) return; // unchanged: no-op
    BW.renameWorkspace(id, name);
  };

  const deleteCurrentFlow = () => {
    const id = BW.currentWorkspace;
    if (id === BW.defaultWorkspace) return; // never delete default
    const ws = BW.listWorkspaces().find(w => w.id === id);
    const pressed = Services.prompt.confirmEx(
      window,
      msg("deleteConfirmTitle"),
      msg("deleteConfirmMsg", { name: ws?.name || id }),
      Services.prompt.STD_YES_NO_BUTTONS,
      null, null, null, null, { value: false }
    );
    if (pressed === 0) BW.deleteWorkspace(id);
  };

  // ---------------- section builder ----------------------------------------------

  /**
   * Workspace row for the requested vocabulary.
   *   kind "menu"  -> menuitem type="radio" + name group (native
   *                   one-of-N checkmark in menupopups)
   *   kind "panel" -> toolbarbutton class="subviewbutton" with
   *                   checked="true" on the active workspace, plus the
   *                   data-baycat-workspace attribute (so stylesheet
   *                   gutter rules can target workspace rows only -
   *                   action rows are excluded). Firefox's
   *                   .subviewbutton[checked] rule paints check.svg into
   *                   the icon slot; the gutter reservation lives in
   *                   css/baycat/, per the no-inline-CSS rule.
   */
  const selectableItem = (kind, label, { checked = false, command } = {}) => {
    let node;
    if (kind === "panel") {
      node = el("toolbarbutton", {
        class: "subviewbutton",
        label,
        "data-baycat-workspace": "true",
        ...(checked ? { checked: "true" } : {}),
      });
    } else {
      node = el("menuitem", {
        label,
        type: "radio",
        name: "baycat-workspaces",
        ...(checked ? { checked: "true" } : {}),
      });
    }
    if (command) node.addEventListener("command", command);
    return node;
  };

  /** Divider in the right vocabulary for its context. */
  const dividerItem = kind =>
    kind === "panel" ? el("toolbarseparator") : el("menuseparator");

  /** Plain action row (no checkmark semantics) in the right vocabulary. */
  const actionItem = (kind, label, command) => {
    const node =
      kind === "panel"
        ? el("toolbarbutton", { class: "subviewbutton", label })
        : el("menuitem", { label });
    if (command) node.addEventListener("command", command);
    return node;
  };

  /**
   * Build the full workspace section into `container` in the vocabulary
   * of `kind` ("menu" or "panel"): leading divider, workspace list,
   * divider, then the management actions (Delete only offered for
   * non-default workspaces). The leading divider separates the section
   * from the native content above it (e.g. "View All Tabs" in the
   * all-tabs panel). Used by the all-tabs panelview and the toolbar
   * popup.
   */
  const buildSection = (container, kind) => {
    container.appendChild(dividerItem(kind));
    for (const ws of BW.listWorkspaces()) {
      const isCurrent = ws.id === BW.currentWorkspace;
      container.appendChild(selectableItem(kind, ws.name, {
        checked: isCurrent,
        command: isCurrent ? null : () => BW.switchWorkspace(ws.id),
      }));
    }
    container.appendChild(dividerItem(kind));
    container.appendChild(actionItem(kind, msg("newWorkspace"), newWorkspaceFlow));
    // Rename is available for ANY workspace, including Default (the
    // manager permits it; only deletion is default-restricted).
    container.appendChild(actionItem(kind, msg("renameCurrent"), renameCurrentFlow));
    if (BW.currentWorkspace !== BW.defaultWorkspace) {
      container.appendChild(actionItem(kind, msg("deleteCurrent"), deleteCurrentFlow));
    }
  };

  // 1. "List all tabs" panel view ------------------------------------------
  // The entire all-tabs panel UI is inert markup inside <template
  // id="allTabsMenu-container"> until stamped into the live document.
  // Firefox's gTabsPanel.initElements() performs the stamping AND caches
  // the element refs AND sets its _initializedElements flag; its later
  // init() depends on all three. Therefore:
  //   - we call gTabsPanel.initElements() FIRST (template still present,
  //     so it succeeds and Firefox's state stays fully consistent);
  //   - only if that API is unavailable do we stamp manually, mirroring
  //     all three steps (refs + flag included) so Firefox's own init()
  //     still works afterwards.
  //
  // The section is appended into the view's .panel-subview-body child
  // (where ALL native panel content lives and which carries the body
  // padding), not onto the panelview root - appending at the root puts
  // our rows outside the padded body (v0.2.8 bug).
  const ALLTABS_TEMPLATE_ID = "allTabsMenu-container";
  const ALLTABS_VIEW_ID = "allTabsMenu-allTabsView";

  const setupAllTabsSection = () => {
    let stamped = false;

    // Preferred path: let Firefox stamp, exactly as it would on first
    // button click.
    if (typeof window.gTabsPanel?.initElements === "function") {
      try {
        window.gTabsPanel.initElements();
        stamped = true;
        log("All-tabs template stamped via gTabsPanel.initElements().");
      } catch (e) {
        log("gTabsPanel.initElements failed:", e);
      }
    }

    // Fallback: stamp manually. Mirror initElements completely - refs and
    // flag as well as the replaceWith - so Firefox's own later init() is
    // consistent with the stamped document.
    if (!stamped) {
      const template = document.getElementById(ALLTABS_TEMPLATE_ID);
      if (template?.content) {
        template.replaceWith(template.content);
        if (window.gTabsPanel?.kElements) {
          for (const [key, id] of Object.entries(window.gTabsPanel.kElements)) {
            window.gTabsPanel[key] = document.getElementById(id);
          }
          window.gTabsPanel._initializedElements = true;
        }
        stamped = true;
        log("All-tabs template stamped manually.");
      }
    }

    if (!stamped && !document.getElementById(ALLTABS_VIEW_ID)) {
      log(`#${ALLTABS_TEMPLATE_ID} not found and view absent - all-tabs section not installed.`);
      return;
    }

    const view = document.getElementById(ALLTABS_VIEW_ID);
    if (!view) {
      log(`#${ALLTABS_VIEW_ID} not found even after stamping - all-tabs section not installed.`);
      return;
    }

    // The padded native body: all native content lives here; append
    // alongside it rather than at the view root.
    const host = view.querySelector(":scope > .panel-subview-body") || view;

    // Rebuild the marked section fresh on every view open so the list
    // always reflects the current registry.
    const rebuild = () => {
      for (const node of host.querySelectorAll("[data-baycat-item]")) {
        node.remove();
      }
      const before = new Set([...host.children]);
      buildSection(host, "panel");
      for (const node of host.children) {
        if (!before.has(node)) {
          node.setAttribute("data-baycat-item", "true");
        }
      }
    };

    view.addEventListener("ViewShowing", rebuild);
    // Some Firefox builds use popupshown for this panel view.
    view.addEventListener("popupshown", rebuild);
    rebuild();
    log("All-tabs section installed.");
  };

  // 2. Tabs-toolbar Workspaces button ------------------------------------------
  // Registered with CustomizableUI as a REAL toolbar widget: draggable in
  // Customize mode, placement persisted by Firefox.
  //
  // Registration rules (all learned from CUI's source/tests; see header):
  //   1. createWidget with onBuild (NOT "build") and defaultArea.
  //   2. GUARD on the returned widget carrying OUR onBuild - getWidget()
  //      truthiness is meaningless once a placement for the id is saved.
  //   3. ensureWidgetPlacedInWindow(ID, window) - id first - materialises
  //      the node in this already-built window; no-op if present.
  //   4. Default position: first placement only, inserted just left of
  //      alltabs-button; saved user placements are never touched.
  // Fallback to direct DOM insertion only if CUI is absent.
  const buildToolbarButton = () => {
    const popup = el("menupopup", { id: "baycat-workspaces-popup" });
    popup.addEventListener("popupshowing", () => {
      while (popup.firstChild) popup.firstChild.remove();
      buildSection(popup, "menu");
    });

    // No icon here by design: css/baycat/ provides one via stylesheet.
    const button = el("toolbarbutton", {
      id: WIDGET_ID,
      class: "toolbarbutton-1 chromeclass-toolbar-additional",
      label: msg("toolbarButtonLabel"),
      tooltip: "dynamic-shortcut-tooltip",
    });
    button.appendChild(popup);
    button.addEventListener("command", e => {
      popup.openPopup(button, "after_start", 0, 0, true, null, e);
    });
    return button;
  };

  const setupToolbarWidget = () => {
    const CUI = window.CustomizableUI;

    if (typeof CUI?.createWidget !== "function") {
      // Very unlikely; keep a plain DOM insertion as the fallback.
      if (document.getElementById(WIDGET_ID)) return;
      const tabs = document.getElementById("tabbrowser-tabs");
      if (tabs?.parentNode) {
        tabs.after(buildToolbarButton());
        log("Toolbar button installed (direct DOM - no CustomizableUI).");
      } else {
        log("#tabbrowser-tabs not found - toolbar button not installed.");
      }
      return;
    }

    // Guard on OUR onBuild, not on getWidget truthiness (see header).
    const registered = CUI.getWidget(WIDGET_ID);
    if (!registered?.onBuild) {
      try {
        CUI.createWidget({
          id: WIDGET_ID,
          type: "custom",
          defaultArea: CUI.AREA_TABSTRIP,
          onBuild: buildToolbarButton, // invoked per browser window by CUI
        });
        log("CustomizableUI widget registered:", WIDGET_ID);
      } catch (e) {
        log("createWidget failed:", e);
      }
    }

    // Default position, FIRST PLACEMENT ONLY: just left of the native
    // View All Tabs button. A saved placement (user's own arrangement)
    // always wins and this block is then skipped entirely.
    if (!CUI.getPlacementOfWidget(WIDGET_ID)) {
      try {
        const ids = CUI.getWidgetIdsInArea(CUI.AREA_TABSTRIP);
        const allTabsIdx = ids.indexOf(ALLTABS_BUTTON_ID);
        CUI.addWidgetToArea(
          WIDGET_ID,
          CUI.AREA_TABSTRIP,
          allTabsIdx >= 0 ? allTabsIdx : undefined
        );
        log(allTabsIdx >= 0
          ? `Widget placed left of ${ALLTABS_BUTTON_ID} (position ${allTabsIdx}).`
          : `${ALLTABS_BUTTON_ID} not found - widget appended to tabstrip.`);
      } catch (e) {
        log("Default placement failed:", e);
      }
    }

    // Materialise the node in THIS window (toolbars already built by the
    // time this script runs). Arguments: WIDGET ID FIRST, window second.
    // No-op if the node already exists here; never alters placement.
    try {
      CUI.ensureWidgetPlacedInWindow(WIDGET_ID, window);
      log("Widget materialised in window:", WIDGET_ID);
    } catch (e) {
      log("ensureWidgetPlacedInWindow failed:", e);
    }
  };

  // 3. Tab context menu: Move to workspace ------------------------------------
  const TAB_CONTEXT_MENU_ID = "tabContextMenu";

  const setupTabContextMenu = () => {
    const ctx = document.getElementById(TAB_CONTEXT_MENU_ID);
    if (!ctx) {
      log(`#${TAB_CONTEXT_MENU_ID} not found - tab menu not installed.`);
      return;
    }

    const submenu = el("menupopup");
    const moveMenu = el("menu", { label: msg("moveTo") });
    moveMenu.appendChild(submenu);

    submenu.addEventListener("popupshowing", () => {
      while (submenu.firstChild) submenu.firstChild.remove();
      const contextTab = window.TabContextMenu?.contextTab;
      if (!contextTab) return;
      const tabWs =
        contextTab.getAttribute(BW.ATTR) || BW.defaultWorkspace;
      for (const ws of BW.listWorkspaces()) {
        if (ws.id === tabWs) continue;
        const item = el("menuitem", { label: ws.name });
        item.addEventListener("command", () => {
          BW.moveTabToWorkspace(contextTab, ws.id);
        });
        submenu.appendChild(item);
      }
      if (!submenu.firstChild) {
        submenu.appendChild(el("menuitem", {
          label: msg("noOtherWorkspaces"),
          disabled: "true",
        }));
      }
    });

    ctx.appendChild(el("menuseparator", { "data-baycat-section": "true" }));
    moveMenu.setAttribute("data-baycat-section", "true");
    ctx.appendChild(moveMenu);
  };

  // ---------------- boot -------------------------------------------------------

  // I18n loads asynchronously (fetch of JSON packs); wait for it before
  // constructing any UI so menus never render with raw keys. The toolbar
  // button and tab menu install immediately after i18n resolves; the
  // all-tabs section stamps its template and attaches in the same pass.
  const boot = () => {
    setupToolbarWidget();
    setupTabContextMenu();
    setupAllTabsSection();
    log("UI ready.");
  };

  if (I18N?.ready && typeof I18N.ready.then === "function") {
    I18N.ready.then(boot, boot); // boot either way; msg() falls back to keys
  } else {
    boot();
  }
})();
