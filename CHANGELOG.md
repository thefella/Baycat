# Baycat — Changelog

Newest first per script. Version headers in each file are the source of
truth for current state; this file holds the history, rationale, and
hard-won lessons. Dates: git log is the authority; entries are ordered
by version.

## workspace-manager.js (Baycat Workspaces)

### v0.1.7 — Header slimmed; history relocated here
- @description reduced to a functional summary; version-notes-style
  v0.1.2/v0.1.3/v0.1.4 entries moved here verbatim (below).

### Version history (from the former header)
- v0.1.2: deleteWorkspace DELETES the workspace's tabs (removeTabs,
  pins included) rather than relocating them. Deleting the workspace
  owning every tab first opens a fallback tab in the default
  workspace; the close keep-alive is disarmed for the bulk removal.
- v0.1.3: isNameTaken(name, exceptId) — case-insensitive uniqueness
  check shared by all callers; the API itself does not reject
  duplicates, callers enforce (UI re-prompts).
- v0.1.4: setWorkspaceIcon(id, iconId) stores an optional per-
  workspace icon (BaycatIconPack id; null resets). Validated against
  the pack when loaded, stored as-is otherwise — no hard dependency.

### Rationale (carried from the former header, still load-bearing)
- Attribution via SessionStore custom tab values
  (setCustomTabValue -> extData); store/active in prefs.
- Pinned tabs are never pinned/unpinned or hidden natively: foreign
  pins get the baycat-workspace-hidden attribute and are hidden by
  CSS (workspaces.css). If this ever changes, sync workspaces.css.
- Sequencing rules from Nova's strip machinery — both guards fail
  SILENTLY, so ordering is load-bearing:
    - hideTab refuses to hide the window's only visible tab ->
      updateVisibility SHOWS first, then HIDES.
    - hideTab refuses to hide the currently SELECTED tab ->
      switchWorkspace (and moveTabToWorkspace) fix selection BEFORE
      the visibility pass.
- Persistence: SS_KEY "baycatWorkspace"; prefs baycat.workspaces.store
  (registry JSON) and baycat.workspaces.active.

## settings.js (Baycat Settings Pane)

### v0.2.7 — Header/comments slimmed; history relocated here
- @description reduced to a functional summary; narrative comments
  (HEADING/ICON/MODULE/IDEMPOTENCY rules) compressed to terse
  preventive comments in code, rationale moved to this file.

### v0.2.6 — Fluent removed entirely
- Deleted `scripts/baycat/i18n/baycat.ftl`, the FTL_ID constant,
  ensureFluent(), and the l10nId in registerPane.
- Verified against setting-pane.mjs: l10nId is an optional config
  property; the template stamps data-l10n-id unconditionally so a
  missing one just renders no attribute. The breadcrumb template that
  genuinely translates l10nId runs for sub-panes only; ours is
  top-level. The imperative heading (v0.2.4) made the Fluent path
  redundant — it never resolved on this build anyway.

### v0.2.5 — Native themed wrench + rail placement
- ICON is Mozilla's control-center wrench
  (browser/themes/shared/controlcenter/wrench.svg) embedded verbatim
  as a data URI, its sole styling attribute fill="context-fill".
  -moz-context-properties substitution (grants: fill on nav button,
  fill+stroke on page header) paints it with the surface's
  currentColor, so it follows hover/selected/light-dark like stock
  icons. LESSONS: never set literal fill/stroke inside an SVG bound
  for context-properties (pins it black, opts out of theming — the
  v0.2.4 bug); prefer filled silhouettes over stroked outlines (the
  nav button grants fill only); verbatim native geometry or nothing
  (two hand-rolled attempts produced "the cigar").
  - The chrome:// URL for the same file failed to resolve in the
    prefs document despite being listed in jar.inc.mn — cause
    unverified; data-URI embedding sidesteps it and is proven.
- Nav button moved to immediately before MozPageNav's <hr>, i.e.
  after the last primary pane button, ahead of the secondary links.
  Anchoring on the <hr> (not a sibling button) survives upstream
  pane reorderings. Fallback: after the last pane button.

### v0.2.4 — Imperative heading
- The pane showed icon but no heading: the L10nRegistry FileSource
  path never resolved the message on this build. moz-page-header's
  heading is a fluent-decorated Lit property; we now set
  pane.pageHeaderEl.heading from BaycatI18n after first render and
  await the header's updateComplete. This superseded the Fluent
  machinery (removed in v0.2.6).

### v0.2.3 — Managers from the prefs window's own globals
- THE central lesson of this pane: take SettingPaneManager /
  SettingGroupManager from win.SettingPaneManager /
  win.SettingGroupManager — the instances the prefs page created by
  importing its config into its own global, with bare document/window
  references correctly bound. Registering from any other instance
  appends to the wrong document and dies before register_module,
  leaving a nav button wired to an unknown category ("Unknown
  in-content prefs category" in gotoPref).
- v0.2.1's ChromeUtils.importESModule(..., { global: win }) was
  invalid — the option is an enum ("current"/"shared"), not a window.
  v0.2.1/0.2.2's plain import bound the module to the BROWSER window:
  a second, separate instance whose registerPane hit a null
  mainPrefPane. The error vanished silently because v0.2.0 had
  try/finally with no catch; catches were added and remain.

### v0.2.2 — Idempotency rule
- The "already injected" early-return guard must test COMPLETION
  (nav button present), never an intermediate artifact. v0.2.1
  created the setting-pane element mid-injection, so guarding on it
  made every retry short-circuit before the button installed — the
  rail entry never appeared. Each step now carries its own guard
  (registration: _data.has; population: data-baycat-populated
  attribute; button: NAV_ID) so retries are safe.

### v0.2.1 — Ordering + error visibility
- Registration must precede nav-button installation: a visible
  button routed to an unregistered category throws in gotoPref
  (init_all → gotoPref → "Unknown in-content prefs category" — the
  same signature the binding bug produced later).
- inject() gained a real catch; no silent unhandled rejections.

### v0.2.0 — Architecture pivot to declarative registration
- The Floorp-era recipe (build children inside a setting-pane) is
  obsolete in this tree: setting-pane is a Lit-owned element
  (createRenderRoot returns the element itself) whose render()
  template REPLACES any imperative children. Our cards were wiped on
  first render; fluent-dom errors followed from the header's
  unsatisfied l10n demands.
- New pattern per native config/firefoxLabs.mjs (the in-tree
  imperative escape hatch): register a minimal hidden group +
  SettingPaneManager.registerPane (which creates the pane element,
  appends to #mainPrefPane, and calls register_module with BOTH
  category registries), then await pane.updateComplete and populate
  the pane's section with moz-card/moz-fieldset/moz-checkbox rows.
- Earlier: v0.1.x reached for gCategoryInits/gCategoryModules by
  hand; this tree's gotoPref dereferences gCategoryModules.get(...)
  unguarded, so half-registered categories crash the router. Hand
  registration is fully superseded by the labs pattern.

## tab-resources.js (Baycat Tab Resources)

### v0.1.2 — Corrected CPU units
- ChromeUtils.requestProcInfo()'s child.cpuTime behaves as
  NANOSECONDS on this build, despite docs claiming microseconds.
  Verified empirically (two console reads ~3s apart on an idle tab)
  and corroborated by aboutProcesses.js normalising deltaT with
  NS_PER_MS. Divisor is 1_000_000 to ms. The µs assumption (v0.1.1)
  produced ~930%, clamped to a universal "100%".
- v0.1.0's original ms/ms division inflated figures ×1000 (tens of
  thousands).

## history-expiry.js (Baycat History Expiry)

### v0.1.1 — Fixed NS_ERROR_ILLEGAL_VALUE on addObserver
- start() registered a null `observer` variable instead of the real
  onPrefChange handler.

### Carried semantics (port from Floorp Tweaks v1.0.1)
- PlacesUtils.history.removeVisitsByFilter() requires
  { beginDate, endDate } with DATE objects; beginTime/endTime are
  silently rejected as an empty filter (verified in History.sys.mjs
  validation branch, line ~475).
- Inherited Floorp quirk, deliberate: ANY pref write re-anchors the
  session-only cutoff to now. UI writers must change-guard
  (the pane's history select does).

## baycat-loader.uc.js

### v0.2.4 — Header/notes slimmed; history relocated here
- @description reduced to a functional summary; the NOTES block
  trimmed to operating essentials (LOAD_ORDER contract, subfolder
  path, failure semantics).

### Design rationale (carried from the original NOTES block)
- Explicit list over directory enumeration: "is it loaded?" is a
  matter of reading one list and one log line, never an accident of
  filename sorting. Deliberate; do not add auto-discovery.
- Dependents skip when the workspace manager fails because running
  consumers into a broken environment produces worse failures than
  a visibly down suite; per-file isolation covers everything else.
- The installer refreshes the subfolder wholesale, so stale copies
  cannot resurrect themselves — reinforcing that unlisted files
  staying inert is load-bearing behaviour, not a nicety.
- fx-autoconfig only auto-loads top-level chrome/JS/ files; the
  subfolder is reached via its chrome registry and loadSubScript,
  preserving classic-script semantics (window/gBrowser/document/
  Services resolve as usual).
- Operating essentials formerly in the NOTES block: LOAD_ORDER is the
  contract (strict top-to-bottom order; adding a script is a one-line
  edit; unlisted files are inert); subfolder is chrome/JS/baycat/ under
  the profile root, served via chrome://userscripts/content/baycat/;
  manager failure skips its dependents with a logged reason, any other
  failure is logged and the remaining scripts still load.

### v0.2.3 — Slot 10: settings.js
### v0.2.2 — Slot 9: history-expiry.js
### v0.2.1 — Slot 8: tab-resources.js