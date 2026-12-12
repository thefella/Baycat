---
name: baycat-working-conventions
description: House rules for the Baycat Firefox customisation suite — where truth lives, how changes are delivered and verified, what files an assistant may edit, how changelog entries are written, and the recorded failure modes that must never repeat. Use whenever planning, diagnosing, delivering, or reviewing any change to the Baycat repo (scripts, CSS, prefs, installer, docs, changelog).
---

# Baycat working conventions

## Source of truth

- The LOCAL working copy is canonical. A remote (GitHub) copy may be stale and is never evidence of project state. Read files fresh from disk before quoting, editing, or reporting state — no exceptions, including "just a quick check".
- If a read fails or truncates, fix the read (whole-file read, or correct parameters). Never substitute a different source because the right one misbehaved.

## Delivery form

- Every paste-able change arrives as a complete fenced block with an explicit find/replace pair — one-liners included. Never piecemeal, never a line number alone.
- Code blocks are never interrupted by commentary. Asides, corrections, and withdrawn experiments come before or after the block, never inside it. A tangent withdrawn in prose but already inside a deliverable SHIPS — so withdraw it before it enters deliverable text.
- A multi-block delivery states every block's exact location (anchor text on disk), once, after all blocks.
- Prose and skill files are written WITHOUT manual line breaks mid-sentence. Lines wrap by themselves in every renderer; hard-wrapped text is a defect. Code blocks follow the language's own line discipline.

## Probe before writing

- Read the precedent file before porting or drafting against a convention: the Tweaks source for ported features, containers.js for data-fetch patterns (chrome://userscripts/content/baycat/), the loader for suite wiring. In-suite conventions are precedent files — read them, do not recall them.
- Diagnose from disk, not from theory. Before theorising about the owner's environment (deployment, profile state, installer behaviour), read what is on disk. The owner copies files MANUALLY into the profile while building; do not assume installer runs, and do not blame deployment before ruling out the delivered code.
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
- Claims the changelog makes must stay true. When later work proves an earlier claim wrong, AMEND the entry and record the correction — never leave a false statement standing.
- Recurring failure family, permanent record: delivering unverified blocks, reading a remote copy as truth, pasted-but-withdrawn residue, mid-block interruptions, in-suite conventions recalled instead of read. Before any delivery: re-read the finished block against disk or search-verify it landed; checking that anchor sites exist is not checking the delivery.

## Style (unchanged, binding)

- Native components, design-system variables, no inline CSS. XUL attribute discipline: setAttribute(x, "true") / removeAttribute; for type=radio menuitems checked="false" is unreliable — sync by attribute PRESENCE.
- Fix/replacement posture: complete stateless store-keyed re-attachments over object-identity gates; browser construction changes for chrome-kind panels must never reintroduce type="content" (v0.7.2 docshell lesson).

## Working relationship

- The owner verifies everything live; report nothing as working until they have. Surface design rulings as questions before building; scope is the owner's call, stated options first. When the owner corrects you, fix the CLASS of error (read the precedent), not just the instance.
