#!/bin/bash
#
# install-baycat.sh
#
#   1. fx-autoconfig (MrOtherGuy/fx-autoconfig) program + profile halves.
#   2. Baycat (thefella/Baycat, fetched from GitHub:
#        scripts/baycat-loader.uc.js   -> <profile>/chrome/JS/
#        scripts/baycat/               -> <profile>/chrome/JS/baycat/
#                                        (wholesale: i18n/ string packs,
#                                        panels/ with their fonts/ assets,
#                                        fonts/fonts.json whitelist data)
#        css/baycat.css                -> <profile>/chrome/CSS/
#        css/baycat/*.css              -> <profile>/chrome/CSS/baycat/
#        img/icons/*.svg               -> <profile>/chrome/resources/baycat/icons/
#                                        (copied verbatim; served at
#                                        chrome://userChrome/content/
#                                        baycat/icons/<name>.svg per
#                                        icon-pack.js BASE)
#        prefs/baycat.cfg              -> merged into <app>/config.js by
#                                        concatenation (upstream boot stanza
#                                        first, Baycat hardening appended
#                                        after; upstream stays byte-for-byte)
#        prefs/user.js                 -> OPTIONAL import (prompted, or
#                                        --userjs / --no-userjs): spliced as
#                                        a marked block into the profile's
#                                        user.js; user content outside the
#                                        markers is preserved byte-for-byte.
#      and appends ONE @import line for baycat.css into userChrome.css
#      (idempotent). No other userChrome.css writes are made. Subfolders
#      are refreshed wholesale.
#
# Platforms:
#   - macOS:  Firefox.app bundle (Resources inside the bundle).
#   - Linux:  standard installs (/usr/lib/firefox, /usr/lib64/firefox,
#             /opt/firefox) and the user-local ~/firefox; profiles under
#             ~/.mozilla/firefox.
#   - Windows: run from Git Bash / MSYS2 (or WSL with the Windows dirs
#             mounted). Default install dirs under /c/Program Files/;
#             profiles under %APPDATA%/Mozilla/Firefox.
#
# Usage:
#   ./install-baycat.sh                          # autodetect everything
#   ./install-baycat.sh /path/to/firefox-install # app dir or bundle first
#   ./install-baycat.sh <app> <profile-name-or-path>
#   ./install-baycat.sh --userjs    # import the hardening user.js, no prompt
#   ./install-baycat.sh --no-userjs # skip the user.js import, no prompt
#   PROFILE_PATH=/path/to/profile ./install-baycat.sh
#
# NOTE: app-side files (config.js) are wiped by Firefox updates on every
# platform - re-run this script after every Firefox update. Profile-side
# files survive updates.
#
set -euo pipefail

# -- optional flags (stripped from positionals; bash 3.2-safe) --------------
IMPORT_USERJS="ask"
_newargs=()
for _a in "$@"; do
    case "$_a" in
        --userjs)    IMPORT_USERJS="yes" ;;
        --no-userjs) IMPORT_USERJS="no" ;;
        *) _newargs[${#_newargs[@]}]="$_a" ;;
    esac
done
set -- ${_newargs[@]+"${_newargs[@]}"}

FX_RAW_REPO="MrOtherGuy/fx-autoconfig"
FX_BRANCH="master"
BAYCAT_REPO="thefella/Baycat"
BAYCAT_BRANCH="main"
LOADER="baycat-loader.uc.js"
SRC_SCRIPTS_DIR="scripts"
SRC_CSS_DIR="css"
JS_DIR="baycat"
CSS_DIR="baycat"

# Workspace icon-pack artwork. Repo keeps it at img/icons for tidiness;
# it ships verbatim to the fx-autoconfig resources dir where icon-pack.js
# BASE (chrome://userChrome/content/baycat/icons/) resolves.
ICON_SRC_DIR="img/icons"
ICON_DST_DIR="resources/baycat/icons"

# Hardening defaults: appended to the autoconfig config.js by concatenation
# (never spliced), so upstream fx-autoconfig changes flow through untouched.
CFG_SRC="prefs/baycat.cfg"

# Hardening user.js: optionally imported into the profile (prompt, or
# --userjs / --no-userjs). Installed as a marked block; user content in
# an existing user.js is preserved byte-for-byte outside the markers.
# Re-applied by Firefox at every startup once present.
USERJS_SRC="prefs/user.js"

TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT

# ----------------------------------------------------------- OS detection --
OS_NAME="$(uname -s)"
case "$OS_NAME" in
  Darwin)               PLATFORM="macos" ;;
  Linux)                PLATFORM="linux" ;;
  MINGW*|MSYS*|CYGWIN*) PLATFORM="windows" ;;
  *) echo "ERROR: Unsupported platform: $OS_NAME (macOS/Linux/Windows only)"; exit 1 ;;
esac
echo "Platform   : $PLATFORM"

# ---------------------------------------------------- platform app paths ---
find_app_dir() {
    # Echoes the Firefox installation directory (the dir that receives
    # config.js), i.e. Contents/Resources on macOS, the top dir elsewhere.
    local -a candidates=()

    if [[ "$PLATFORM" == "macos" ]]; then
        candidates=(
            "${1:-/Applications/Firefox.app}"
            "${HOME}/Applications/Firefox.app"
        )
    elif [[ "$PLATFORM" == "linux" ]]; then
        candidates=(
            "${1:-}"
            "/usr/lib/firefox"
            "/usr/lib64/firefox"
            "/opt/firefox"
            "${HOME}/firefox"
            "${HOME}/.local/opt/firefox"
        )
        for fp in /var/lib/flatpak/app/org.mozilla.firefox/current/active/files/lib/firefox \
                  "${HOME}/.local/share/flatpak/app/org.mozilla.firefox/current/active/files/lib/firefox"; do
            candidates+=("$fp")
        done
    else # windows
        candidates=(
            "${1:-}"
            "/c/Program Files/Mozilla Firefox"
            "/c/Program Files (x86)/Mozilla Firefox"
        )
        if [[ -n "${APPDATA:-}" ]]; then
            candidates+=("$(cygpath -u "$APPDATA" 2>/dev/null || echo "$APPDATA")/../Local/Mozilla Firefox")
        fi
    fi

    for c in "${candidates[@]:-}"; do
        [[ -z "$c" ]] && continue
        if [[ "$PLATFORM" == "macos" ]]; then
            if [[ -d "$c" && -d "$c/Contents/Resources" ]]; then
                echo "$c/Contents/Resources"; return 0
            fi
            if [[ -d "$c" && -f "$c/application.ini" ]]; then
                echo "$c"; return 0
            fi
            if [[ -d "${c}.app" && -d "${c}.app/Contents/Resources" ]]; then
                echo "${c}.app/Contents/Resources"; return 0
            fi
        else
            if [[ -d "$c" && -f "$c/application.ini" ]]; then
                echo "$c"; return 0
            fi
        fi
    done
    return 1
}

APP_RES_DIR=""
if ! APP_RES_DIR="$(find_app_dir "${1:-${APP_PATH:-}}")"; then
    echo "ERROR: Could not locate a Firefox installation."
    if [[ "$PLATFORM" == "macos" ]]; then
        echo "Expected /Applications/Firefox.app (or pass its path)."
    elif [[ "$PLATFORM" == "linux" ]]; then
        echo "Checked /usr/lib/firefox, /usr/lib64/firefox, /opt/firefox,"
        echo "~/firefox and Flatpak installs; or pass the install dir."
    else
        echo "Checked /c/Program Files/Mozilla Firefox and (x86); or pass"
        echo "the install dir, e.g.: ./install-baycat.sh '/c/Program Files/Mozilla Firefox'"
    fi
    exit 1
fi

if [[ ! -f "$APP_RES_DIR/application.ini" ]]; then
    echo "ERROR: '$APP_RES_DIR' does not look like a Firefox installation dir."
    exit 1
fi
echo "Install dir: $APP_RES_DIR"

# Soft version check (non-blocking). The Baycat settings pane needs the
# redesigned about:preferences (SettingPaneManager / Lit setting-pane),
# which shipped with the Nova UI in Firefox 157. Everything else in the
# suite works on older builds, so this only WARNS and installs anyway.
MIN_FIREFOX_VERSION=157
FF_VERSION="$(sed -n 's/^Version=//p' "$APP_RES_DIR/application.ini" | head -1)"
if [[ -n "$FF_VERSION" ]] && [[ "$FF_VERSION" =~ ^[0-9]+$ ]] \
   && (( FF_VERSION < MIN_FIREFOX_VERSION )); then
    echo ""
    echo "WARNING: Firefox $FF_VERSION detected - Baycat works best on Firefox"
    echo "         $MIN_FIREFOX_VERSION+ (the Nova redesign). Everything will"
    echo "         install, but the Baycat settings pane in about:preferences"
    echo "         requires the redesigned preferences UI and will not appear"
    echo "         on this version."
fi

# --------------------------------------------------- profile data root -----
case "$PLATFORM" in
  macos)   DATA_DIR="$HOME/Library/Application Support/Firefox" ;;
  linux)   DATA_DIR="$HOME/.mozilla/firefox" ;;
  windows)
      if [[ -n "${APPDATA:-}" ]]; then
          DATA_DIR="$(cygpath -u "$APPDATA" 2>/dev/null || echo "$APPDATA")/Mozilla/Firefox"
      else
          DATA_DIR="$HOME/AppData/Roaming/Mozilla/Firefox"
      fi
      ;;
esac
PROFILES_INI="$DATA_DIR/profiles.ini"

# macOS TCC probe: recent macOS requires Full Disk Access for terminal
# reads of ~/Library/Application Support. A denied read must be
# reported as its own condition, never as "no profiles found".
INI_DENIED=0
if [[ "$PLATFORM" == "macos" ]]; then
    probe_err="$(head -c 1 "$PROFILES_INI" 2>&1 || true)"
    case "$probe_err" in
        *"Operation not permitted"*|*"Permission denied"*) INI_DENIED=1 ;;
    esac
fi

# ---------------------------------------------- friendly profile names -----
# Best-effort display names: modern Firefox (selectable profiles) keeps
# them in a per-group sqlite db under "Profile Groups/"; legacy Profile
# Manager profiles keep them as Name= in profiles.ini. No sqlite3, no
# match, no file - all just mean "no name", never an error.
profile_display_name() {
    local full="$1"
    local base="$(basename "$1")"
    [[ -n "$base" ]] || return 0

    # 1. Modern store: scan every group db, match by folder basename.
    if command -v sqlite3 >/dev/null 2>&1; then
        local pg="$DATA_DIR/Profile Groups"
        if [[ -d "$pg" ]]; then
            local db path name
            while IFS= read -r db; do
                while IFS='|' read -r path name; do
                    if [[ -n "$name" && \
                          "$(basename "$path")" == "$base" ]]; then
                        echo "$name"; return 0
                    fi
                done < <(sqlite3 -readonly "$db" \
                    "SELECT path, name FROM Profiles;" 2>/dev/null)
            done < <(find "$pg" -name '*.sqlite' -type f 2>/dev/null)
        fi
    fi

    # 2. Legacy: Name=/Path= pairs, section order-independent. Compares
    #    the full ini Path= form ("Profiles/xxx.default-release").
    if [[ -f "$PROFILES_INI" ]]; then
        awk -v want="$full" '
            function flush() {
                if (p != "" && p == want && n != "") { print n; exit }
            }
            /^\[/   { flush(); n = ""; p = ""; next }
            /^Name=/ { n = substr($0, 6) }
            /^Path=/ { p = substr($0, 6) }
            END { flush() }
        ' "$PROFILES_INI"
    fi
    return 0
}

# Folder name, decorated with the display name if one was found.
profile_label() {
    local nm
    nm="$(profile_display_name "$1")"
    if [[ -n "$nm" ]]; then echo "$1 ($nm)"; else echo "$1"; fi
}

# ------------------------------------------------------ profile discovery --
pick_profile() {
    local given="${2:-${PROFILE_PATH:-}}"
    if [[ -n "$given" ]]; then
        if [[ -d "$given" ]]; then
            PROFILE_DIR="$given"
        elif [[ -d "$DATA_DIR/Profiles/$given" ]]; then
            PROFILE_DIR="$DATA_DIR/Profiles/$given"
        else
            echo "ERROR: Profile not found: $given"
            exit 1
        fi
        return
    fi

    # Denied read: report the macOS privacy gate directly instead of
    # running discovery that can only fail with misleading noise.
    if (( INI_DENIED )); then
        echo "ERROR: Firefox profiles could not be read - macOS blocked access"
        echo "  (\"Operation not permitted\"). This is macOS privacy protection,"
        echo "  not a missing profile."
        echo ""
        echo "Fix: System Settings -> Privacy & Security -> Full Disk Access,"
        echo "  enable it for the terminal app you are running this from, then"
        echo "  fully quit and reopen that terminal (or log out and back in),"
        echo "  and re-run the installer."
        echo ""
        echo "An explicit profile path may still work without the grant:"
        echo "  $0 \"$APP_RES_DIR\" \"/path/to/profile\""
        exit 1
    fi

    # Enumeration priority: the modern selectable-profiles store is
    # AUTHORITATIVE when it exists - it is what Firefox's own Profiles
    # UI shows. Legacy ini-only profiles (absent from every group db,
    # e.g. an old .default that the modern UI hides) are skipped; pass
    # such a profile explicitly by folder name to target it anyway.
    local -a paths=()
    local listed_any=0
    if command -v sqlite3 >/dev/null 2>&1; then
        local pg="$DATA_DIR/Profile Groups"
        if [[ -d "$pg" ]]; then
            local db path known
            while IFS= read -r db; do
                while IFS= read -r path; do
                    [[ -n "$path" ]] || continue
                    known=0
                    for p in "${paths[@]:-}"; do
                        if [[ "$(basename "$p")" == "$(basename "$path")" ]]; then
                            known=1; break
                        fi
                    done
                    (( known )) && continue
                    # Only offer rows whose folder actually exists.
                    if [[ -d "$DATA_DIR/$path" ]]; then
                        paths+=("$path")
                        listed_any=1
                    fi
                done < <(sqlite3 -readonly "$db" \
                    "SELECT path FROM Profiles;" 2>/dev/null)
            done < <(find "$pg" -name '*.sqlite' -type f 2>/dev/null)
        fi
    fi

    # Fallback: no modern store (older Firefox, or sqlite3 unavailable) -
    # the ini is the whole truth there, so it stays the source.
    if (( ! listed_any )) && [[ -f "$PROFILES_INI" ]]; then
        while IFS= read -r p; do
            [[ -n "$p" ]] && paths+=("$p")
        done < <(grep -E '^Path=' "$PROFILES_INI" | cut -d= -f2- | sed 's|^/||')
    fi

    # Exactly one profile? Use it, whatever it's named.
    if (( ${#paths[@]} == 1 )); then
        PROFILE_DIR="$DATA_DIR/${paths[0]}"
        return
    fi

    # Multiple profiles: never guess - ask, even if one is "default"-named.
    if [[ -t 0 && ${#paths[@]} -gt 1 ]]; then
        echo
        echo "Multiple Firefox profiles found - pick one:"
        local i=1
        for p in "${paths[@]}"; do
            echo "  [$i] $(profile_label "$p")"
            ((i++))
        done
        printf "Choice: "
        local choice
        read -r choice || choice=""
        if [[ "$choice" =~ ^[0-9]+$ ]] && (( choice >= 1 && choice <= ${#paths[@]} )); then
            PROFILE_DIR="$DATA_DIR/${paths[$((choice-1))]}"
            return
        fi
        echo "ERROR: Invalid choice: $choice"
        exit 1
    fi

    if (( ${#paths[@]} == 0 )); then
        echo "ERROR: No Firefox profiles found."
        echo "  Make sure you run Firefox at least once before installing Baycat"
        echo "  (a profile must exist for the chrome files to install into)."
    else
        echo "ERROR: ${#paths[@]} profiles found."
    fi
    echo "Pass one explicitly, e.g.:  $0 \"$APP_RES_DIR\" <profile-name-or-path>"
    echo "Available candidates:"
    for p in "${paths[@]:-none}"; do echo "  $(profile_label "$p")"; done
    exit 1
}
PROFILE_DIR=""
pick_profile "$@"
CHROME_DIR="$PROFILE_DIR/chrome"

PROFILE_LABEL="$(profile_display_name "${PROFILE_DIR#"$DATA_DIR"/}")"
if [[ -n "$PROFILE_LABEL" ]]; then
    echo "Profile    : $PROFILE_DIR  ($PROFILE_LABEL)"
else
    echo "Profile    : $PROFILE_DIR"
fi
echo

# --------------------------------------------------------------- download --
fetch_tarball() {
    local repo="$1" branch="$2" dest="$3"
    local url="https://codeload.github.com/$repo/tar.gz/refs/heads/$branch"
    echo "Downloading $repo ($branch) ..."
    if ! curl -fsSL --retry 3 -o "$dest" "$url"; then
        echo "ERROR: Download failed: $url"; exit 1
    fi
    if ! tar -tzf "$dest" >/dev/null 2>&1; then
        echo "ERROR: Downloaded archive is corrupt: $url"; exit 1
    fi
}
fetch_tarball "$FX_RAW_REPO"  "$FX_BRANCH"     "$TMP/fx.tar.gz"
fetch_tarball "$BAYCAT_REPO"  "$BAYCAT_BRANCH" "$TMP/baycat.tar.gz"
tar -xzf "$TMP/fx.tar.gz"     -C "$TMP"
tar -xzf "$TMP/baycat.tar.gz" -C "$TMP"
FX_SRC="$TMP/${FX_RAW_REPO#*/}-$FX_BRANCH"
BC_SRC="$TMP/${BAYCAT_REPO#*/}-$BAYCAT_BRANCH"
for d in "$FX_SRC" "$BC_SRC"; do
    if [[ ! -d "$d" ]]; then echo "ERROR: Extracted folder missing: $d"; exit 1; fi
done
echo

# ------------------------------------------------------- repo sanity -------
    for f in "$BC_SRC/$SRC_SCRIPTS_DIR/$LOADER" \
             "$BC_SRC/$SRC_CSS_DIR/baycat.css" \
             "$BC_SRC/$CFG_SRC" \
             "$BC_SRC/$USERJS_SRC" \
             "$BC_SRC/containers/containers.json"; do
    if [[ ! -f "$f" ]]; then
        echo "ERROR: $BAYCAT_REPO@$BAYCAT_BRANCH does not contain: ${f#$BC_SRC/}"
        exit 1
    fi
done
for d in "$BC_SRC/$SRC_SCRIPTS_DIR/$JS_DIR" \
         "$BC_SRC/$SRC_SCRIPTS_DIR/$JS_DIR/i18n" \
         "$BC_SRC/$SRC_CSS_DIR/$CSS_DIR" \
         "$BC_SRC/$ICON_SRC_DIR"; do
    if [[ ! -d "$d" ]]; then
        echo "ERROR: $BAYCAT_REPO@$BAYCAT_BRANCH does not contain the ${d#$BC_SRC/}/ folder."
        exit 1
    fi
done

# ------------------------------------------------- 1. app-side (program) ---
echo "== Installing fx-autoconfig program files =="
mkdir -p "$APP_RES_DIR/defaults/pref"
if [[ -f "$APP_RES_DIR/config.js" ]]; then
    BK="$APP_RES_DIR/config.js.bak.$(date +%Y%m%d-%H%M%S)"
    cp "$APP_RES_DIR/config.js" "$BK"
    echo "  backed up existing config.js -> $(basename "$BK")"
fi
# config.js = upstream boot stanza + Baycat hardening, by plain
# concatenation. NEVER splice into the upstream file: any upstream
# restructure must flow through untouched. Our fragment's first line is
# real content - the autoconfig skip-line is upstream's line 1 and stays
# first after the merge.
cat "$FX_SRC/program/config.js" "$BC_SRC/$CFG_SRC" > "$APP_RES_DIR/config.js"
cp "$FX_SRC/program/defaults/pref/config-prefs.js" "$APP_RES_DIR/defaults/pref/config-prefs.js"
echo "  $APP_RES_DIR/config.js  (+ baycat.cfg hardening appended)"
echo "  $APP_RES_DIR/defaults/pref/config-prefs.js"
echo

if [[ "$PLATFORM" == "linux" && ! -w "$APP_RES_DIR" ]]; then
    echo "  NOTE: Install dir is not writable by this user - re-run with sudo:"
    echo "    sudo $0 \"$APP_RES_DIR\" \"$PROFILE_DIR\""
    echo
fi

# ----------------------------------------------- 2. profile-side (chrome) ---
echo "== Installing fx-autoconfig profile files =="
mkdir -p "$CHROME_DIR"
for sub in JS resources utils; do
    if [[ -d "$FX_SRC/profile/chrome/$sub" ]]; then
        mkdir -p "$CHROME_DIR/$sub"
        cp -R "$FX_SRC/profile/chrome/$sub/." "$CHROME_DIR/$sub/"
        echo "  chrome/$sub/  ($(find "$CHROME_DIR/$sub" -type f | wc -l | tr -d ' ') files)"
    fi
done

# --------------------------------------------------------- 3. Baycat -------
echo "== Installing Baycat =="

# -- suite scripts ----------------------------------------------------------
mkdir -p "$CHROME_DIR/JS" "$CHROME_DIR/CSS"

cp "$BC_SRC/$SRC_SCRIPTS_DIR/$LOADER" "$CHROME_DIR/JS/"
echo "  chrome/JS/$LOADER"

rm -rf "$CHROME_DIR/JS/$JS_DIR"
mkdir -p "$CHROME_DIR/JS/$JS_DIR"
cp -R "$BC_SRC/$SRC_SCRIPTS_DIR/$JS_DIR/." "$CHROME_DIR/JS/$JS_DIR/"
echo "  chrome/JS/$JS_DIR/  ($(find "$CHROME_DIR/JS/$JS_DIR" -type f | wc -l | tr -d ' ') files)"

# -- container seed data (fetched by containers.js) ---------------------------
# Lives in containers/ in the repo and deploys into the suite folder so
# containers.js reaches it at the same chrome://userscripts/content/
# baycat/ base as the i18n packs. Wholesale-refreshed with the scripts.
cp "$BC_SRC/containers/containers.json" "$CHROME_DIR/JS/$JS_DIR/"
echo "  chrome/JS/$JS_DIR/containers.json"

# -- main-window suite css --------------------------------------------------
cp "$BC_SRC/$SRC_CSS_DIR/baycat.css" "$CHROME_DIR/CSS/"
echo "  chrome/CSS/baycat.css"
rm -rf "$CHROME_DIR/CSS/$CSS_DIR"
mkdir -p "$CHROME_DIR/CSS/$CSS_DIR"
cp -R "$BC_SRC/$SRC_CSS_DIR/$CSS_DIR/." "$CHROME_DIR/CSS/$CSS_DIR/"
echo "  chrome/CSS/$CSS_DIR/  ($(find "$CHROME_DIR/CSS/$CSS_DIR" -type f | wc -l | tr -d ' ') files)"

# -- workspace icon-pack artwork (verbatim) ----------------------------------
# Plain copy, no transformation. Wholesale refresh: icons removed from
# the repo vanish from the profile. Destination matches icon-pack.js
# BASE = chrome://userChrome/content/baycat/icons/.
mkdir -p "$CHROME_DIR/$ICON_DST_DIR"
rm -rf "$CHROME_DIR/$ICON_DST_DIR"
mkdir -p "$CHROME_DIR/$ICON_DST_DIR"
cp -R "$BC_SRC/$ICON_SRC_DIR/." "$CHROME_DIR/$ICON_DST_DIR/"
echo "  chrome/resources/baycat/icons/  ($(find "$CHROME_DIR/$ICON_DST_DIR" -type f | wc -l | tr -d ' ') svgs)"

# -- userChrome.css import (the ONLY thing we ever write there) -------------
UC="$CHROME_DIR/userChrome.css"
[[ -f "$UC" ]] || touch "$UC"
IMPORT="@import url(\"./CSS/baycat.css\");"
if ! grep -qF "CSS/baycat.css" "$UC"; then
    printf '\n/* Baycat */\n%s\n' "$IMPORT" >> "$UC"
    echo "    + imported baycat.css in userChrome.css"
else
    echo "    (already imported in userChrome.css)"
fi
echo

# -- optional hardening user.js (--userjs / --no-userjs / prompted) ---------
# Marked-block discipline, same as the userChrome.css import: our block
# is replaced wholesale on re-runs; anything outside the markers is the
# user's and is preserved byte-for-byte. Fresh installs write the markers
# too (NOT a bare copy), so a later re-run's splice finds its anchor
# instead of appending a duplicate block.
USERJS="$PROFILE_DIR/user.js"
SRC_USERJS="$BC_SRC/$USERJS_SRC"
JBEGIN="/* ---- BEGIN Baycat hardening (managed by install-baycat.sh) ---- */"
JEND="/* ---- END Baycat hardening ---- */"

if [[ "$IMPORT_USERJS" == "ask" ]]; then
    if [[ -t 0 ]]; then
        echo
        echo "Optional: Baycat hardening user.js (privacy/security prefs,"
        echo "applied as USER prefs at every startup - about:config edits"
        echo "to them snap back on restart)."
        printf "Import into this profile's user.js? [Y/n] "
        read -r ans || ans=""
        case "$ans" in
            [nN]*) IMPORT_USERJS="no" ;;
            *)     IMPORT_USERJS="yes" ;;
        esac
    else
        IMPORT_USERJS="yes"   # non-interactive: parity with old cfg behaviour
    fi
fi

CBEGIN="/* ---- BEGIN Baycat user custom (from custom_prefs.js) ---- */"
CEND="/* ---- END Baycat user custom ---- */"

if [[ "$IMPORT_USERJS" == "yes" ]]; then
    CUSTOM_JS="$PROFILE_DIR/custom_prefs.js"

    # Strip both our managed blocks and any previous custom block, then
    # rebuild: user content first, our hardening block, custom overrides
    # last (later lines win in user.js, so custom_prefs.js overrides
    # hardening).
    STRIPPED="$TMP/userjs.stripped"
    if [[ -f "$USERJS" ]]; then
        awk -v b1="$JBEGIN" -v e1="$JEND" -v b2="$CBEGIN" -v e2="$CEND" '
            $0 == b1 || $0 == b2 { inblk = 1; next }
            $0 == e1 || $0 == e2 { inblk = 0; next }
            !inblk  { print }
        ' "$USERJS" > "$STRIPPED"
    else
        : > "$STRIPPED"
    fi

    {
        printf '%s\n' "$JBEGIN"
        cat "$SRC_USERJS"
        printf '%s\n' "$JEND"
    } >> "$STRIPPED"

    if [[ -f "$CUSTOM_JS" ]]; then
        {
            printf '\n%s\n' "$CBEGIN"
            cat "$CUSTOM_JS"
            printf '%s\n' "$CEND"
        } >> "$STRIPPED"
        echo "  user.js            (hardening + custom_prefs.js overrides)"
    else
        echo "  user.js            (hardening; add <profile>/custom_prefs.js for overrides)"
    fi

    mv "$STRIPPED" "$USERJS"
elif [[ "$IMPORT_USERJS" == "no" ]]; then
    echo "  user.js            (skipped - use --userjs to import)"
fi
echo

# ------------------------------------------------------------ wrap-up ------
PLATFORM_NOTE=""
if [[ "$PLATFORM" == "windows" ]]; then
    PLATFORM_NOTE="
Windows notes:
  - Run this script from Git Bash/MSYS2. WSL also works if you point it at
    the Windows install and profile directories explicitly.
  - Quit Firefox fully before re-running after an update (a running
    firefox.exe can hold config.js open).
"
fi

cat <<NEXT
Done. Restart Firefox and clear the startup cache so everything loads:

    about:support -> "Clear startup cache..."

See the README's "Verifying It Worked" section to confirm it all loaded.

Firefox updates can occasionally wipe the app-side config.js - if Baycat
stops working after an update, simply re-run this installer.

The hardening user.js re-applies its prefs at every startup; to undo
one, remove its line AND reset the pref in about:config (removing the
line alone leaves the old value in prefs.js).
$PLATFORM_NOTE
NEXT