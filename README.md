# Baycat 🐈‍⬛

**Customisation suite for [Mozilla Firefox](https://www.mozilla.org/firefox/)**.

<div align="center">

![Angular SVG image of a feline head looking directly at you, with a circle going around its head.](/img/baycat.svg)

</div>

> [!TIP]
> **TL;DR** — Workspaces, side panels and container presets for Firefox, plus hardened privacy defaults — one script to install (and a `[Y/n]` choice).
>
> ```bash
> curl -fsSL https://raw.githubusercontent.com/thefella/Baycat/main/install-baycat.sh -o install-baycat.sh
> chmod +x install-baycat.sh
> ./install-baycat.sh
> ```

Baycat adds native-feeling functionality to Firefox. Some of the features include:

- Hardened Firefox configuration — telemetry is blocked and locked, and you have the option to install a hardened `user.js` file (and merge your own custom preferences).
- Workspaces, with per-workspace pinned tabs, a custom icon picker and
  keyboard shortcuts/cycling.
- A side panel: Firefox's built-in panels (bookmarks, history,
  downloads, synced tabs, open tabs) plus your own (container-aware) web panels, docked
  left or right, with an optional float-over-page mode.
- The web panels also have optional auto-reloading, from 1-90 mins (even when hidden), and a per-panel request desktop/mobile option.
- Quick Panel: a web panel that you can send the current page to.
- Quick Notes: a side panel for quick notes and Markdown preview (and export).
- Keyboard shortcuts for split view (next/previous/separate/reverse).
- Backup and restore for workspaces, pinned tabs, and web panels, optionally copied
  between machines via Firefox Sync.
- Container tabs pre-populated from a curated catalogue of common
  websites — add them all or pick individually.
- Import and export containers (and their URLs).
- Auto-delete browsing history after a set amount of time.
- Block third-party signin prompts.
- Optional settings to restrict fonts to the default install of MacOS/Windows/Linux to help prevent font fingerprinting.
- Quick adding of privacy-focused search engines.
- RAM and CPU usage on tab hover.
- Some quality of life browser tweaks (No accidental clicking on the tab audio button 🔈, Find Bar at the top 🔎, *etc*...).
- A Baycat pane in `about:preferences` — easily find the settings you need, no searching around in `about:config`.

Ideas for features are always welcome! [@thefella](https://bsky.app/profile/thefella.com)

> [!TIP]
> You can check out a list of my [recommended extensions](/docs/extensions.md) once you have your Baycat installation up and running!

|              |                                                                         |
| ------------ | ----------------------------------------------------------------------- |
| **Platform** | macOS, Linux, Windows (installer auto-detects)                          |
| **Firefox**  | Works best in Firefox 157+ (Nova redesign)                              |
| **Loader**   | [MrOtherGuy/fx-autoconfig](https://github.com/MrOtherGuy/fx-autoconfig) |

---

## Table of Contents

- [What's Included](#whats-included)
- [Repo Structure](#repo-structure)
- [Installation (macOS, Linux, Windows)](#installation-macos-linux-windows)
- [Manual Installation (any OS)](#manual-installation-any-os)
- [Post-Install Configuration](#post-install-configuration)
- [Verifying It Worked](#verifying-it-worked)
- [Updating & Reinstalling](#updating--reinstalling)
- [Uninstalling](#uninstalling)
- [Keyboard Shortcuts](#keyboard-shortcuts)
- [Preferences](#preferences)
- [Troubleshooting](#troubleshooting)
- [Acknowledgements](#acknowledgements)

---

## What's Included

The installer handles the plumbing: it fetches and installs both halves of [fx-autoconfig](https://github.com/MrOtherGuy/fx-autoconfig) (the `config.js` bootstrapper into the Firefox install, plus the `chrome/JS`, `chrome/resources` and `chrome/utils` runtime into your profile), then drops in the suite — scripts, stylesheets, the container catalogue and the workspace icon pack.

## Repo Structure

```
Baycat/
├── CHANGELOG.md                   # Changelog
├── install-baycat.sh              # One-shot installer (macOS / Linux / Windows)
├── containers/
│   └── containers.json            # Lists of pre-populated containers
├── docs/
│   ├── extensions.md              # List of recommended extensions
│   ├── roadmap.md                 # Ideas for future features
│   └── search-engines.md          # Useful search engine URLs
├── prefs/
│   ├── baycat.cfg                 # Baycat and locked preferences
│   ├── custom_prefs.js            # Example custom preferences
│   └── user.js                    # Default user preferences
├── img/
│   └── icons/                     # Icons for workspaces
├── scripts/
│   ├── baycat-loader.uc.js        # The only auto-loaded script
│   └── baycat/
│       ├── backup.js              # Backup select Baycat settings
│       ├── containers.js          # Import containers and URLs
│       ├── font-whitelist.js      # Font fingerprinting protection
│       ├── history-expiry.js      # Auto-delete history
│       ├── i18n.js                # Internationalisation
│       ├── icon-pack.js           # Display icons for workspaces
│       ├── keyboard-shortcuts.js  # Keyboard shortcuts
│       ├── link-no-container.js   # Open links in new tabs without containers
│       ├── quick-notes.js         # Add Quick Notes to the side panels
│       ├── quick-panel.js         # Add Quick Panel to the side panels
│       ├── search-engines.js      # Add privacy-focused search engines
│       ├── settings.js            # Settings pane in preferences
│       ├── side-panel-manager.js  # Side panel organisation
│       ├── tab-resources.js       # Show resource usage on tab hover
│       ├── third-party-signin.js  # Block third-party signin prompts
│       ├── workspace-manager.js   # Core functions of workspaces
│       ├── workspace-pins.js      # Per-workspace pinned-tab ordering
│       ├── workspace-ui.js        # User interface of workspaces
│       ├── panels/
│       │   ├── fonts/
│       │   │   ├── 0xP-OFL.txt    # 0xProto font licence
│       │   │   ├── 0xProto...     # Quick Notes alternate font
│       │   │   ├── RedHatMono...  # Quick Notes editor font
│       │   │   └── RHM-OFL.txt    # Red Hat Mono font licence
│       │   ├── quick-notes.html   # Quick Notes page
│       │   └── quick-panel.html   # Quick Panel placeholder
│       ├── fonts/
│       │   └── fonts.json         # Fonts whitelist
│       └── i18n/
│           └── en.json            # English language file
└── css/
    ├── baycat.css                 # Entry-point stylesheet (@import hub)
    └── baycat/
        ├── bookmarks.css          # Bookmarks layout
        ├── findbar.css            # Find bar layout
        ├── side-panel.css         # Side panels layout
        ├── tabs.css               # Tab-related styles
        └── workspaces.css         # Per-workspace pin filtering
```

## Installation (macOS, Linux, Windows)

### Quick start

Open a terminal and run:

```bash
curl -fsSL https://raw.githubusercontent.com/thefella/Baycat/main/install-baycat.sh -o install-baycat.sh
chmod +x install-baycat.sh
./install-baycat.sh
```

No cloning needed — you only download the installer itself. It fetches this repo and [fx-autoconfig](https://github.com/MrOtherGuy/fx-autoconfig) as tarballs into a temp dir, installs everything, and cleans up after itself.

### Platform notes

- **macOS** — auto-detects `/Applications/Firefox.app`. Requires `curl` and `tar` (preinstalled).
- **Linux** — auto-detects `/usr/lib/firefox`, `/usr/lib64/firefox`, `/opt/firefox`, `~/firefox` and Flatpak installs; profiles under `~/.mozilla/firefox`. If the install directory is root-owned, re-run with `sudo`.
- **Windows** — run from **Git Bash / MSYS2** (WSL also works with explicit paths). Auto-detects `C:\Program Files\Mozilla Firefox`; profiles under `%APPDATA%\Mozilla\Firefox`. Quit Firefox fully before reinstalling after an update.

### Options

```bash
# Specify an install dir (or app bundle) and/or profile
./install-baycat.sh /Applications/Firefox.app myprofile.default
./install-baycat.sh "/c/Program Files/Mozilla Firefox" myprofile.default

# Or via environment variable
PROFILE_PATH=/path/to/profile ./install-baycat.sh
```

Profile names are resolved relative to the platform's Firefox data directory (`~/Library/Application Support/Firefox/` on macOS, `~/.mozilla/firefox/` on Linux, `%APPDATA%\Mozilla\Firefox` on Windows), so a bare folder name works.

### What the installer does

1. **Downloads** `fx-autoconfig` and this repo (tarballs, verified & extracted to a temp dir).
2. **App side** — installs `config.js` (fx-autoconfig's boot stanza with Baycat's preference defaults from `prefs/baycat.cfg` appended after it) plus `defaults/pref/config-prefs.js` into the Firefox install directory. An existing `config.js` is backed up with a timestamp first.
3. **Profile side** — installs `chrome/JS`, `chrome/resources`, `chrome/utils` into your profile.
4. **Suite** — installs the loader to `chrome/JS/`, refreshes `chrome/JS/baycat/` and `chrome/CSS/baycat/` wholesale (stale copies of renamed/retired files are removed), copies the entry stylesheet to `chrome/CSS/`, deploys the container catalogue (`containers.json`) into `chrome/JS/baycat/`, and the workspace icon pack into `chrome/resources/baycat/icons/`.
5. **Wires up `userChrome.css`** — appends a single `@import` line (never duplicated).
6. **Prefs** — the defaults from `prefs/baycat.cfg` ride `config.js`, so they appear in `about:config` as defaults. The installer optionally copies (`[Y/n]` prompt) the Baycat `user.js` into your profile folder. If you wish to override any of these, you can add an `custom_prefs.js` into your profile folder (example given in repo) and the script will merge this into the `user.js` after the existing entries, giving them priority.

> [!NOTE]
> Firefox updates can sometimes *replace* the install directory, wiping the app-side `config.js`. **Re-run this script if a Firefox update stops Baycat from working** — the profile-side files survive updates untouched.

> [!TIP]
> If you've chosen to install the Baycat `user.js`, you can add any extra preferences to your `custom_prefs.js`, re-running the installer will copy them into the `user.js` file again. Without this, they won't take effect. Don't forget to restart the browser afterwards.

## Manual Installation (any OS)

Works wherever Firefox works — adapt paths to your platform's profile and install directories.

1. Install [fx-autoconfig](https://github.com/MrOtherGuy/fx-autoconfig) following its README:
   - `program/config.js` → `<Firefox install>/` (and `defaults/pref/config-prefs.js`)
   - `profile/chrome/{JS,resources,utils}` → `<profile>/chrome/`
2. Append this repo's `prefs/baycat.cfg` to that `config.js` (the installer concatenates the two; upstream stays first):
   ```bash
   cat prefs/baycat.cfg >> "<Firefox install>/config.js"
   ```
3. Copy `scripts/baycat-loader.uc.js` → `<profile>/chrome/JS/`
4. Copy `scripts/baycat/` → `<profile>/chrome/JS/baycat/` (includes the `i18n/` packs, `panels/` folder, and `fonts/` folder)
5. Copy `containers/containers.json` → `<profile>/chrome/JS/baycat/` — the containers feature fetches it from there at startup
6. Copy `img/icons/` → `<profile>/chrome/resources/baycat/icons/` — workspace icon artwork, served from `chrome://userChrome/content/baycat/icons/`
7. Copy `css/baycat.css` → `<profile>/chrome/CSS/` and `css/baycat/` → `<profile>/chrome/CSS/baycat/`
8. Add to `<profile>/chrome/userChrome.css`:

   ```css
   /* Baycat */
   @import url("./CSS/baycat.css");
   ```

> Do **not** place the suite `.js` files directly in `chrome/JS/` — top-level scripts are auto-loaded by fx-autoconfig *and* would be injected by the loader, causing double registration.

## Post-Install Configuration

The stylesheet pref (`toolkit.legacyUserProfileCustomizations.stylesheets`) ships locked on via `prefs/baycat.cfg`, so there is nothing to set if you installed with the cfg file — manual installers who skipped step 2 should set it to `true` in `about:config`.

Then clear the startup cache: `about:support` → **"Clear startup cache…"** and let Firefox restart.

## Verifying It Worked

Open the Browser Console (`Cmd+Shift+J` on macOS, `Ctrl+Shift+J` elsewhere) and check that:

- fx-autoconfig's banner appears
- `[Baycat][Loader]` logs a `Loaded <name>` line per suite script, followed by a `suite loaded: N script(s)` summary.

## Updating & Reinstalling

Just re-run the installer:

```bash
./install-baycat.sh
```

To pick up changes from this repo, simply re-run: the suite folders are refreshed from the latest `main`.

## Uninstalling

- **App side** — if the installer made a backup, restore the newest `config.js.bak.<timestamp>` to `config.js`; otherwise delete `config.js`. Remove `defaults/pref/config-prefs.js`.
- **Profile side** — delete `chrome/JS/baycat-loader.uc.js`, the `chrome/JS/baycat/` folder, `chrome/CSS/baycat.css`, the `chrome/CSS/baycat/` folder, and the `chrome/resources/baycat/` folder (icon artwork).
- **userChrome.css** — remove the `/* Baycat */` import block; if the file contains nothing else, it can be deleted.
- **Prefs (optional)** — in `about:config`, reset the `baycat.*` preferences (list below), plus any `services.sync.prefs.sync.baycat.*` sync hints.
- **User.js** — remove the two `BEGIN/END Baycat` blocks from `user.js`(or the whole file if it's only ours), and separately reset the affected prefs in about:config.
- Containers you created through the Containers card are ordinary Firefox ones — remove them via Firefox's own container management if you don't want them. Workspaces and their pinned tabs live entirely in the prefs above, so they go with the reset.

## Keyboard shortcuts

Keyboard shortcuts default to **⌥⇧** (**Opt/Alt + Shift**), but you can change this in `about:preferences#baycat` and every shortcut will change accordingly. (You can use combinations of *shift, opt/alt, ctrl, cmd*).

| Shortcut    | Action                                       |
| ----------- | -------------------------------------------- |
| ⌥⇧ ← / ⌥⇧ → | Previous / next workspace                    |
| ⌥⇧ 1–9      | Jump to workspace 1–9                        |
| ⌥⇧ O        | **O**pen / toggle the Quick Panel            |
| ⌥⇧ N        | Toggle the Quick **N**otes                   |
| ⌥⇧ Q        | Send the current page to the **Q**uick Panel |
| ⌥⇧ B        | Toggle **B**ookmarks panel                   |
| ⌥⇧ H        | Toggle **H**istory panel                     |
| ⌥⇧ D        | Toggle **D**ownloads panel                   |
| ⌥⇧ S        | Toggle **S**ynced Tabs panel                 |
| ⌥⇧ T        | Toggle Open **T**abs panel                   |
| ⌥⇧ ]        | Split-view with next tab                     |
| ⌥⇧ [        | Split-view with previous tab                 |
| ⌥⇧ '        | Reverse split-view tabs                      |
| ⌥⇧ \        | Separate split-view tabs                     |
Notes:

- Pressing a panel's key while that panel is open, closes it; pressing another panel's key swaps to it.
- A panel you've hidden from the rail has no active keyboard shortcut.
- `⌥⇧Q` sends web pages only — it does nothing on `about:` pages and sidebars, matching the send-to-panel button's behaviour.
- You can turn the keyboard shortcuts completely off in the settings.

## Preferences

| Pref                                                   | Default                            | Function                                                                      |
| ------------------------------------------------------ | ---------------------------------- | ----------------------------------------------------------------------------- |
| *baycat.debug*                                         | false                              | Show debug info in the browser console                                        |
| *baycat.workspaces.enabled*                            | true                               | Enable workspaces                                                             |
| *baycat.keys.enabled*                                  | true                               | Enable keyboard shortcuts for the side panels, workspaces, and split views    |
| *baycat.workspaces.shortcutModifiers*                  | shift+opt                          | Keyboard shortcut modifier keys (shift, opt/alt, ctrl, cmd)                   |
| *baycat.sidePanel.enabled*                             | true                               | Show the side panel rail                                                      |
| *baycat.sidePanel.side*                                | start                              | Side for panels                                                               |
| *baycat.sidePanel.stockPanels*                         | ""                                 | Built-in panels: *JSON* `[{id, visible?, width?}]`; empty = built-in defaults |
| *baycat.sidePanel.float*                               | false                              | Float side panels over the page                                               |
| *baycat.sidePanel.defaultWidth*                        | 340                                | Default panel width (px), used when a panel has no recorded width             |
| *baycat.sidePanel.quickWidths*                         | `{}`                               | Per-panel widths for the Quick Panels *(JSON)*                                |
| *baycat.sidePanel.quickZooms*                          | `{}`                               | Per-panel zoom levels for the Quick Panels *(JSON)*                           |
| *baycat.sidePanel.panels*                              | `[]`                               | Web panels and their settings                                                 |
| *baycat.sidePanel.quickPanel*                          | true                               | Show Quick Panel                                                              |
| *baycat.sidePanel.quickNotes*                          | true                               | Show Quick Notes                                                              |
| *baycat.tabResources.enabled*                          | true                               | Show RAM & CPU on tabs                                                        |
| *baycat.history.retention*                             | -1                                 | Length of time to keep history (in days) (also 0 for session, -1 forever)     |
| *baycat.privacy.blockSigninPrompts*                    | true                               | Block third-party signin prompts                                              |
| *baycat.privacy.limitFonts*                            | false                              | Restrict font fingerprinting                                                  |
| *baycat.findbar.top*                                   | false                              | Find bar position                                                             |
| *baycat.hideTabAttention*                              | false                              | Hide tab attention indicator dots                                             |
| *baycat.sidePanel.mobileAndroidVersion*                | 16                                 | Firefox Mobile Android Version *[HIDDEN PREF]*                                |
| *baycat.newContainerTabsStyle*                         | false                              | New style for focused container tab *[HIDDEN PREF]*                           |
| *baycat.bookmarksSpacing*                              | ""                                 | Spacing for Bookmarks toolbar (xs,s,m,l,xl) *[HIDDEN PREF]*                   |
| *baycat.QuickNotes.font*                               | ""                                 | Change Quick Notes font (0xProto) [*HIDDEN PREF*]                             |
| *baycat.workspaces.store*                              | `{"workspaces":[…],"defaultID":…}` | List of workspaces *(JSON)*                                                   |
| *baycat.workspaces.active*                             | ""                                 | The active workspace                                                          |
| *baycat.workspaceBackup*                               | ""                                 | Backed-up workspaces and pinned tabs                                          |
| *baycat.firstRun.done*                                 | false                              | Show pages on first run                                                       |
| *services.sync.prefs.sync<wbr>.baycat.workspaceBackup* | false                              | Sync workspaces backup                                                        |
| *baycat.panelBackup*                                   | ""                                 | Backed-up web panels                                                          |
| *services.sync.prefs.sync<wbr>.baycat.panelBackup*     | false                              | Sync web panels backup                                                        |

## Troubleshooting

| Symptom                              | Fix                                                                                                                                                                     |
| ------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Nothing loads after a Firefox update | Re-run the installer — app-side `config.js` is wiped by updates.                                                                                                        |
| Scripts load, CSS doesn't            | Check `userChrome.css` contains the `@import` and the pref `toolkit.legacyUserProfileCustomizations.stylesheets` is `true`.                                             |
| A feature is missing                 | Change `baycat.debug` to `true` and check the Browser Console for `[Baycat]` lines — the loader logs `Loaded`/`FAILED`/`SKIPPED` per script; fix the first error shown. |
| Installer ran but nothing appeared   | Re-run the install once more; if it persists, capture `bash -x` output.                                                                                                 |

> [!IMPORTANT]
> To see any error messages in the Browser Console, you must change `baycat.debug` to `true` in the `about:config`. Feel free to change it back again once you've diagnosed the problem.

## Acknowledgements

- [Mozilla Firefox](https://www.mozilla.org/firefox/) — the browser that makes all of this possible.
- [MrOtherGuy/fx-autoconfig](https://github.com/MrOtherGuy/fx-autoconfig) — the loader this repo installs.
- [Arkenfox](https://github.com/arkenfox) and [Betterfox](https://github.com/yokoffing/Betterfox) — two great Firefox `user.js` hardening scripts.
- [Tabler Icons](https://tabler.io/icons) — the fantastic icon set used.
- [Red Hat Mono](https://github.com/RedHatOfficial/RedHatFont) — Quick Notes font ([OFL licence](scripts/baycat/panels/fonts/RHM-OFL.txt))
- [0xProto](https://github.com/0xType/0xProto) — Quick Notes alternative font ([OFL licence](scripts/baycat/panels/fonts/0xP-OFL.txt))
- [Rick Bleakley](https://pocket54.com) — testing and ideas.
