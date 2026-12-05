# Baycat 🐈‍⬛

**Customisation suite for [Mozilla Firefox](https://www.mozilla.org/firefox/)**.

Baycat adds native-feeling functionality to Firefox. Some of the features include:

- Hardened Firefox config.
- Workspaces (with per-workspace pinned tabs).
- Keyboard workspace cycling (`Alt/Option+Shift+←/→`).
- Sidebar web panels.
- Backup for workspaces and pinned tabs.
- Auto-delete history after a set amount of time.
- RAM and CPU usage on tab hover.
- Optional container tabs pre-populated with common websites.
- Some quality of life browser tweaks.

| | |
|---|---|
| **Platform** | macOS, Linux, Windows (installer auto-detects) |
| **Firefox** | Recent releases, including the Nova redesign |
| **Loader** | [MrOtherGuy/fx-autoconfig](https://github.com/MrOtherGuy/fx-autoconfig) |

---

## Table of Contents

- [What's Included](#whats-included)
- [Repo Structure](#repo-structure)
- [Installation (macOS, Linux, Windows)](#installation-macos-linux-windows)
- [Manual Installation (any OS)](#manual-installation-any-os)
- [Post-Install Configuration](#post-install-configuration)
- [Using It](#using-it)
- [Verifying It Worked](#verifying-it-worked)
- [Updating & Reinstalling](#updating--reinstalling)
- [Uninstalling](#uninstalling)
- [Troubleshooting](#troubleshooting)
- [Acknowledgements](#acknowledgements)

---

## What's Included

The installer handles the plumbing: it fetches and installs both halves of [fx-autoconfig](https://github.com/MrOtherGuy/fx-autoconfig) (the `config.js` bootstrapper into the Firefox install, plus the `chrome/JS`, `chrome/resources` and `chrome/utils` runtime into your profile), then drops in the suite.

## Repo Structure

```
Baycat/
├── install-baycat.sh              # One-shot installer (macOS / Linux / Windows)
├── containers/                     
│   └── containers.json.           # Lists of pre-populated containers
├── prefs/                          
│   └── baycat.cfg                 # Default user preferences
│	img/                            
│	└── icons                      # Icons for workspaces
├── scripts/
│   ├── baycat-loader.uc.js        # The only auto-loaded script
│   └── baycat/                    
│       ├── containers.js          # Import the containers and URLs
│       ├── history-expiry.js      # Auto-delete history
│       ├── i18n.js                # Internationalisation
│       ├── icon-pack.js           # Display icons for workspaces
│       ├── settings.js            # Settings pane in preferences
│       ├── side-panel-manager.js  # Side panel organisation
│       ├── tab-resources.js       # Show resource usage on tab hover
│       ├── workspace-backup.js    # Backup workspaces and pinned tabs
│       ├── workspace-keys.js      # Keyboard workspace cycling
│       ├── workspace-manager.js   # Core functions of workspaces
│       ├── workspace-pins.js      # Per-workspace pinned-tab ordering
│       ├── workspace-ui.js        # User interface of workspaces
│       └── i18n/                  
│           └── en.json            # English language file
└── css/
    ├── baycat.css                 # Entry-point stylesheet (@import hub)
    └── baycat/
        ├── side-panel.css         # Side panels layout
        ├── tab-audio.css          # No click audio icon
        ├── tab-resources.css      # RAM and CPU on tab hover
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

Profile names are resolved relative to the platform's Firefox data directory (`~/Library/Application Support/Firefox/` on macOS, `~/.mozilla/firefox/` on Linux, `%APPDATA%\Mozilla\Firefox\` on Windows), so a bare folder name works.

### What the installer does

1. **Downloads** `fx-autoconfig` and this repo (tarballs, verified & extracted to a temp dir).
2. **App side** — installs `config.js` + `defaults/pref/config-prefs.js` into the Firefox install directory (existing `config.js` is backed up with a timestamp).
3. **Profile side** — installs `chrome/JS`, `chrome/resources`, `chrome/utils` into your profile.
4. **Suite** — installs the loader to `chrome/JS/`, refreshes `chrome/JS/baycat/` and `chrome/CSS/baycat/` wholesale (stale copies of renamed/retired files are removed), and copies the entry stylesheet to `chrome/CSS/`.
5. **Wires up `userChrome.css`** — appends a single `@import` line (never duplicated).
6. **Prefs** — add default user prefs to `about:config`.

> **Note:** Firefox updates can sometimes *replace* the install directory, wiping the app-side `config.js`. **Re-run this script if a Firefox update stops Baycat from working** — the profile-side files survive updates untouched.

## Manual Installation (any OS)

Works wherever Firefox works — adapt paths to your platform's profile folder.

1. Install [fx-autoconfig](https://github.com/MrOtherGuy/fx-autoconfig) following its README:
   - `program/config.js` → `<Firefox install>/` (and `defaults/pref/config-prefs.js`)
   - `profile/chrome/{JS,resources,utils}` → `<profile>/chrome/`
2. Copy `scripts/baycat-loader.uc.js` → `<profile>/chrome/JS/`
3. Copy `scripts/baycat/` → `<profile>/chrome/JS/baycat/`
4. Copy `css/baycat.css` → `<profile>/chrome/CSS/` and `css/baycat/` → `<profile>/chrome/CSS/baycat/`
5. Add to `<profile>/chrome/userChrome.css`:

   ```css
   /* Baycat */
   @import url("./CSS/baycat.css");
   ```

> Do **not** place the suite `.js` files directly in `chrome/JS/` — top-level scripts are auto-loaded by fx-autoconfig *and* would be injected by the loader, causing double registration.

## Post-Install Configuration

This should be done by the install script, but if you used the manual install, in `about:config`, set:

| Preference | Value |
|------------|-------|
| `toolkit.legacyUserProfileCustomizations.stylesheets` | `true` |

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

- Remove `config.js` and `defaults/pref/config-prefs.js` from the Firefox install directory
- Delete the loader and the `baycat` folders from `<profile>/chrome/JS/` and `<profile>/chrome/CSS/`
- Remove the `/* Baycat */` import block from `<profile>/chrome/userChrome.css`
- Optionally delete any prefs in `about:config` that start with `baycat.`.

## Preferences

| Pref                           | Default                     | Function                              |
| ------------------------------ | --------------------------- | ------------------------------------- |
| *baycat.sidePanel.disabled*    | false                       | Show/hide side panels                 |
| *baycat.sidePanel.side*        | start                       | Side for panels                       |
| *baycat.sidePanel.stockPanels* | bookmarks,history,downloads | Default stock panels                  |
| *baycat.sidePanel.floatWidth*  | 340                         | Width of panels (px)                  |
| *baycat.sidePanel.float*       | false                       | Float side panels over page           |
| *baycat.sidePanel.panels*      | *null*                      | Web panels and settings               |
| *baycat.tabResources.enabled*  | true                        | Show RAM & CPU on tabs                |
| *baycat.history.retention*     | -1                          | Length of time to keep history (days) |
| *baycat.workspaces.store*      | {"workspaces":[{}]}         | List of workspaces (json)             |
| *baycat.workspaces.active*     | *null*                      | The active workspace                  |
| *baycat.workspaceBackup*       | *null*                      | Backed-up workspaces and pinned tabs  |

## Troubleshooting

| Symptom                              | Fix                                                                                                                         |
| ------------------------------------ | --------------------------------------------------------------------------------------------------------------------------- |
| Nothing loads after a Firefox update | Re-run the installer — app-side `config.js` is wiped by updates.                                                            |
| Scripts load, CSS doesn't            | Check `userChrome.css` contains the `@import` and the pref `toolkit.legacyUserProfileCustomizations.stylesheets` is `true`. |
| `Loaded` lines but no behaviour      | Check for `[Baycat][Workspaces] Ready.` in the console; if missing, see the `FAILED` lines above it.                        |
| Suite half-loaded, `SKIPPED` in log  | The workspace manager failed to load — its dependents were skipped by design. Fix the manager error shown above the skip.   |
| Multiple profiles, wrong one patched | Pass the profile explicitly: `./install-baycat.sh <install-dir> <profile>`.                                                 |
| Script not loading at all            | It must be listed in `LOAD_ORDER` in `baycat-loader.uc.js` — nothing loads implicitly.                                      |

## Acknowledgements

- [MrOtherGuy/fx-autoconfig](https://github.com/MrOtherGuy/fx-autoconfig) — the userChrome loader this repo installs
- [Mozilla Firefox](https://www.mozilla.org/firefox/) — the browser whose userChrome customisation support makes all of this possible
