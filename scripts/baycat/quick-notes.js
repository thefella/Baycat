// ==UserScript==
// @name           Baycat Quick Notes
// @description    Quick Notes side panel: a plain-text scratchpad stored in
//                 a char pref, with markdown preview, export and clear.
//                 Requires side-panel-manager v0.13.7+. Gated by
//                 baycat.sidePanel.quickNotes and the side panel itself
//                 being enabled. See CHANGELOG.md.
// @author         Conor
// @license        MPL-2.0
// @include        main
// @version        0.1.3
// ==/UserScript==

(() => {
    "use strict";
    if (window.__baycatQuickNotes) return;
    window.__baycatQuickNotes = true;

    const TAG = "[Baycat][QuickNotes]";
    const log = (...a) => { if (window.BaycatDebug?.()) console.log(TAG, ...a); };

    const msg = (key, vars) => {
        const I = window.BaycatI18n;
        if (!I) return key;
        const out = I.format(key, vars);
        if (out === key) console.warn(TAG, "Unresolved i18n key:", key);
        return out;
    };

    const NOTES_PREF = "baycat.quickNotes";
    const PANEL_ID = "quick-notes";
    const MAX_CHARS = 4000;
    const SAVE_DEBOUNCE_MS = 400;
    const POLL_MS = 300;

    const ICON_PREVIEW = "chrome://global/skin/icons/eye.svg";
    const ICON_EXPORT = "chrome://browser/skin/downloads/downloads.svg";
    const ICON_CLEAR = "chrome://browser/skin/forget.svg";

    const readNotes = () => Services.prefs.getStringPref(NOTES_PREF, "");
    const writeNotes = text => Services.prefs.setStringPref(NOTES_PREF, text);

    let saveTimer = null;
    const scheduleSave = text => {
        if (saveTimer) clearTimeout(saveTimer);
        saveTimer = setTimeout(() => {
            saveTimer = null;
            writeNotes(text);
            log("saved", text.length, "chars");
        }, SAVE_DEBOUNCE_MS);
    };

    // ---------------- page-side render ----------------

    const escapeHtml = s =>
        s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

    const inlineMd = s =>
        escapeHtml(s)
            .replace(/`([^`]+)`/g, "<code>$1</code>")
            .replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>")
            .replace(/\*([^*]+)\*/g, "<em>$1</em>")
            .replace(/\[([^\]]+)\]\((https?:[^)\s]+)\)/g, "<a href=\"$2\">$1</a>");

    // Minimal read-only renderer: headings, unordered list, code spans,
    // bold/italic, links. Text is never rewritten; preview only reads it.
    const renderMarkdown = text => {
        if (!text) return "";
        const out = [];
        let inList = false;
        for (const line of text.split("\n")) {
            const h = /^(#{1,3})\s+(.*)$/.exec(line);
            if (h) {
                if (inList) { out.push("</ul>"); inList = false; }
                out.push(`<h${h[1].length}>${inlineMd(h[2])}</h${h[1].length}>`);
                continue;
            }
            const li = /^[-*]\s+(.*)$/.exec(line);
            if (li) {
                if (!inList) { out.push("<ul>"); inList = true; }
                out.push(`<li>${inlineMd(li[1])}</li>`);
                continue;
            }
            if (inList) { out.push("</ul>"); inList = false; }
            out.push(inlineMd(line) ? `<div>${inlineMd(line)}</div>` : "<div><br></div>");
        }
        if (inList) out.push("</ul>");
        return out.join("");
    };

    // ---------------- page wiring ----------------

    const attach = doc => {
        if (!doc || doc.__baycatQuickNotesAttached) return false;
        const win = doc.defaultView;
        const notes = doc.getElementById("notes");
        const preview = doc.getElementById("notes-preview");
        const count = doc.getElementById("notes-count");
        if (!win || !notes || !preview || !count) return false;
        doc.__baycatQuickNotesAttached = true;

        const text = readNotes();
        notes.value = text;
        count.textContent = `${text.length} / ${MAX_CHARS}`;

        const updateCount = () => {
            count.textContent = `${notes.value.length} / ${MAX_CHARS}`;
        };

        // 4KB stop: block insertions at the ceiling, always allow deletion.
        notes.addEventListener("beforeinput", e => {
            if (e.inputType === "deleteContentBackward" ||
                e.inputType === "deleteContentForward") return;
            if (notes.value.length >= MAX_CHARS) e.preventDefault();
        });

        notes.addEventListener("input", () => {
            const t = notes.value;
            if (t.length > MAX_CHARS) {
                notes.value = t.slice(0, MAX_CHARS);
                updateCount();
            }
            scheduleSave(notes.value);
            updateCount();
        });

        const state = { preview: false };

        const applyPreview = () => {
            if (state.preview) {
                preview.innerHTML = renderMarkdown(notes.value);
                doc.body.setAttribute("data-preview", "true");
            } else {
                doc.body.removeAttribute("data-preview");
            }
        };

        const togglePreview = () => {
            state.preview = !state.preview;
            applyPreview();
            return state.preview;
        };

        const exportNotes = () => {
            if (saveTimer) { clearTimeout(saveTimer); saveTimer = null; }
            writeNotes(notes.value);
            const fp = Cc["@mozilla.org/filepicker;1"]
                .createInstance(Ci.nsIFilePicker);
            fp.init(window.browsingContext, msg("quickNotesExport"),
                Ci.nsIFilePicker.modeSave);
            fp.appendFilter("Markdown", "*.md");
            fp.appendFilter("Text", "*.txt");
            fp.defaultString = "quick-notes.md";
            fp.open(result => {
                if (result === Ci.nsIFilePicker.returnCancel || !fp.file) return;
                IOUtils.writeUTF8(fp.file.path, notes.value).catch(e =>
                    log("export failed:", e.message || e));
            });
        };

        const clearNotes = () => {
            const ok = Services.prompt.confirmEx(
                window, msg("quickNotesTitle"),
                msg("quickNotesClear"),
                Services.prompt.BUTTON_POS_0 * Services.prompt.BUTTON_TITLE_IS_STRING +
                Services.prompt.BUTTON_POS_1 * Services.prompt.BUTTON_TITLE_IS_STRING,
                msg("quickNotesClear"), "Cancel", null, null, {});
            if (ok !== 0) return;
            notes.value = "";
            writeNotes("");
            updateCount();
            if (state.preview) preview.innerHTML = "";
        };

        win.__baycatQuickNotes = { togglePreview, exportNotes, clearNotes };
        log("page attached");
        return true;
    };

    // ---------------- header actions ----------------

    let actionButtons = null;
    const refreshActive = active => {
        if (!actionButtons) return;
        const bPreview = actionButtons[0];
        if (active) bPreview.setAttribute("baycat-active", "true");
        else bPreview.removeAttribute("baycat-active");
    };

    const registerActions = () => {
        const api = window.BaycatSidePanels;
        if (!api?.registerPanelActions || actionButtons) return;
        actionButtons = api.registerPanelActions(PANEL_ID, [
            { id: "preview", icon: ICON_PREVIEW, tooltipKey: "quickNotesPreview" },
            { id: "export", icon: ICON_EXPORT, tooltipKey: "quickNotesExport" },
            { id: "clear", icon: ICON_CLEAR, tooltipKey: "quickNotesClear" },
        ]);
        if (!actionButtons) return;
        const [bPreview, bExport, bClear] = actionButtons;
        bPreview.addEventListener("command", () => {
            const on = window.BaycatSidePanels.openPanelElement?.defaultView
                ?.__baycatQuickNotes?.togglePreview();
            if (typeof on === "boolean") refreshActive(on);
        });
        bExport.addEventListener("command", () => {
            window.BaycatSidePanels.openPanelElement?.defaultView
                ?.__baycatQuickNotes?.exportNotes();
        });
        bClear.addEventListener("command", () => {
            window.BaycatSidePanels.openPanelElement?.defaultView
                ?.__baycatQuickNotes?.clearNotes();
        });
        log("header actions registered");
    };

    // ---------------- lifecycle ----------------

    let poll = null;
    const startPoll = () => {
        if (poll) return;
        poll = setInterval(() => {
            const api = window.BaycatSidePanels;
            if (!api) return;
            const doc = api.openPanelElement;
            if (doc && !doc.__baycatQuickNotesAttached) attach(doc);
        }, POLL_MS);
    };

    const boot = () => {
        registerActions();
        startPoll();
        log("Ready.");
    };

    window.addEventListener("unload", () => {
        if (poll) clearInterval(poll);
        if (saveTimer) clearTimeout(saveTimer);
    }, { once: true });

    if (window.BaycatI18n?.ready &&
        typeof window.BaycatI18n.ready.then === "function") {
        window.BaycatI18n.ready.then(boot, boot);
    } else {
        boot();
    }
})();
