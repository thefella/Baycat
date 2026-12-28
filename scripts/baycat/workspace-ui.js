// ==UserScript==
// @name           Baycat Workspace UI
// @description    Native-controls UI over the BaycatWorkspaces API:
//                 a workspace section in the "List all tabs" panelview,
//                 a CustomizableUI-registered Workspaces toolbar button,
//                 and a "Move to workspace" tab-context submenu. Strings
//                 via BaycatI18n. Skips install entirely when workspaces
//                 are disabled (baycat.workspaces.enabled); tears down
//                 and rebuilds on the live flip via the manager's
//                 boot/dispose hooks. See CHANGELOG.md for history and
//                 the widget-lifecycle lessons.
// @author         Conor
// @license        MPL-2.0
// @include        main
// @version        0.4.4
// ==/UserScript==

(() => {
    "use strict";
    if (window.__baycatUI) return;

    const BW = window.BaycatWorkspaces;
    if (!BW) {
        // Loaded before the manager (or the manager failed to load).
        // Do not half-initialise; the loader logs the dependency error already.
        if (window.BaycatDebug?.()) console.log("[Baycat][UI]", "BaycatWorkspaces not found - UI not started.");
        return;
    }
    window.__baycatUI = true;

    const ENABLED_PREF = "baycat.workspaces.enabled";
    const BUTTON_PLACEMENT_PREF = "baycat.workspaces.buttonPlacement";
    const UI_BOOT_HOOK = "__baycatWsUIBoot";
    const UI_DISPOSE_HOOK = "__baycatWsUIDispose";

    const wsEnabled = () => Services.prefs.getBoolPref(ENABLED_PREF, true);

    const TAG = "[Baycat][UI]";
    const log = (...a) => { if (window.BaycatDebug?.()) console.log(TAG, ...a); };

    const I18N = window.BaycatI18n;

    // All user-visible text resolves through i18n; see scripts/baycat/i18n/en.json.
    const msg = (key, vars) => I18N ? I18N.format(key, vars) : key;

    const WIDGET_ID = "baycat-workspaces-button";
    const ALLTABS_BUTTON_ID = "alltabs-button"; // native View All Tabs button
    const TAB_CONTEXT_MENU_ID = "tabContextMenu";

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
        // v0.3.7: refuse at the button, before asking for a name.
        // The v0.3.6 tail guard survives for cross-window races.
        if (BW.listWorkspaces().length >= BW.maxWorkspaces) {
            alert(msg("newWorkspace"),
                msg("workspaceLimitReached", { limit: BW.maxWorkspaces }));
            return;
        }

        const name = promptUniqueName("newWorkspace");
        if (!name) return;
        // v0.3.6: creation cap - createWorkspace returns null on refusal;
        // normally unreachable after the pre-check above.
        const id = BW.createWorkspace(name);
        if (id) BW.switchWorkspace(id);
        else alert(msg("newWorkspace"),
            msg("workspaceLimitReached", { limit: BW.maxWorkspaces }));
    };

    const newWorkspaceFromTabFlow = contextTab => {
        if (BW.listWorkspaces().length >= BW.maxWorkspaces) {
            alert(msg("newWorkspace"),
                msg("workspaceLimitReached", { limit: BW.maxWorkspaces }));
            return;
        }
        const name = promptUniqueName("newWorkspace");
        if (!name) return;
        const id = BW.createWorkspace(name);
        if (!id) {
            alert(msg("newWorkspace"),
                msg("workspaceLimitReached", { limit: BW.maxWorkspaces }));
            return;
        }
        BW.moveTabToWorkspace(contextTab, id);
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
            kind === "panel" ?
            el("toolbarbutton", { class: "subviewbutton", label }) :
            el("menuitem", { label });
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

    // The rebuild handler currently bound to the persistent native
    // all-tabs view; kept so teardown can remove it (each setup binds a
    // fresh closure, and unremoved pairs would accumulate per flip).
    let allTabsRebuild = null;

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

        // Tracked at module scope so teardown can remove them: the view
        // element is persistent native markup, and unremoved listeners
        // would accumulate one pair per enable/disable flip (each flip's
        // rebuild closure differing, so removal needs the stored ref).
        allTabsRebuild = rebuild;
        view.addEventListener("ViewShowing", rebuild);
        // Some Firefox builds use popupshown for this panel view.
        view.addEventListener("popupshown", rebuild);
        rebuild();
        log("All-tabs section installed.");
    };

    // 2. Tabs-toolbar Workspaces button ------------------------------------------
    // Registered with CustomizableUI as a REAL toolbar widget: draggable in
    // Customize mode, placement persisted by Firefox. Icon-only (glyph from
    // css/baycat/), so the tooltiptext carries the visible name. Use
    // tooltiptext, never tooltip="dynamic-shortcut-tooltip" - see CHANGELOG.
    const buildToolbarButton = () => {
        const popup = el("menupopup", { id: "baycat-workspaces-popup" });
        popup.addEventListener("popupshowing", () => {
            while (popup.firstChild) popup.firstChild.remove();
            buildSection(popup, "menu");
        });

        const button = el("toolbarbutton", {
            id: WIDGET_ID,
            class: "toolbarbutton-1 chromeclass-toolbar-additional",
            label: msg("toolbarButtonLabel"),
            tooltiptext: msg("toolbarButtonLabel"),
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

        // getWidget ALWAYS returns a wrapper (XUL-provider fallback for
        // unknown ids) and no wrapper exposes onBuild on current builds -
        // so the old onBuild guard re-called createWidget for an
        // already-registered widget, and CUI crashed wrapping the
        // undefined normalizeWidget returns for a duplicate id.
        // Registration is detected by provider: API means we created it.
        const registered = CUI.getWidget(WIDGET_ID);
        if (registered?.provider !== CUI.PROVIDER_API) {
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
                log(allTabsIdx >= 0 ?
                    `Widget placed left of ${ALLTABS_BUTTON_ID} (position ${allTabsIdx}).` :
                    `${ALLTABS_BUTTON_ID} not found - widget appended to tabstrip.`);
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

    // ---------------- teardown + widget placement (v0.4.0) ----------------------
    // Live flip support. Every install path in this file is append-only, so
    // boot() pre-cleans with these teardowns before rebuilding.

    const teardownAllTabsSection = () => {
        const view = document.getElementById(ALLTABS_VIEW_ID);
        if (view) {
            const host = view.querySelector(":scope > .panel-subview-body") || view;
            for (const node of host.querySelectorAll("[data-baycat-item]")) {
                node.remove();
            }
        }
        if (allTabsRebuild) {
            const view = document.getElementById(ALLTABS_VIEW_ID);
            if (view) {
                view.removeEventListener("ViewShowing", allTabsRebuild);
                view.removeEventListener("popupshown", allTabsRebuild);
            }
            allTabsRebuild = null;
        }
    };

    const teardownTabContextMenu = () => {
        const ctx = document.getElementById(TAB_CONTEXT_MENU_ID);
        if (!ctx) return;
        for (const node of [...ctx.querySelectorAll("[data-baycat-section]")]) {
            node.remove();
        }
    };

    const removeToolbarWidget = () => {
        const CUI = window.CustomizableUI;
        if (typeof CUI?.destroyWidget !== "function") {
            // Fallback without CUI: direct-DOM button, remove by id.
            document.getElementById(WIDGET_ID)?.remove();
            return;
        }
        // Capture the saved placement BEFORE destroy: destroyWidget drops the
        // placement record entirely (owner-run live probe - node removed
        // cleanly, getPlacementOfWidget NONE afterwards). Area is stored
        // generically: the user may have dragged the button to any area.
        const placement = CUI.getPlacementOfWidget(WIDGET_ID);
        if (placement) {
            try {
                Services.prefs.setStringPref(BUTTON_PLACEMENT_PREF,
                    JSON.stringify({
                        area: placement.area,
                        position: placement.position,
                    }));
            } catch (e) { log("placement capture failed:", e); }
        }
        try { CUI.destroyWidget(WIDGET_ID); } catch (e) {
            log("destroyWidget failed:", e);
        }
    };

    const applySavedPlacement = () => {
        const CUI = window.CustomizableUI;
        if (typeof CUI?.addWidgetToArea !== "function") return;
        let saved = null;
        try {
            saved = JSON.parse(
                Services.prefs.getStringPref(BUTTON_PLACEMENT_PREF, ""));
        } catch (e) {}
        if (!saved?.area) return;
        try {
            CUI.addWidgetToArea(WIDGET_ID, saved.area, saved.position);
            CUI.ensureWidgetPlacedInWindow(WIDGET_ID, window);
            log("Toolbar widget restored to saved placement:", saved);
        } catch (e) {
            log("Saved placement restore failed:", e);
        }
    };

    // 3. Tab context menu: Move to workspace ------------------------------------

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

        const newFromTab = el("menuitem", { label: msg("newWorkspaceFromTab") });
        newFromTab.setAttribute("data-baycat-section", "true");
        newFromTab.addEventListener("command", () => {
            const contextTab = window.TabContextMenu?.contextTab;
            if (contextTab) newWorkspaceFromTabFlow(contextTab);
        });

        ctx.appendChild(el("menuseparator", { "data-baycat-section": "true" }));
        moveMenu.setAttribute("data-baycat-section", "true");
        ctx.appendChild(moveMenu);
        ctx.appendChild(newFromTab);
    };

    // ---------------- boot -------------------------------------------------------

    // I18n loads asynchronously (fetch of JSON packs); wait for it before
    // constructing any UI so menus never render with raw keys. The toolbar
    // button and tab menu install immediately after i18n resolves; the
    // all-tabs section stamps its template and attaches in the same pass.
    // Both the manager's hook and the i18n promise can reach boot(); the
    // latch makes the second caller a no-op until dispose() clears it.
    let uiBooted = false;

    const boot = () => {
        if (uiBooted || !wsEnabled()) return;
        uiBooted = true;
        teardownAllTabsSection();
        teardownTabContextMenu();
        setupToolbarWidget();
        applySavedPlacement();
        setupTabContextMenu();
        setupAllTabsSection();
        log("UI ready.");
    };

    // Hooks for the manager-owned flip (workspace-manager.js)
    const dispose = () => {
        uiBooted = false;
        teardownAllTabsSection();
        teardownTabContextMenu();
        removeToolbarWidget();
        log("UI torn down for disabled workspaces.");
    };

    window[UI_BOOT_HOOK] = boot;
    window[UI_DISPOSE_HOOK] = dispose;

    if (I18N?.ready && typeof I18N.ready.then === "function") {
        I18N.ready.then(boot, boot); // boot either way; msg() falls back to keys
    } else {
        boot();
    }
})();
