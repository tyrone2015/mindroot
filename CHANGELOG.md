# Changelog

Changes in this fork after upstream [falhad/mindroot](https://github.com/falhad/mindroot) `eaed20a`.

Each release section is used as the GitHub release body and as the `notes` field in the signed
updater manifest (`latest.json`), so users see the same notes under **Settings → Updates**.
Add a section here before pushing a release tag; the release workflow stops if the section is missing.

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
