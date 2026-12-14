---
name: baycat-working-conventions
description: House rules for the Baycat Firefox customisation suite — where truth lives, how changes are delivered and verified, what files an assistant may edit, how changelog entries are written, and the recorded failure modes that must never repeat. Use whenever planning, diagnosing, delivering, or reviewing any change to the Baycat repo (scripts, CSS, prefs, installer, docs, changelog).
---

# Baycat working conventions

## Source of truth

- The LOCAL working copy is canonical. A remote (GitHub) copy may be stale and is never evidence of project state. Read files fresh from disk before quoting, editing, or reporting state — no exceptions, including "just a quick check".
- If a read fails or truncates, fix the read (whole-file read, or correct parameters). Never substitute a different source because the right one misbehaved.
- READ ROUTING RULE (stated twice in conversation before finally being recorded — this write is the third mention and the first that counts): whole-file reads (format:"file") are the DEFAULT — they essentially never fail. Ranged reads are for genuinely huge files only, and when a whole-file read returns truncated, the continuation path is paging through the SAVED RESULT (tool_results__read on the result_id with byte offsets) — NOT re-reading from disk, which pays the whole cost again and re-truncates identically. Byte-offset arithmetic is a known weak point: every start/end pair is checked mentally against "end must exceed start" before the call is made, and a ranged read that returns a wrong window twice is abandoned for the saved-result path, not repeated.
- THE SECOND-FAILURE RULE (circuit-breaker, from the 2026-12-13 night session where dozens of identical failed reads burned the owner's time and context): after the SAME failure occurs twice with identical parameters, the next action MUST be different — never a resend. A repeated identical call is a loop, not persistence; the differing action may be changed parameters, a different tool, a whole-file read, or admitting the region is unreadable and asking the owner. Parameter-validation errors (e.g. end < start) are never retried with the same values. Context window and the owner's tokens are finite resources; every wasted repeat is billed to the owner.

## Delivery form

- Every paste-able change arrives as a complete fenced block with an explicit find/replace pair — one-liners included. Never piecemeal, never a line number alone. Heavily-modified files are delivered whole instead: a complete file the owner pastes over the old one; pairs remain the form for surgical edits.
- Code blocks are never interrupted by commentary. Asides, corrections, and withdrawn experiments come before or after the block, never inside it. A tangent withdrawn in prose but already inside a deliverable SHIPS — so withdraw it before it enters deliverable text.
- A multi-block delivery states every block's exact location (anchor text on disk), once, after all blocks.
- Comments in delivered code: one to four lines, and only where a seam is genuinely non-obvious (a guard's load-bearing ordering, a counter-intuitive API quirk). Design stories, feature narratives, and rationale live in the changelog, never in the code.
- Code, comments, changelog prose, and all deliverable text name NO projects but Baycat and Firefox. Other projects may be consulted as references at planning time, but are never mentioned in anything written to disk. If their patterns are truly load-bearing, describe the mechanism neutrally ("peer-implementation audit found...").
- Prose and skill files are written WITHOUT manual line breaks mid-sentence. Lines wrap by themselves in every renderer; hard-wrapped text is a defect. Code blocks follow the language's own line discipline.
- Existing suite assets outrank invention: icons, glyphs, pref names, i18n keys, and idioms already in-tree are found by reading disk BEFORE drafting. Introducing a new asset when an existing one serves is a failure even when the new asset technically works.
- Read the answer off disk instead of asking the owner for it. Anything checkable — how a tweak landed, what a pref's value is, whether a block shipped — is verified by reading the file, not by requesting a paste or confirmation from the owner.
- COMPOSE COMPLETE, THEN RE-READ BEFORE SENDING (from the 2026-12-13 night session): a delivery is written in full, then every block is checked against a fresh disk read of the target file — anchors exist verbatim, the block is final, no contradictions — BEFORE it reaches the owner. The chat is not a drafting surface: no withdrawn-then-replaced pairs, no "supersedes the above", no revised versions of a block already sent. If a block is wrong, the owner should never learn this from a correction in prose after pasting it; the correction belongs upstream of the send. Output hygiene is part of this: deliverable text and replies contain only the working language — stray tokens, placeholders, or fragments of other languages indicate contaminated output and forbid sending.
- THE FRESHNESS CHECKLIST (i18n miss, 2026-12-13 night): the rule is FRESH, not RECENT. Quoting or anchoring into ANY file requires a read in the same turn as composing — no exemptions for small files, data files, or files "recently seen" earlier in the session. The i18n delivery quoted an anchor from a stale earlier-session read; the owner had pasted changes in between, so the anchor described a file that no longer existed. The trap is that "recently read" FEELS like "freshly read" — an implicit risk assessment that silently overrides the standing rule without registering as a decision. The checklist framing defeats it: every file in a delivery is enumerated and re-read, mechanically, however well it is remembered. Any file that has passed through the owner's hands since the last read is unknown until re-read.
- ASSERT API SEMANTICS ONLY FROM EVIDENCE: never claim what a native function does (its arguments, what it clears, what layer it operates on) from recollection. Verify by in-tree source read or a live probe first. A semantics claim that steered a design ruling (e.g. "the native clear is list-only") is wrong until read from the code that implements it. WRAPPER SURFACES COUNT AS API: a guard written against assumed wrapper properties ("getWidget returns the definition including onBuild") is an unprobed-semantics failure of exactly this class — the wrapper's prop list was a dozen lines in a file already open. The 2026-12-14 workspace-ui crash shipped on that assumption.

## Evidence hierarchy for files and sources

- IN-TREE, BUILD-MATCHED source outranks mirrors and memory. When a crash names functions in the owner's installed build, the mozilla-firefox checkout is the authoritative read — it matches the running binary's line numbers. A GitHub mirror snapshot is second-best (different revision, drifting line numbers) and memory is not evidence at all. The 2026-12-14 session wasted hours reading gecko-dev while the matching checkout sat unread — read the local tree first, mirror only as fallback.
- BYTE-RANGE READS ON HUGE FILES ARE A LAST RESORT with a mandatory technique: convert the target LINE numbers to byte offsets BEFORE calling (average bytes-per-line from the file size and rough line count), and if the returned window misses, ADJUST from what was seen rather than guessing a new offset blind. Binary-searching 300 KB in 14 KB windows without the line-to-byte conversion is arithmetic malpractice; on the 2026-12-14 CustomizableUI arc it consumed the answer budget while the direct grep+sed path settled the diagnosis in three commands.
- GREP FIRST FOR LOCATING, READ SECOND FOR CONTEXT: symbol names, line numbers, and small windows around them come from bash grep/sed in seconds; whole-file prose reads are for understanding structure, not for finding functions in a 3,300-line file. The Bash connector (when enabled for the tree) is the locating tool of first resort; the fs read tools serve the understanding pass.

## Changelog editing mechanics (append discipline)

- ANCHOR ON SECTION-UNIQUE TEXT: inserting an entry under a script's section means anchoring on a heading or line that exists ONLY in that section. Version-number headings (### v0.1.2) exist in MANY sections; the 2026-12-14 i18n insert landed in history-expiry by matching a bare version heading, and the repair then corrupted two more headings. Target-section heading (## i18n.js (...)) plus the top entry heading TOGETHER is the minimum unique anchor.
- VERIFY THE INSERT'S NEIGHBOURHOOD IMMEDIATELY: after every changelog edit, one grep showing the new entry's line number AND the nearest ## section heading before it — the entry must sit under its own section, not merely exist somewhere in the file. Multi-hundred-KB ledger: an entry in the wrong section is a false record as much as a false claim.
- REPAIR FAILURES WITH RESTORE, NOT SUBSTITUTION: when an edit lands wrong, the fix restores the injured region to its prior verified text (read it back first), never substitutes a guess about what was there. One invented heading inside a repair caused a second corruption that the first corruption's cleanup then multiplied.

## Probe before writing

- Read the precedent file before porting or drafting against a convention: the Tweaks source for ported features, containers.js for data-fetch patterns (chrome://userscripts/content/baycat/), the loader for suite wiring. In-suite conventions are precedent files — read them, do not recall them.
- Diagnose from disk, not from theory. Before theorising about the owner's environment (deployment, profile state, installer behaviour), read what is on disk. The owner copies files MANUALLY into the profile while building; do not assume installer runs, and do not blame deployment before ruling out the delivered code.
- ESCALATE TO CONTROLLED EXPERIMENTS WHEN CSS ROUNDS FAIL: a rendering bug chased through two+ selector/grant iterations without a verdict switches to differential experiments (swap a known-native asset in; swap the suspect for a literal paint; toggle the environment variable in question) that isolate the failing LAYER — measure which link is broken before writing a third blind fix. The 2026-12-14 icon arc spent three CSS rounds chasing a paint that turned out to be unresolvable in that embedding at any specificity.
- RENDERING CONTRACTS ARE PER-EMBEDDING: an SVG keyword (context-stroke) or paint source that resolves in one host (toolbarbutton-hosted rail icons) proves nothing about another (urlbar <image>). Verify the paint contract in every surface a file loads into before declaring an icon change done; and SVG keyword changes plus their consuming host CSS are ONE ATOMIC CHANGE — shipping the keyword without the grant is a shipped regression, not an incremental improvement.
- OBSERVER/TIMER LIFECYCLE IS AN AUDIT CLASS OF ITS OWN: services (prefs, observer) hold STRONG references — an unremoved observer pins its window's closure past close, dying only at app shutdown. "Die with the window by design" is an assertion to be evidenced from source, never assumed; a correct audit verdict about one switch proves nothing about another. On-device timers (setInterval against a window's DOM) are the same family and remain probed-parked.
- DEAD-CODE CLAIMS GET PROOF, AND PROOF GETS ACCEPTED: when a review proves a mechanism unreachable (the i18n overlay re-fetching candidates the base loop already exhausted), remove it and record the proof — do not preserve dead branches "just in case". Conversely, accept a proven claim on its logic; re-verifying obvious dead code is not caution.
- Verify a seam live (probe or in-tree source) before asserting its behaviour; vendor model-cards and marketing numbers are not evidence.

## Authority and files

- The assistant may edit CHANGELOG.md and this file (docs/skills/conventions.md). Every other file change is delivered as find/replace pairs for the owner to paste. Never write, edit, or "tidy" any other file. Never check anything into GitHub.
- This file is maintained by the assistant: when a lesson lands, amend it here directly. Amendments are reviewed by the owner at check-in alongside everything else.
- LOAD_ORDER in baycat-loader.uc.js is the contract: adding a script is a deliberate one-line slot edit plus a loader @version bump. Unlisted files are inert.
- Data files live in subfolders (i18n/, panels/, fonts/). Rationale and sourcing live in the changelog, never as comments inside data files.

## Versions

- Every behaviour change bumps that file's @version header in the same delivery. Loader bumps whenever LOAD_ORDER changes. Whole features ship as one version — no intermediate bumps; console APIs may bridge the gap until UI lands.

## Changelog (the honest ledger)

- Newest-first under each script's section. Entry anatomy: origin (owner request verbatim where notable), mechanics with the load-bearing decisions, lessons/process failures recorded by name and plainly, known boundaries, OWNER-VERIFIED line only after the owner has verified live.
- NOTHING enters the ledger before it exists on disk. Entries are written only after the owner has pasted, the delivery is disk-verified, and (for OWNER-VERIFIED lines) live-tested — never before, never as an accompanying artefact of a code delivery. Writing history ahead of shipment is the cardinal failure of this section.
- Claims the changelog makes must stay true. When later work proves an earlier claim wrong, AMEND the entry and record the correction — never leave a false statement standing. An entry must not reference versions that never shipped.
- Recurring failure family, permanent record: delivering unverified blocks, reading a remote copy as truth, pasted-but-withdrawn residue, mid-block interruptions, in-suite conventions recalled instead of read. Before any delivery: re-read the finished block against disk or search-verify it landed; checking that anchor sites exist is not checking the delivery.
- Sequence failures, permanent record (2026-12-13 session): (1) attempting the changelog write before anything had shipped; (2) editing a file in the same turn as asking permission to edit it — the question is the gate, not the decoration; when asked, WAIT. (3) Repeating a failed/truncated read a dozen-plus times instead of fixing the read once; a read that returns the same wrong window twice is a broken read, diagnose it, do not resend it.

## Style (unchanged, binding)

- Native components, design-system variables, no inline CSS. XUL attribute discipline: setAttribute(x, "true") / removeAttribute; for type=radio menuitems checked="false" is unreliable — sync by attribute PRESENCE.
- Fix/replacement posture: complete stateless store-keyed re-attachments over object-identity gates; browser construction changes for chrome-kind panels must never reintroduce type="content" (v0.7.2 docshell lesson).

## Working relationship

- The owner verifies everything live; report nothing as working until they have. Surface design rulings as questions before building; scope is the owner's call, stated options first. When the owner corrects you, fix the CLASS of error (read the precedent), not just the instance.

## Session hand-off (cross-chat continuity)

- Fresh chats start with a HANDOFF FILE pasted by the owner (pasted-content-*.txt): last chat's session state, so the new chat boots with frame of reference instead of re-surveying. This section defines its discipline; the handoff itself stays pure session data.
- CONTENT: (1) shipped state, one line per file, with versions; (2) open items with their EXACT blocking state — not "keys pending" but "blocked on owner's chord-pref ruling (single family pref vs per-family, leaning Alt+Shift)"; a chat that knows what decision is owed is useful in its first reply; (3) watch items and known-leftovers that die silently if not carried forward; (4) one or two lines of failure warnings pointing at conventions.md amendments. LEAVE OUT: transcripts of reasoning, and process blow-by-blow — the changelog and conventions ARE the durable record; duplicating them in the handoff creates two truths that drift.
- BUILD IT DURING THE SESSION, not at the end: accumulate a running ledger as work items close (what shipped, what's newly open), so the close-out paste is a copy of the running list, not a reconstruction from memory at session end — when it would be worst written.
- BOOT SEQUENCE for a new chat: read conventions.md first, then the handoff's relevant changelog headings, then only the files the first task touches. Skip the survey; start useful in the first reply.
