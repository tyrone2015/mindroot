# Changelog

Changes in this fork after upstream [falhad/mindroot](https://github.com/falhad/mindroot) `eaed20a`.

Each release section is used as the GitHub release body and as the `notes` field in the signed
updater manifest (`latest.json`), so users see the same notes under **Settings → Updates**.
Add a section here before pushing a release tag; the release workflow stops if the section is missing.

## [0.3.4] - 2026-12-16

### Added

- **Save where you like.** On the desktop, `⌘S` now also writes a full-fidelity `.mindroot.json`
  copy (the "Mindroot file" export, re-importable) to a file you pick: the first save of a map
  opens the native save dialog, and the app remembers that file for the session so the next `⌘S`
  writes there without asking. `⌘⇧S` (⌘K → "Save a copy…") asks for a location every time. The map
  still autosaves into the vault, so cancelling the dialog loses nothing; the backend keeps the
  chosen path and hands the web view single-use write grants only. In the web version `⌘S` keeps
  its quick save and `⌘⇧S` downloads the copy.
- **Notes on hover.** Resting the pointer on a node that has notes shows them in a card next to
  the node (Markdown rendered, scrollable and selectable). Nodes without notes show nothing; the
  card follows the node while panning and zooming, and the small notes badge no longer pops a
  second native tooltip.
- **AI summary of a selection.** `AI: Summarize this branch into notes` now takes every selected
  idea (shift-click / shift-drag): one answer covers all their branches, the notes on those ideas
  are sent with their text and belong to what is summarized, and the result lands in the notes of
  the last selected idea as a single undo step. Selecting one idea works as before.
- **AI summary node.** New command `AI: Summarize into a summary node`: select neighbouring ideas
  and a bracket (summary node) with a short label written by the model appears over them, like the
  Arrange → Bracket command but with the words filled in. One undo step removes it.
- **Summary brackets need a side to hang on.** A bracket covers neighbouring siblings on one side
  of the map, so a bracket is no longer made where the layout leaves it no side: the two-sided
  Mind map layout splits the children of the centre, and the Radial layout has no sides. The
  command palette, the Bracket button in the side panel and the AI command all refuse with a
  message that names the layout that works (Right tree, Left tree, an org chart); nothing is
  created and the AI sends no request. Switching to such a layout afterwards says that an existing
  bracket will wrap the middle of the map.

## [0.3.3] - 2026-12-16

### Added

- Signed automatic updates from this fork's GitHub Releases. Every release now includes the Tauri
  updater bundles, their `.sig` files and `latest.json`; the desktop app checks
  `releases/latest/download/latest.json` and verifies the signature before installing.
- `CHANGELOG.md` as the fork's update list, plus `scripts/changelog.mjs` to extract a version's
  release notes for the release body and `latest.json` notes.

### Fixed

- "Check for updates" no longer fails with missing update information after a release is published.
  Earlier releases had no `latest.json` because updater artifacts were disabled.

### Upgrade note

- `0.3.2` and earlier builds use the old updater public key. Install `0.3.3` manually once; updates
  after that are checked and installed by the app.

## [0.3.2] - 2026-12-15

### Added

- **AI edit chat**: a new **AI edit** tab next to **Node** and **Map** in the side panel. Describe a
  change in natural language and the AI applies it directly to the open map as one undo step.
  Answers show a change summary with **Undo** and **Regenerate**; regenerating replaces the latest
  edit instead of stacking it. History is kept per map for the session and the existing AI model
  and API key settings are reused.
- Demo GIF and usage/privacy docs for AI edit chat, plus a README section comparing this fork with
  upstream.

### Changed

- The AI edit context is bounded to 180 ideas, 16 earlier turns and 40 operations per answer; map
  text and notes are sent as data, not as instructions.

## [0.3.1] - 2026-12-15

### Added

- Optional task status labels (`Not started`, `In progress`, `Done`). They are off by default and
  can be enabled in Settings → Task labels.
- A parent's progress percentage is rolled up automatically from its children's progress values.

### Changed

- Release documentation notes how to enable Actions on a fork and that unsigned releases publish
  directly.

## [0.3.0] - 2026-12-15

### Added

- Initial fork release on top of upstream `eaed20a`: Simplified Chinese UI, task progress ring,
  XMind task-marker import/export, security hardening and a fork release workflow.
