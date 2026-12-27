# Baycat Roadmap

Candidate features, in no particular order. Each is a sketch of intent, not a spec.

- **Create new workspace from tab** — adds a "Create Workspace with Tab" item to the tab context menu. It opens the normal new-workspace dialog; when the dialog is completed, the tab you right-clicked is moved into the new workspace rather than copied. Cancelling the dialog leaves the tab where it is. Carries over whatever the existing Move to Workspace and workspace-pins handling already does for the tab's pinned state.

- **Create new web panel from tab** — adds a "Create New Web Panel from Tab" item to the tab context menu.

- **Split-view keyboard shortcuts** — keyboard shortcuts to split the current tab with the next or previous tab, and to fold the next tab into the current split view. Uses the same path the tab context menu's "Move Tab to New Split View" item uses.

- **Per-panel zoom** — remembers a zoom level per side panel, so a panel that was zoomed stays at that zoom when reopened, and other panels keep their own. A "Reset Zoom" item in the panel context menu clears a panel's recorded zoom and returns it to the default.

- **Saved sessions** — save the current window's tabs as a named session and restore it later. A small, capped list of saved sets (URLs and titles), separate from the workspace backup.

- **Quick Feeds** — a feed reader panel. Subscribe to RSS/Atom feeds, list them in a side panel, and read them in a reader view.
