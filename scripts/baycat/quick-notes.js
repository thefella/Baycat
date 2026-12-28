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
// @version        0.1.6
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
        if (out === key) {
            if (window.BaycatDebug?.()) {
                console.warn(TAG, "Unresolved i18n key:", key);
            }
        }
        return out;
    };

    const NOTES_PREF = "baycat.quickNotes";
    const PANEL_ID = "quick-notes";
    const MAX_CHARS = 4000;
    const SAVE_DEBOUNCE_MS = 400;

    // Attach trigger tuning: the panel's document builds asynchronously
    // after a show/rebuild transition, so attach attempts retry briefly.
    const ATTACH_RETRY_MS = 150;
    const ATTACH_RETRIES = 16; // ~2.4s ceiling for a cold doc build

    const ICON_PREVIEW = "chrome://global/skin/icons/eye.svg";
    const ICON_EXPORT = "chrome://browser/skin/downloads/downloads.svg";
    const ICON_CLEAR = "chrome://browser/skin/forget.svg";

    const readNotes = () => {
        try {
            return Services.prefs.getStringPref(NOTES_PREF, "");
        } catch (e) {
            // Wrong-typed pref: empty notes, not a broken panel page.
            return "";
        }
    };
    const writeNotes = text => {
        try {
            Services.prefs.setStringPref(NOTES_PREF, text);
        } catch (e) {
            log("notes write failed:", e.message || e);
        }
    };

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

    // Read-only line-based renderer: headings h1-h6, ul/ol with
    // indent-based nesting (2 spaces per level), blockquote, fenced
    // code, hr, inline code, bold/italic, https links. No images.
    const renderMarkdown = text => {
        if (!text) return "";
        const out = [];
        const stack = []; // { type, indent } per open list level
        let inCode = false;
        let inQuote = false;

        const closeTo = depth => {
            while (stack.length > depth) {
                out.push(`</${stack.pop().type}>`);
            }
        };
        const closeQuote = () => {
            if (inQuote) { out.push("</blockquote>"); inQuote = false; }
        };
        const indentOf = s => {
            let n = 0;
            for (const ch of s) {
                if (ch === " ") n += 1;
                else if (ch === "\t") n += 2;
                else break;
            }
            return Math.floor(n / 2);
        };

        for (const line of text.split("\n")) {
            if (/^\s*```/.test(line)) {
                if (inCode) { out.push("</code></pre>"); inCode = false; }
                else {
                    closeTo(0); closeQuote();
                    out.push("<pre><code>"); inCode = true;
                }
                continue;
            }
            if (inCode) {
                out.push(escapeHtml(line) + "\n");
                continue;
            }

            const hr = /^\s*(---+|\*\*\*+|___+)\s*$/.exec(line);
            if (hr) { closeTo(0); closeQuote(); out.push("<hr>"); continue; }

            const h = /^\s*(#{1,6})\s+(.*)$/.exec(line);
            if (h) {
                closeTo(0); closeQuote();
                out.push(`<h${h[1].length}>${inlineMd(h[2])}</h${h[1].length}>`);
                continue;
            }

            const q = /^\s*>\s?(.*)$/.exec(line);
            if (q) {
                closeTo(0);
                if (!inQuote) { out.push("<blockquote>"); inQuote = true; }
                out.push(`<div>${inlineMd(q[1]) || "<br>"}</div>`);
                continue;
            }

            const li = /^(\s*)([-*+]|\d+[.)])\s+(.*)$/.exec(line);
            if (li) {
                closeQuote();
                const depth = indentOf(li[1]);
                const type = /\d/.test(li[2]) ? "ol" : "ul";
                while (stack.length && stack[stack.length - 1].indent > depth) {
                    out.push(`</${stack.pop().type}>`);
                }
                if (!stack.length || stack[stack.length - 1].indent < depth) {
                    out.push(`<${type}>`);
                    stack.push({ type, indent: depth });
                } else if (stack[stack.length - 1].type !== type) {
                    out.push(`</${stack.pop().type}>`);
                    out.push(`<${type}>`);
                    stack.push({ type, indent: depth });
                }
                out.push(`<li>${inlineMd(li[3])}</li>`);
                continue;
            }

            closeTo(0); closeQuote();
            out.push(inlineMd(line) ? `<div>${inlineMd(line)}</div>` : "<div><br></div>");
        }
        closeTo(0);
        closeQuote();
        if (inCode) out.push("</code></pre>");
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

        // Tab inserts two spaces (indent for the nested-list renderer)
        // instead of moving focus out of the textarea.
        notes.addEventListener("keydown", e => {
            if (e.key !== "Tab" || e.ctrlKey || e.altKey || e.metaKey) return;
            e.preventDefault();
            const s = notes.selectionStart;
            const t = notes.selectionEnd;
            if (notes.value.length + 2 > MAX_CHARS) return;
            notes.value = notes.value.slice(0, s) + "  " + notes.value.slice(t);
            notes.selectionStart = notes.selectionEnd = s + 2;
            scheduleSave(notes.value);
            updateCount();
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

    // Event-driven attach (v0.1.6): showPanel announces every open,
    // switch and hide through the panel box's own hidden/data-active-panel
    // attributes, and browser rebuilds mutate its child list - one
    // MutationObserver on the box replaces the old forever-poll. Mutations
    // inside the panel's INNER document do not report here, so page
    // content cannot chatter the observer.
    let observer = null;
    let retryTimer = null;
    let retriesLeft = 0;

    const tryAttachSoon = () => {
        if (retryTimer) return;
        retriesLeft = ATTACH_RETRIES;
        const tick = () => {
            retryTimer = null;
            const doc = window.BaycatSidePanels?.openPanelElement || null;
            if (doc && attach(doc)) return;
            if (retriesLeft-- > 0) {
                retryTimer = setTimeout(tick, ATTACH_RETRY_MS);
            }
        };
        tick();
    };

    const startObserver = () => {
        if (observer) return true;
        const box = window.document.getElementById("baycat-sidepanel-box");
        if (!box) return false;
        observer = new MutationObserver(tryAttachSoon);
        observer.observe(box, {
            attributes: true,
            attributeFilter: ["hidden", "data-active-panel"],
            childList: true,
            subtree: true,
        });
        return true;
    };

    const boot = () => {
        registerActions();
        if (!startObserver()) {
            // Box absent at boot (ordering): bounded wait for it rather
            // than a permanent interval; the suite's load order makes
            // this path theoretical.
            let tries = ATTACH_RETRIES;
            const t = setInterval(() => {
                if (startObserver() || tries-- <= 0) clearInterval(t);
            }, ATTACH_RETRY_MS);
        }
        // A panel may already be open at boot: one bounded attach pass.
        tryAttachSoon();
        log("Ready.");
    };

    window.addEventListener("unload", () => {
        observer?.disconnect();
        if (retryTimer) clearTimeout(retryTimer);
        if (saveTimer) clearTimeout(saveTimer);
    }, { once: true });

    if (window.BaycatI18n?.ready &&
        typeof window.BaycatI18n.ready.then === "function") {
        window.BaycatI18n.ready.then(boot, boot);
    } else {
        boot();
    }
})();
