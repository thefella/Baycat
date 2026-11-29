# Baycat 🐈‍⬛

**Workspaces with per-workspace pinned tabs for [Mozilla Firefox](https://www.mozilla.org/firefox/)** — a userChrome customisation suite, not a fork.

Baycat adds native-feeling workspaces to stock Firefox. Tabs belong to the workspace they are opened in; switching workspaces swaps the tab strip and shows only that workspace's **pinned tabs** — pin state is never mutated, so Firefox's own session persistence keeps everything intact across restarts.

Some of the features:

- Workspaces on the stock tab strip — no patched browser build, just fx-autoconfig.
- Per-workspace pinned tabs, with drag-safe ordering.
- Selection discipline: closing tabs never pulls selection into another workspace.
- Session persistence — workspace attribution survives restart via sessionstore.
- Keyboard workspace cycling (`Alt+Shift+←/→`).
- Works with Firefox containers: containers and workspaces are independent — a workspace never forces a container on its tabs.

| | |
|---|---|
| **Platform** | macOS, Linux, Windows (installer auto-detects) |
| **Firefox** | Recent releases, including the Nova redesign |
| **Loader** | [MrOtherGuy/fx-autoconfig](https://github.com/MrOtherGuy/fx-autoconfig) |

> **Status: Phase 1 prototype.** Workspaces are created and switched via the Browser Console API and keyboard shortcuts; buttons/menus and preference panes come later.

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

| Area      | Description |
| --------- | ----------- |
| **Scripts** | A single auto-loaded loader (`baycat-loader.uc.js`) that loads the suite from an **explicit, dependency-ordered list** — nothing is ever auto-enumerated from the folder, so every loaded (or skipped) script is visible in the log. |
| **CSS**     | One entry-point stylesheet (`baycat.css`) importing everything in `css/baycat/`, wired into `userChrome.css` automatically. |

The installer handles the plumbing: it fetches and installs both halves of [fx-autoconfig](https://github.com/MrOtherGuy/fx-autoconfig) (the `config.js` bootstrapper into the Firefox install, plus the `chrome/JS`, `chrome/resources` and `chrome/utils` runtime into your profile), then drops in the suite.

## Repo Structure

```
Baycat/
├── install-baycat.sh              # One-shot installer (macOS / Linux / Windows)
├── scripts/
│   ├── baycat-loader.uc.js        # The only auto-loaded script
│   └── baycat/                    # Suite scripts, loaded in dependency order
│       ├── workspace-manager.js   # Registry, attribution, visibility, persistence
│       ├── workspace-pins.js      # Per-workspace pinned-tab ordering
│       └── workspace-keys.js      # Keyboard workspace cycling
└── css/
    ├── baycat.css                 # Entry-point stylesheet (@import hub)
    └── baycat/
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

- **macOS** — auto-detects `/Applications/Firefox.app` and your `.default-*` profile. Requires `curl` and `tar` (preinstalled).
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
5. **Wires up `userChrome.css`** — appends a single `@import` line (idempotent, never duplicated).

> **Note:** Firefox updates *replace* the install directory, wiping the app-side `config.js`. **Re-run this script after every Firefox update** — the profile-side files survive updates untouched.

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

In `about:config`, set:

| Preference | Value |
|------------|-------|
| `toolkit.legacyUserProfileCustomizations.stylesheets` | `true` |

Then clear the startup cache: `about:support` → **"Clear startup cache…"** and let Firefox restart.

## Using It

While Baycat is a prototype, workspaces are managed via the Browser Console:

```js
BaycatWorkspaces.listWorkspaces()               // see what exists
BaycatWorkspaces.createWorkspace("Work")        // create (returns the id)
BaycatWorkspaces.switchWorkspace("<id>")        // switch
BaycatWorkspaces.moveTabToWorkspace(gBrowser.selectedTab, "<id>")
```

- New tabs join the workspace you're currently in; selecting a tab from another workspace switches to it.
- Keyboard: `Alt+Shift+ArrowLeft` / `ArrowRight` cycles between workspaces.
- Pinned tabs belong to the workspace they were pinned in — switching workspaces filters them, never re-pins anything.

## Verifying It Worked

Open the Browser Console (`Cmd+Shift+J` on macOS, `Ctrl+Shift+J` elsewhere) and check that:

- fx-autoconfig's banner appears
- `[Baycat][Loader]` logs a `Loaded <name>` line per suite script, followed by a `suite loaded: N script(s)` summary
- `[Baycat][Workspaces]` logs `Ready. Active workspace: …` and, on restart, `Attribution restored.`

## Updating & Reinstalling

Just re-run the installer — it's fully idempotent:

```bash
./install-baycat.sh
```

To pick up changes from this repo, simply re-run: the suite folders are refreshed from the latest `main`.

## Uninstalling

- Remove `config.js` and `defaults/pref/config-prefs.js` from the Firefox install directory
- Delete the loader and the `baycat` folders from `<profile>/chrome/JS/` and `<profile>/chrome/CSS/`
- Remove the `/* Baycat */` import block from `<profile>/chrome/userChrome.css`
- Optionally reset the prefs `baycat.workspaces.store` and `baycat.workspaces.active` in `about:config`

Workspace attribution stored on tabs goes away with the scripts; unattributed tabs simply behave as normal tabs again.

## Troubleshooting

| Symptom                              | Fix |
| ------------------------------------ | --- |
| Nothing loads after a Firefox update | Re-run the installer — app-side `config.js` is wiped by updates. |
| Scripts load, CSS doesn't            | Check `userChrome.css` contains the `@import` and the pref `toolkit.legacyUserProfileCustomizations.stylesheets` is `true`. |
| `Loaded` lines but no behaviour      | Check for `[Baycat][Workspaces] Ready.` in the console; if missing, see the `FAILED` lines above it. |
| Suite half-loaded, `SKIPPED` in log  | The workspace manager failed to load — its dependents were skipped by design. Fix the manager error shown above the skip. |
| Multiple profiles, wrong one patched | Pass the profile explicitly: `./install-baycat.sh <install-dir> <profile>`. |
| Script not loading at all            | It must be listed in `LOAD_ORDER` in `baycat-loader.uc.js` — nothing loads implicitly. |

## Acknowledgements

- [MrOtherGuy/fx-autoconfig](https://github.com/MrOtherGuy/fx-autoconfig) — the userChrome loader this repo installs
- [Mozilla Firefox](https://www.mozilla.org/firefox/) — the browser whose userChrome customisation support makes all of this possible
