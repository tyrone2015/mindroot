# Releasing Mindroot

Two GitHub Actions workflows live in `.github/workflows/`:

| Workflow | Runs when | Does |
|---|---|---|
| `ci.yml` | every push to `main` and every pull request | type-check, frontend tests (real git), the git-contract check, Rust tests, web build |
| `release.yml` | you push a tag like `v0.3.1` (or run it by hand) | builds installers for macOS (Apple Silicon + Intel), Windows and Linux and publishes them to a GitHub release |

> On a fork, GitHub disables Actions until you open the **Actions** tab once and press **I understand my workflows, go ahead and enable them**. After that, pushing a tag starts the release automatically; the **Run workflow** button also works before that.

## Security of the workflows

- Every third-party action is pinned to a full commit SHA (the version is in the comment next to it), so a moved tag cannot change what runs with your token or signing secrets.
- Dependabot (`.github/dependabot.yml`) opens a pull request weekly when a pinned action has a new release. CI runs on it before you merge.
- Jobs get only the permissions they need: CI and the version check are read-only; only the release and build jobs can write to the release. Signing secrets are passed only to the one step that uses them, and checkouts do not keep the token.
- The `release` job creates the release (title and notes from `CHANGELOG.md`) before any build starts. The four builds run in parallel and would otherwise each try to create it: the first wins and the others fail with `already_exists` before uploading their installers. The build jobs only upload assets and update the shared update manifest.
- When you add a new action, pin it the same way: `gh api repos/OWNER/REPO/git/ref/tags/TAG` gives the SHA (for an annotated tag, follow it with `git/tags/<sha>`).

## Make a release

1. Add a section for the version to `CHANGELOG.md` (`## [0.3.3] - YYYY-MM-DD`). The release workflow reads it as the release body and the in-app update notes, and stops if the section is missing.
2. Bump the version and push the tag:

```bash
node scripts/version.mjs set 0.3.3                       # writes the version into the 3 files
cargo check --manifest-path src-tauri/Cargo.toml          # refreshes Cargo.lock
git commit -am "Release 0.3.3"
git tag v0.3.3
git push origin main v0.3.3
```

3. The workflow first checks that the tag equals the version in `package.json`, `src-tauri/tauri.conf.json` and `src-tauri/Cargo.toml`, and that `CHANGELOG.md` has this version. If not, it stops and tells you which file is wrong (`node scripts/version.mjs` shows all three; `node scripts/changelog.mjs v0.3.3` shows the notes it found).
4. Four builds run in parallel (about 10 to 15 minutes in total).
5. Open the repository's **Releases** page. The published release has these files:
   - macOS: `Mindroot_<version>_aarch64.dmg`, `Mindroot_<version>_x64.dmg` and the updater bundles
   - Windows: `Mindroot_<version>_x64-setup.exe` and a `.msi`
   - Linux: `.deb`, `.rpm` and `.AppImage`
   - updater metadata: `latest.json` and the `.sig` files

To rebuild an existing tag, open **Actions → Release → Run workflow** and enter the tag.

The repository can stay private for manual downloads. Installers are then visible only to people with access to the repository. The in-app updater needs public files, though; see the section below.

## Installing an unsigned build

Without signing secrets, the installers are not code-signed. Your own machine is fine. On other machines:

- **macOS:** the system may say the app is damaged or from an unidentified developer. Move it to Applications, then run
  `xattr -dr com.apple.quarantine /Applications/Mindroot.app`
  or right-click the app, choose **Open**, and confirm.
- **Windows:** SmartScreen shows "Windows protected your PC". Choose **More info → Run anyway**.
- **Linux:** `chmod +x Mindroot_*.AppImage` and run it, or install the `.deb` / `.rpm`.

## Turn on signing (optional, later)

Add these as repository secrets (**Settings → Secrets and variables → Actions**). The workflow already reads them; empty means unsigned.

| Secret | Value |
|---|---|
| `APPLE_CERTIFICATE` | Your "Developer ID Application" certificate as a base64 `.p12` |
| `APPLE_CERTIFICATE_PASSWORD` | The password of that `.p12` |
| `APPLE_SIGNING_IDENTITY` | For example `Developer ID Application: Your Name (TEAMID)` |
| `APPLE_ID`, `APPLE_PASSWORD`, `APPLE_TEAM_ID` | For notarization (an app-specific password) |

This needs a paid Apple Developer account. Windows signing needs a code-signing certificate and a small change to `tauri.conf.json`; see the [Tauri signing guide](https://tauri.app/distribute/sign/windows/).

## When CI fails

- **"Git call contract is up to date" fails:** the sync engine now makes a git call it did not make before. Run `pnpm test`, check that `src-tauri/tests/fixtures/git-calls.json` changed as you expect, make sure the Rust allow-list in `src-tauri/src/git.rs` accepts the new call, and commit the file.
- **Lockfile errors:** run `pnpm install` locally and commit `pnpm-lock.yaml`.
- **A package install step fails or stops at its time limit** ("Install Linux libraries for Tauri", "Install the browser for the tests"): the system package mirror of the runner did not answer. The steps retry and each job has a time limit. Run the job again: `gh run rerun <id> --failed`.
- **`Validation Failed: {"resource":"Release","code":"already_exists","field":"tag_name"}`** in one of the build jobs: it tried to create a release that another build job had just created, and stopped before uploading its installers. The `release` job now creates the release first, so this only happens on older tags; re-run the failed job, it finds the release and uploads to it.
- **The release body and the update notes are empty** after a Windows build: the "Read release notes from CHANGELOG.md" step wrote a bash heredoc, which PowerShell does not understand. The step now sets `shell: bash`. Repair an affected release by re-running one of the Linux or macOS jobs, or with `gh release edit vX.Y.Z --notes-file notes.md`.

## Automatic updates (signed)

Installed apps check for new versions and install them after a signature check. The release workflow builds the update files and passes the signing key to every platform; the app trusts only files signed with the private key. `bundle.createUpdaterArtifacts` is on in `src-tauri/tauri.conf.json`.

How it works:

1. `src-tauri/tauri.conf.json` holds the **public** key (`plugins.updater.pubkey`) and the address of `latest.json` (`plugins.updater.endpoints`): `https://github.com/<owner>/<repo>/releases/latest/download/latest.json`.
2. The release workflow signs each update bundle with the **private** key (`TAURI_SIGNING_PRIVATE_KEY` and `TAURI_SIGNING_PRIVATE_KEY_PASSWORD`) and attaches the `.sig` files and `latest.json` to the release. The `notes` field of `latest.json` is the matching section of `CHANGELOG.md`.
3. Releases publish directly, so `releases/latest/download/latest.json` points at the new version as soon as the release finishes. Installed apps see the new version and its notes under **Settings → Updates**.

In this fork the key pair is generated and the two repository secrets are set. Keep the private key file and its password backed up: if either is lost, installed apps cannot be updated and you must ship a new build with a new public key by hand.

One-time setup (if you make a new fork or rotate the key):

| Step | What to do |
|---|---|
| Private key | Add the content of the private key file as the repository secret `TAURI_SIGNING_PRIVATE_KEY` |
| Password | Add its password as the repository secret `TAURI_SIGNING_PRIVATE_KEY_PASSWORD` |
| Backup | Keep the key file and password in a safe place |

To make your own key pair: `pnpm tauri signer generate -w ~/.tauri/mindroot-updater.key`, then put the new **public** key (the `.key.pub` file) into `plugins.updater.pubkey` in `tauri.conf.json`. Do this before the first signed release: a changed key cannot update apps that already have the old one. Apps built with an older key must install the new build manually once.

### Changelog and in-app release notes

`CHANGELOG.md` is the update list for this repository. Add a section for the new version before pushing the tag. `node scripts/changelog.mjs <tag>` extracts it; the release workflow fails when the section is missing, puts it in the GitHub release body, and `latest.json` carries the same text as `notes`. The desktop app shows those notes in **Settings → Updates** when a version is available.

### The repository must be public (or the files hosted elsewhere)

The updater downloads `latest.json` and the installers **without a login**. GitHub does not allow that for a **private** repository: the address answers "not found", and the app shows "Could not find update information". Choose one:

- Make the repository public.
- Publish releases from a separate **public** repository (for example `mindroot-releases`) and point `endpoints` there.
- Host `latest.json` and the installers on your own server and put its address in `endpoints`.

Until one of these is done, update checks fail with a plain message and nothing else is affected. People can still install new versions by hand from the release page.
