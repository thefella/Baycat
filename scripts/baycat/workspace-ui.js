// ==UserScript==
// @name           Baycat Workspace UI
// @description    Native-controls UI over the BaycatWorkspaces API.
//                 Two entry points, both built ONLY from native chrome
//                 components (no custom styling, no inline CSS):
//                   1. A section inside the "List all tabs" panel view
//                      (#allTabsMenu-allTabsView), rebuilt on every open.
//                   2. A toolbarbutton with a menupopup next to the tab
//                      strip (created lazily, CustomizableUI-compatible
//                      placement comes later with the side panel work).
//                 Menus: workspace list (click to switch, current marked
//                 with a native radio-type checkmark - no text glyphs),
//                 New workspace..., Rename current... (available for ANY
//                 workspace, including Default), Delete current... (only
//                 for non-default workspaces).
//                 Name uniqueness is enforced in the UI with a re-prompt
//                 loop: a taken name (case-insensitive, per the manager's
//                 isNameTaken rule) raises a native alert explaining the
//                 clash and re-opens the prompt with the text preserved;
//                 Cancel/Escape always exits cleanly. The rename flow
//                 also ignores a submission that leaves the name unchanged.
//                 Delete shows a confirmation dialog naming the workspace
//                 and warning that the action cannot be undone; on confirm
//                 the workspace's tabs (pins included) are CLOSED, not
//                 relocated - the manager owns that behaviour.
//                 Also adds a "Move to workspace" submenu to the tab
//                 context menu.
//                 The toolbar button is deliberately left without an icon;
//                 a stylesheet in css/baycat/ is expected to provide one.
//                 Strings live in the STRINGS object below, deliberately
//                 swappable for Fluent l10n later.
//                 Depends on BaycatWorkspaces (workspace-manager.js);
//                 exits quietly if it is absent.
// @author         Conor
// @license        MPL-2.0
// @include        main
// @version        0.1.4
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

  const STRINGS = {
    newWorkspace:       "New workspace…",
    renameCurrent:      "Rename current workspace…",
    deleteCurrent:      "Delete current workspace…",
    moveTo:             "Move to workspace",
    deleteConfirmTitle: "Delete workspace",
    deleteConfirmMsg:   name =>
      `Are you sure you want to delete “${name}”? This cannot be undone.`,
    defaultDeleteOk:    "Delete",
    defaultDeleteCancel:"Cancel",
    nameTakenTitle:     "Workspace already exists",
    nameTakenMsg:       name =>
      `A workspace named “${name}” already exists. Please choose another name.`,
    noOtherWorkspaces:  "(no other workspaces)",
  };

  // ---------------- helpers --------------------------------------------------

  const el = (name, attrs = {}, children = []) => {
    const node = document.createXULElement(name);
    for (const [k, v] of Object.entries(attrs)) {
      node.setAttribute(k, v);
    }
    for (const c of children) node.appendChild(c);
    return node;
  };

  const menuItem = (label, attrs = {}, command) => {
    const item = el("menuitem", { label, ...attrs });
    if (command) item.addEventListener("command", command);
    return item;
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
  const promptUniqueName = (title, { initial = "", exceptId = null } = {}) => {
    let name = promptText(title, title, initial);
    while (
      name !== null &&
      name !== "" &&
      BW.isNameTaken(name, exceptId)
    ) {
      alert(STRINGS.nameTakenTitle, STRINGS.nameTakenMsg(name));
      name = promptText(title, title, name);
    }
    // Empty or whitespace-only after a cancel-equivalent: treat as cancel.
    return name || null;
  };

  const newWorkspaceFlow = () => {
    const name = promptUniqueName(STRINGS.newWorkspace);
    if (!name) return;
    const id = BW.createWorkspace(name);
    BW.switchWorkspace(id);
  };

  const renameCurrentFlow = () => {
    const id = BW.currentWorkspace;
    const ws = BW.listWorkspaces().find(w => w.id === id);
    const name = promptUniqueName(STRINGS.renameCurrent, {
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
      STRINGS.deleteConfirmTitle,
      STRINGS.deleteConfirmMsg(ws?.name || id),
      Services.prompt.STD_YES_NO_BUTTONS,
      null, null, null, null, { value: false }
    );
    if (pressed === 0) BW.deleteWorkspace(id);
  };

  // ---------------- menu builders ----------------------------------------------

  // Radio-type menuitems in a named group: the native checkmark renders
  // on exactly one item (the checked one) and the group manages
  // exclusivity - never set `checked` without `type="radio"`, which
  // turns items into checkbox-style menuitems instead.
  const RADIO_GROUP = "baycat-workspaces";

  const buildWorkspaceItems = (build) => {
    const list = BW.listWorkspaces();
    for (const ws of list) {
      const isCurrent = ws.id === BW.currentWorkspace;
      const item = menuItem(
        ws.name,
        {
          type: "radio",
          name: RADIO_GROUP,
          ...(isCurrent ? { checked: "true" } : {}),
        },
        isCurrent ? null : () => BW.switchWorkspace(ws.id)
      );
      build(item);
    }
  };

  const appendManagementItems = (builder) => {
    builder(el("menuseparator"));
    builder(menuItem(STRINGS.newWorkspace, {}, newWorkspaceFlow));
    // Rename is available for ANY workspace, including Default (the
    // manager permits it; only deletion is default-restricted).
    builder(menuItem(STRINGS.renameCurrent, {}, renameCurrentFlow));
    if (BW.currentWorkspace !== BW.defaultWorkspace) {
      builder(menuItem(STRINGS.deleteCurrent, {}, deleteCurrentFlow));
    }
  };

  // 1. "List all tabs" panel view ------------------------------------------
  const ALLTABS_VIEW_ID = "allTabsMenu-allTabsView";

  const setupAllTabsSection = () => {
    const view = document.getElementById(ALLTABS_VIEW_ID);
    if (!view) {
      log(`#${ALLTABS_VIEW_ID} not found - all-tabs section not installed.`);
      return;
    }

    const rebuild = () => {
      // Remove any previously built section, then rebuild fresh so the
      // list always reflects the current registry.
      for (const node of view.querySelectorAll("[data-baycat-section]")) {
        node.remove();
      }
      const items = [];
      buildWorkspaceItems(item => items.push(item));
      appendManagementItems(item => items.push(item));
      for (const item of items) {
        item.setAttribute("data-baycat-section", "true");
        view.appendChild(item);
      }
    };

    view.addEventListener("ViewShowing", rebuild);
    // Some Firefox builds use popupshown for this panel view.
    view.addEventListener("popupshown", rebuild);
    rebuild();
  };

  // 2. Tabs-toolbar button with menupopup -------------------------------------
  const setupToolbarButton = () => {
    if (document.getElementById("baycat-workspaces-button")) return;

    const popup = el("menupopup", { id: "baycat-workspaces-popup" });
    popup.addEventListener("popupshowing", () => {
      while (popup.firstChild) popup.firstChild.remove();
      buildWorkspaceItems(item => popup.appendChild(item));
      appendManagementItems(item => popup.appendChild(item));
    });

    // No icon here by design: css/baycat/ provides one via stylesheet.
    const button = el("toolbarbutton", {
      id: "baycat-workspaces-button",
      class: "toolbarbutton-1 chromeclass-toolbar-additional",
      label: "Workspaces",
      tooltip: "dynamic-shortcut-tooltip",
    });
    button.appendChild(popup);
    button.addEventListener("command", e => {
      popup.openPopup(button, "after_start", 0, 0, true, null, e);
    });

    const tabs = document.getElementById("tabbrowser-tabs");
    if (tabs?.parentNode) {
      tabs.after(button);
      log("Toolbar button installed after #tabbrowser-tabs.");
    } else {
      log("#tabbrowser-tabs not found - toolbar button not installed.");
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
    const moveMenu = el("menu", { label: STRINGS.moveTo });
    moveMenu.appendChild(submenu);

    submenu.addEventListener("popupshowing", () => {
      while (submenu.firstChild) submenu.firstChild.remove();
      const contextTab = window.TabContextMenu?.contextTab;
      if (!contextTab) return;
      const tabWs =
        contextTab.getAttribute(BW.ATTR) || BW.defaultWorkspace;
      for (const ws of BW.listWorkspaces()) {
        if (ws.id === tabWs) continue;
        submenu.appendChild(menuItem(ws.name, {}, () => {
          BW.moveTabToWorkspace(contextTab, ws.id);
        }));
      }
      if (!submenu.firstChild) {
        submenu.appendChild(menuItem(STRINGS.noOtherWorkspaces, { disabled: "true" }));
      }
    });

    ctx.appendChild(el("menuseparator", { "data-baycat-section": "true" }));
    moveMenu.setAttribute("data-baycat-section", "true");
    ctx.appendChild(moveMenu);
  };

  // ---------------- boot -------------------------------------------------------

  setupAllTabsSection();
  setupToolbarButton();
  setupTabContextMenu();
  log("UI ready.");
})();
