// ==UserScript==
// @name           Baycat Settings Pane
// @description    "Baycat" pane in about:preferences, following the
//                 ARCHITECTURE OF THIS TREE (setting-pane is a Lit-owned
//                 element that renders its own template and REPLACES any
//                 imperative children - verified in setting-pane.mjs; the
//                 Floorp-era build-children-inside-a-setting-pane recipe
//                 is obsolete here).
//                 Pattern (per native config/firefoxLabs.mjs, the
//                 in-tree imperative escape hatch):
//                   1. SettingGroupManager.registerGroup(minimal,
//                      hidden) so the group renders nothing natively.
//                   2. SettingPaneManager.registerPane(paneBaycat,
//                      {groupIds, iconSrc}) - creates the setting-pane
//                      element, appends it to #mainPrefPane, and calls
//                      register_module with BOTH category registries,
//                      so gotoPref routes natively. No l10nId: verified
//                 optional in setting-pane.mjs (the template stamps
//                 data-l10n-id unconditionally, so a missing one just
//                 renders no attribute), and the heading is set
//                 imperatively - no Fluent is used anywhere (v0.2.6).
//                   3. Await pane.updateComplete (first Lit render), set
//                      the page heading through moz-page-header's own
//                      public property, then populate the pane's
//                      section with moz-card / moz-fieldset /
//                      moz-checkbox / select rows.
//                   4. Nav button: clone a stock moz-page-nav-button,
//                      inserted before the <hr> (i.e. after the last
//                      primary pane button, ahead of the secondary
//                      group). Installed LAST, after registration.
//                 HEADING RULE (v0.2.4): moz-page-header.heading is set
//                 imperatively from BaycatI18n after first render. If
//                 i18n ever fails, msg() degrades to raw keys - a blank
//                 or "settingsPaneName" heading is a diagnostic, not a
//                 bug.
//                 ICON RULE (v0.2.5): the wrench is Mozilla's own
//                 control-center wrench, embedded VERBATIM as a data
//                 URI with its single styling attribute
//                 fill="context-fill" - the native context-properties
//                 idiom, so the icon inherits hover/selected/light-dark
//                 states like stock icons. Never set literal colours
//                 inside an SVG destined for -moz-context-properties.
//                 MODULE INSTANCE RULE (v0.2.3): the managers are taken
//                 from the prefs window's own globals
//                 (win.SettingPaneManager / win.SettingGroupManager).
//                 IDEMPOTENCY RULE (v0.2.2): the "already injected"
//                 early-return guard tests COMPLETION (nav button
//                 present), never an intermediate artifact; each step
//                 carries its own guard so retries are safe.
//                 Row labels/descriptions come from BaycatI18n subloaded
//                 into the prefs window. The History select
//                 change-guards its write because history-expiry.js
//                 re-anchors the session-only cutoff on ANY pref write.
//                 Built-in panel checkboxes write the CSV as a full
//                 ordered list; the default set clears the pref. No
//                 inline styles: one injected document stylesheet
//                 (userChrome.css does not reach about:preferences).
// @author         Conor
// @license        MPL-2.0
// @include        main
// @version        0.2.6
// ==/UserScript==

(() => {
  "use strict";
  if (window.__baycatSettings) return;
  window.__baycatSettings = true;

  const TAG = "[Baycat][Settings]";
  const log = (...a) => console.log(TAG, ...a);

  const PANE_ID    = "paneBaycat";     // SettingPaneManager id
  const GROUP_ID   = "baycatContent";  // minimal hidden group
  const CATEGORY   = "paneBaycat";     // internal name (register_module key)
  const NAV_ID     = "category-baycat";
  const STYLE_ID   = "baycat-prefs-style";
  const BASE_URL   = "chrome://userscripts/content/baycat/";
  const HTML_NS    = "http://www.w3.org/1999/xhtml";

  const WAIT_MS  = 250;
  const WAIT_MAX = 20;
  const DL_DELAY = 400;

  const STOCK_PREF   = "baycat.sidePanel.stockPanels";
  const TABRES_PREF  = "baycat.tabResources.enabled";
  const HISTORY_PREF = "baycat.history.retention";

  const STOCK_IDS = [
    { id: "bookmarks",  labelKey: "stockPanelBookmarks" },
    { id: "history",    labelKey: "stockPanelHistory" },
    { id: "downloads",  labelKey: "stockPanelDownloads" },
    { id: "syncedtabs", labelKey: "stockPanelSyncedTabs" },
    { id: "opentabs",   labelKey: "stockPanelOpenTabs" },
  ];
  const STOCK_DEFAULTS = ["bookmarks", "history", "downloads"];

  const SECTIONS = [
    { id: "sidePanel", labelKey: "settingsSectionSidePanel" },
    { id: "tabs",      labelKey: "settingsSectionTabs" },
    { id: "history",   labelKey: "settingsSectionHistory" },
  ];

  const PREFS = [
    { section: "sidePanel", kind: "bool",
      pref: "baycat.sidePanel.enabled", def: true,
      labelKey: "sidePanelEnabledLabel", descKey: "sidePanelEnabledDesc" },
    { section: "sidePanel", kind: "select-string",
      pref: "baycat.sidePanel.side", def: "end",
      labelKey: "sidePanelSideLabel",
      options: [
        { value: "start", labelKey: "sidePanelSideStart" },
        { value: "end",   labelKey: "sidePanelSideEnd" },
      ] },
    { section: "sidePanel", kind: "bool",
      pref: "baycat.sidePanel.float", def: false,
      labelKey: "sidePanelFloatOverPage" },
    { section: "tabs", kind: "bool",
      pref: TABRES_PREF, def: false,
      labelKey: "tabResourcesLabel", descKey: "tabResourcesDesc" },
    { section: "history", kind: "int",
      pref: HISTORY_PREF, def: -1,
      labelKey: "historyRetentionLabel", descKey: "historyRetentionDesc",
      options: [
        { value: 0,   labelKey: "historyOptionSessionOnly" },
        { value: 1,   labelKey: "historyOptionOneDay" },
        { value: 7,   labelKey: "historyOptionOneWeek" },
        { value: 30,  labelKey: "historyOptionOneMonth" },
        { value: 91,  labelKey: "historyOptionThreeMonths" },
        { value: 183, labelKey: "historyOptionSixMonths" },
        { value: 365, labelKey: "historyOptionOneYear" },
        { value: -1,  labelKey: "historyOptionForever" },
      ] },
  ];

  // Native wrench, embedded VERBATIM from
  // browser/themes/shared/controlcenter/wrench.svg (Mozilla-authored
  // path, fill="context-fill"). The context-fill paint keyword is the
  // native idiom: the consuming surface's -moz-context-properties grant
  // (nav button: fill; page header: fill+stroke - both currentColor)
  // substitutes the fill, so the icon inherits hover/selected/light-dark
  // states exactly like stock icons. Data-URI rather than the chrome://
  // URL because the URL failed to resolve in prefs (cause unverified -
  // jar.inc.mn lists it, so theme aliasing/skin-package access from the
  // prefs document is suspected), while data-URI rendering is proven in
  // both consumers. Never set literal fill/stroke inside the SVG - that
  // pins it to <img>-default black and opts it out of theming (the
  // v0.2.4 bug).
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

  // ---------------- i18n ----------------

  // Row strings come from BaycatI18n subloaded into the prefs window.
  // If i18n fails to load, msg() returns raw keys - visible, not silent.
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

  const getVal = (name, def, kind) => {
    const b = Services.prefs;
    if (!b.prefHasUserValue(name)) return def;
    if (kind === "int")           return b.getIntPref(name);
    if (kind === "select-string") return b.getStringPref(name);
    return b.getBoolPref(name);
  };

  const setVal = (name, val, kind) => {
    if (kind === "int") Services.prefs.setIntPref(name, val);
    else if (kind === "select-string")
                        Services.prefs.setStringPref(name, val);
    else                Services.prefs.setBoolPref(name, val);
  };

  // ---------------- stock panel CSV ----------------

  const stockList = () => {
    let raw = [];
    try {
      raw = Services.prefs.getStringPref(STOCK_PREF, "")
        .split(",").map(s => s.trim()).filter(Boolean);
    } catch (e) {}
    return raw.length ? raw : [...STOCK_DEFAULTS];
  };

  const writeStockList = ids => {
    const next = STOCK_IDS.map(s => s.id).filter(id => ids.includes(id));
    const defaults = STOCK_IDS.map(s => s.id)
      .filter(id => STOCK_DEFAULTS.includes(id));
    Services.prefs.setStringPref(
      STOCK_PREF,
      JSON.stringify(next) === JSON.stringify(defaults) ? "" : next.join(",")
    );
    log(STOCK_PREF, "->", next.join(",") || "(defaults)");
  };

  // ---------------- stylesheet (document-level, not inline) ----------------

  const PANE_CSS = `
.baycat-pref-blurb {
  color: var(--in-content-deemphasized-text, graytext);
}
.baycat-select-row {
  display: flex;
  align-items: center;
  gap: 16px;
  width: 100%;
}
.baycat-select-text {
  flex: 1;
}
.baycat-select-label {
  font-weight: 500;
}
.baycat-select-desc {
  color: var(--in-content-deemphasized-text, graytext);
  font-size: 0.9em;
  margin-top: 0.4em;
}
`;

  const ensureStylesheet = doc => {
    if (doc.getElementById(STYLE_ID)) return;
    const style = doc.createElementNS(HTML_NS, "style");
    style.id = STYLE_ID;
    style.textContent = PANE_CSS;
    (doc.head || doc.documentElement).appendChild(style);
  };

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
      d.className = "baycat-pref-blurb";
      d.textContent = msg(item.descKey);
      cb.appendChild(d);
    }

    // moz-controls may deliver both change and command; writing the same
    // value twice is harmless.
    const onToggle = () => setVal(item.pref, cb.checked, item.kind);
    cb.addEventListener("change", onToggle);
    cb.addEventListener("command", onToggle);

    sc.appendChild(cb);
    return sc;
  };

  const buildSelectRow = (doc, item, msg) => {
    const sc = doc.createElementNS(HTML_NS, "setting-control");

    const wrap = doc.createElementNS(HTML_NS, "div");
    wrap.className = "baycat-select-row";

    const text = doc.createElementNS(HTML_NS, "div");
    text.className = "baycat-select-text";

    const label = doc.createElementNS(HTML_NS, "div");
    label.className = "baycat-select-label";
    label.textContent = msg(item.labelKey);
    text.appendChild(label);

    if (item.descKey) {
      const d = doc.createElementNS(HTML_NS, "div");
      d.className = "baycat-select-desc";
      d.textContent = msg(item.descKey);
      text.appendChild(d);
    }

    const sel = doc.createElementNS(HTML_NS, "select");
    sel.setAttribute("data-baycat-pref", item.pref);
    for (const opt of item.options || []) {
      const o = doc.createElementNS(HTML_NS, "option");
      o.setAttribute("value", String(opt.value));
      o.textContent = msg(opt.labelKey);
      sel.appendChild(o);
    }
    sel.value = String(getVal(item.pref, item.def, item.kind));

    sel.addEventListener("change", () => {
      const current = String(getVal(item.pref, item.def, item.kind));
      if (sel.value === current) return; // no-op write guard

      if (item.kind === "int") {
        const num = parseInt(sel.value, 10);
        if (Number.isNaN(num)) return;
        // History re-anchors its session cutoff on ANY write; only
        // genuine value changes may reach the pref (v0.1.1 notes).
        setVal(item.pref, num, item.kind);
      } else {
        setVal(item.pref, sel.value, item.kind);
      }
      log(item.pref, "->", sel.value);
    });

    wrap.appendChild(text);
    wrap.appendChild(sel);
    sc.appendChild(wrap);
    return sc;
  };

  const buildRow = (doc, item, msg) =>
    (item.kind === "int" || item.kind === "select-string")
      ? buildSelectRow(doc, item, msg)
      : buildCheckboxRow(doc, item, msg);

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
        const has = ids.includes(entry.id);
        if (cb.checked && !has) ids.push(entry.id);
        if (!cb.checked && has) writeStockList(ids.filter(x => x !== entry.id));
        else if (cb.checked) writeStockList(ids);
      });

      sc.appendChild(cb);
      frag.appendChild(sc);
    }
    return frag;
  };

  // ---------------- pane population ----------------

  // CALLED ONLY AFTER the pane's first Lit render (updateComplete) -
  // appending before that would be wiped by the template. Guarded by a
  // marker so a retry cannot duplicate cards.
  const populatePane = (pane, doc, msg) => {
    if (pane.hasAttribute("data-baycat-populated")) return;
    const section = pane.querySelector(":scope > section") || pane;

    for (const group of SECTIONS) {
      try {
        const items = PREFS.filter(p => p.section === group.id);
        if (!items.length) continue;

        const card = doc.createElementNS(HTML_NS, "moz-card");
        const fieldset = doc.createElementNS(HTML_NS, "moz-fieldset");
        fieldset.setAttribute("label", msg(group.labelKey));
        fieldset.setAttribute("headinglevel", "3");
        fieldset.setAttribute("hasheading", "");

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

    pane.setAttribute("data-baycat-populated", "true");
  };

  const refreshStamped = (doc, msg) => {
    for (const el of doc.querySelectorAll("[data-baycat-pref]")) {
      const item =
        PREFS.find(p => p.pref === el.getAttribute("data-baycat-pref"));
      if (!item) continue;
      if (item.kind === "bool") {
        el.checked = getVal(item.pref, item.def, item.kind);
      } else {
        el.value = String(getVal(item.pref, item.def, item.kind));
      }
    }
    const current = stockList();
    for (const el of doc.querySelectorAll("[data-baycat-stock]")) {
      el.checked = current.includes(el.getAttribute("data-baycat-stock"));
    }
  };

  // ---------------- nav button ----------------

  // Installed LAST (after registration): a visible button wired to an
  // unregistered category makes the native router throw on click.
  // Placement: immediately before the <hr> that MozPageNav renders
  // between the primary nav group and the secondary nav group - i.e.
  // after the last primary pane button, ahead of the support links.
  // Anchoring on the <hr> rather than a sibling button keeps the
  // position stable across upstream pane additions/reorderings.
  // Fallback if no <hr> is present: append after the last pane button.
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

    // COMPLETION guard: the nav button is the final artifact. Testing
    // anything created mid-injection (e.g. the setting-pane element)
    // would short-circuit retries before the button ever lands.
    if (doc.getElementById(NAV_ID)) {
      log("Settings pane already present.");
      return;
    }
    if (win.__baycatPaneBusy) return;
    win.__baycatPaneBusy = true;

    try {
      // MODULE INSTANCE RULE: take the managers from the prefs window's
      // own globals - the page's own module instances, with their bare
      // document/window references already bound to the prefs document.
      const managers = win.SettingPaneManager;
      const groups   = win.SettingGroupManager;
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

      ensureStylesheet(doc);
      const msg = await ensureI18n(win);

      // ---- declarative registration FIRST ----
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
          // A failed registration must NOT leave a nav button behind.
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

      // First render happens on init(); wait for Lit to finish, THEN
      // populate - content added earlier is replaced by the template.
      try { pane.init(); } catch (e) { log("pane.init threw:", e); }
      await pane.updateComplete;

      // HEADING RULE: set the heading through the component's own
      // public Lit property, sourced from BaycatI18n. This is the only
      // source of the pane title (no Fluent, v0.2.6).
      try {
        const header = pane.pageHeaderEl;
        if (header && !header.heading) {
          header.heading = msg("settingsPaneName");
          await header.updateComplete;
        }
      } catch (e) {
        log("Heading set failed (continuing):", e);
      }

      populatePane(pane, doc, msg);

      // ---- nav button LAST ----
      if (!installNavButton(doc)) {
        if (attempt < WAIT_MAX) {
          win.setTimeout(() => inject(win, attempt + 1), WAIT_MS);
          return;
        }
        log("No visible nav buttons - aborting.");
        return;
      }

      // Deep link: delegate to the native router.
      win.addEventListener("hashchange", () => {
        if (win.closed) return;
        if (win.location.hash === "#baycat") {
          try { win.gotoPref(CATEGORY); }
          catch (e) { log("gotoPref(hash) failed:", e); }
        }
      });
      if (win.location.hash === "#baycat") {
        win.setTimeout(() => {
          if (win.closed) return;
          if (win.location.hash !== "#baycat") return;
          try {
            win.gotoPref(CATEGORY);
            log("Deep-link routed.");
          } catch (e) { log("Deep-link gotoPref failed:", e); }
        }, DL_DELAY);
      }

      // Live mirror of all watched prefs; removed on prefs-window close.
      const watch = [...PREFS.map(p => p.pref), STOCK_PREF];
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

      log("Settings pane injected OK (declarative registration, labs pattern).");
    } catch (e) {
      // No silent failures: every injection error is visible in the
      // Browser Console, and no nav button was installed before this
      // point that could route to an unregistered category.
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
