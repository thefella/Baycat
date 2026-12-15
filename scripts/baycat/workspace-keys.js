// ==UserScript==
// @name           Baycat Workspace Keys
// @description    Opt/Alt+Shift+ArrowLeft/ArrowRight cycles between
//                 workspaces; Opt/Alt+Shift+1..9 jumps to the workspace at
//                 that registry position. Modifiers configurable via
//                 baycat.workspaces.shortcutModifiers. Via the native
//                 BaycatWorkspaces API.
// @author         Conor
// @license        MPL-2.0
// @include        main
// @version        0.1.6
// ==/UserScript==

(() => {
    "use strict";
    if (window.__baycatKeys) return;
    window.__baycatKeys = true;

    const MOD_PREF = "baycat.workspaces.shortcutModifiers";

    const enabled = () =>
        Services.prefs.getBoolPref("baycat.workspaces.enabled", true);

    // Modifier chord from the pref: "+""-separated tokens. Friendly
    // aliases (opt/option -> alt, command -> cmd, control -> ctrl) are
    // normalised here so every spelling behaves and labels identically.
    // Unknown tokens are ignored; an empty/invalid value falls back.
    const ALIASES = { opt: "alt", option: "alt", command: "cmd", control: "ctrl" };
    const chordTokens = () => {
        const raw = Services.prefs.getStringPref(MOD_PREF, "opt+shift")
            .toLowerCase().split("+").map(s => ALIASES[s.trim()] || s.trim())
            .filter(m => ["alt", "shift", "ctrl", "cmd"].includes(m));
        return raw.length ? raw : ["alt", "shift"];
    };

    // Parsed once at boot; re-parsed only when the pref changes, so
    // keydown never pays the string-split cost.
    let cachedChord = chordTokens();
    const onChordPrefChange = () => { cachedChord = chordTokens(); };
    Services.prefs.addObserver(MOD_PREF, onChordPrefChange);
    window.addEventListener("unload", () => {
        Services.prefs.removeObserver(MOD_PREF, onChordPrefChange);
    }, { once: true });

    const KEY_OF = { alt: "altKey", shift: "shiftKey", ctrl: "ctrlKey", cmd: "metaKey" };
    const MAC_GLYPH = { alt: "⌥", shift: "⇧", ctrl: "⌃", cmd: "⌘" };
    const TEXT_LABEL = { alt: "Alt+", shift: "Shift+", ctrl: "Ctrl+", cmd: "Cmd+" };

    // Pretty label for tooltip surfaces: Mac glyphs (Apple HIG order,
    // e.g. "⌥⇧1"), text elsewhere ("Alt+Shift+2"). Exposed on the window
    // for side-panel-manager's rail buttons; n is the one-based registry
    // position.
    const shortcutLabel = n =>
        // Display in Apple HIG order (⌃⌥⇧⌘) regardless of how the pref spells the chord.
        ["ctrl", "alt", "shift", "cmd"]
        .filter(m => cachedChord.includes(m))
        .map(m => Services.appinfo.OS === "Darwin" ?
            MAC_GLYPH[m] : TEXT_LABEL[m])
        .join("") + " " + n;

    const cycle = dir => {
        const BW = window.BaycatWorkspaces;
        if (!BW || !enabled()) return;
        const list = BW.listWorkspaces();
        if (list.length < 2) return;
        const idx = list.findIndex(w => w.id === BW.currentWorkspace);
        const next = list[(idx + dir + list.length) % list.length];
        BW.switchWorkspace(next.id);
    };

    // 1 = first registry entry (Default unless reordered). Nine keys is
    // the keyboard's ceiling, not the registry's: workspaces past the
    // ninth simply have no shortcut. Matching uses ev.code (physical key),
    // not ev.key: with modifiers held, ev.key is the layout's mapped
    // character (e.g. Alt+Shift+1 -> "¡" on Mac layouts), so it never
    // matches a digit.
    const jump = n => {
        const BW = window.BaycatWorkspaces;
        if (!BW || !enabled()) return;
        const list = BW.listWorkspaces();
        if (n >= list.length) return;
        BW.switchWorkspace(list[n].id);
    };

    window.addEventListener("keydown", ev => {
        const need = { altKey: false, shiftKey: false, ctrlKey: false, metaKey: false };
        for (const m of cachedChord) need[KEY_OF[m]] = true;
        if (ev.altKey !== need.altKey || ev.shiftKey !== need.shiftKey ||
            ev.ctrlKey !== need.ctrlKey || ev.metaKey !== need.metaKey) return;
        if (ev.key === "ArrowRight") { cycle(+1);
            ev.preventDefault(); } else if (ev.key === "ArrowLeft") { cycle(-1);
            ev.preventDefault(); } else {
            const n = /^Digit([1-9])$/.exec(ev.code)?.[1] ??
                      /^Numpad([1-9])$/.exec(ev.code)?.[1];
            if (n) { jump(Number(n) - 1);
                ev.preventDefault(); }
        }
    }, true);

    window.BaycatWorkspaceKeys = { shortcutLabel };
})();
