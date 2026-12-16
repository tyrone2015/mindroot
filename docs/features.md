# Feature guide

How to use the features added after the first release. Everything works in the desktop app. In the browser build the parts that need files or the system (Git history, attachments on disk, quick capture, installing plugins, updates) are marked.

## First use and help

| Feature | How |
|---|---|
| **Quick tour** | The first map you open shows a short tour: add an idea (`Tab`), add the next one (`Enter`), open the command palette (`⌘K`). Each step moves on when you do it. The ✕ button skips it. To see it again: ⌘K → "Show the quick tour". On a phone, the tour uses the **Child** and **Sibling** buttons. |
| **Shortcut list** | Press `?` on the map. Or press ⌘K and type `?`, `help` or `shortcut`. |
| **Download the desktop app** (web version) | The **Download** button on the maps page, or ⌘K → "Download the desktop app". The dialog offers the installer for your system (macOS Apple Silicon or Intel, Windows, Linux), lists the other files, and shows the install steps for an unsigned app. It asks GitHub for the newest release; if GitHub does not answer, it uses the version of the web build. A phone or a tablet does not show the button. |

## Structure

| Feature | How |
|---|---|
| **Tags** | Select an idea, add tags in the side panel. The `#` button in the header filters the map: matching ideas stay, their parents fade a little, everything else dims. |
| **Labelled links** | Link two ideas (⌘K → "Link to another node…"). Double-click the line to give it a label. In the panel: arrow (→ ↔ none) and line style. |
| **Groups** | Select sibling ideas, ⌘K → "Group selected siblings". A dashed boundary surrounds them and their branches. |
| **Summary bracket** | Select two or more neighbouring siblings, ⌘K → "Add summary bracket". Edit its label in the panel. With the AI assistant set up, ⌘K → "AI: Summarize into a summary node" writes the label for you. A bracket hangs on one side of the ideas it covers, so the two-sided "Mind map" layout and the "Radial" layout refuse it with a message saying which layout to use (Right tree, Left tree or an org chart) — nothing is created or sent. |
| **Floating ideas** | Double-click empty canvas. `Shift`+double-click makes a sticky note. Drag a floating branch onto an idea to attach it. "Make selection a floating branch" detaches one. |
| **Notes** | Tick "Markdown" above the notes to write headings, lists, code (highlighted) and `$math$`. Preview is sanitized, so notes cannot run scripts. Rest the pointer on a node that has notes and they show in a card next to it (Markdown rendered, scrollable, selectable); nodes without notes show nothing. |
| **Files** | "Files" in the panel: up to 25 MB each, stored in the vault by content and synced with it. Safe types (documents, images, audio, video) open with your default app; other types are only shown in the file manager. |
| **Tasks** | "Track as task" and a due date. The **Tasks** page (maps page, left list) shows every task from every map: overdue, today, next 7 days, later, no date, done. Tick one there and the map changes. |
| **Progress ring** | On a leaf, set 25 %, 50 %, 75 %, 100 % or none in Task → **Progress**, or click the badge on the node to go one step further (25 → 50 → 75 → 100 → none). ⌘K → "Task: Cycle task progress" (or the `progress` command) moves every selected leaf one step. A parent's percentage is calculated automatically from its children (the average of the children that have a percentage; a child without one is skipped). If no child has a percentage, the parent shows no ring at all. The value is stored in the map file and syncs like any other field. |
| **Task status** | Each tracked task carries a status label that follows its percentage: **Not started** (no progress), **In progress** (25 / 50 / 75 %), **Done** (100 %). It appears next to the ring on the node, in Task → **Task status**, and as a chip in the Tasks page (with the percentage). This label is off by default; turn it on in **Settings → Task labels → Show task status labels**. Ticking Done sets 100 %; setting 100 % ticks Done. |
| **Language** | Settings → General → **Language**: English or 简体中文. On first start the app uses the system language; the choice is saved in the browser/app storage. All menus, panels and messages change at once. |
| **Map links** | "Map link" in the panel links an idea to another map or to one idea in it. Click the arrow badge to follow it. "Linked from" shows what links here. Links use map ids, so renaming a map does not break them and they sync. |

## Views

| Feature | How |
|---|---|
| **Focus** | Select a branch, `⌘.`. Only it is shown, with a breadcrumb. `Esc` leaves. Edits still change the real map. |
| **Outline** | `⌘⇧O`. Type to edit, `Enter` new idea, `Tab`/`⇧Tab` indent, `⌥↑/↓` move, `Backspace` on an empty leaf deletes. It stays in step with the map and handles thousands of ideas. |
| **Presentation** | `F5` shows one idea at a time, `⇧F5` one branch at a time. Arrows, `Space`, `Esc`, `F` for full screen. |
| **Compare** | ⌘K → "Compare with another map…". Two panes with synced pan and zoom. Added, removed, changed and moved ideas are outlined. |
| **Map customisation** | Side panel → Map: eight own colours, font, direction (right to left mirrors the whole layout). |
| **AI edit chat** | Open the side panel (`⌘I`) → **AI edit** next to Node and Map. Describe how to change the map; the AI applies its answer directly as one undo step. Each answer has **Undo** and **Regenerate** (Regenerate replaces the latest answer's edit instead of stacking on it). The conversation stays per map for the session. Needs a key in Settings → AI; the current map text (up to 180 ideas) and your messages are sent to that service. |

## Library

| Feature | How |
|---|---|
| **Templates** | ⌘K → "Save this map as a template". Your templates show first on the maps page and sync with the vault. |
| **Quick capture** (desktop) | Settings → General → Quick capture. Default shortcut `Alt+Shift+Space` works anywhere. Type, `Enter`. The thought is added to the map named "Inbox" (made on first use; change the name in Settings). |
| **Cloud sync** | Settings → Cloud sync. Sign in with an email link or a passkey and the same maps are on every device, also offline: changes merge when you reconnect. Free plan and paid plan. The server can read the maps. [sync-cloud.md](sync-cloud.md) |
| **History** (desktop, needs Git sync) | ⌘K → "History of this map…". See [sync.md](sync.md#map-history). |
| **Save where you like** (desktop) | The map always lives in the vault and autosaves there, so sync and the maps page stay up to date. `⌘S` also writes a full-fidelity `.mindroot.json` copy (the "Mindroot file" export, re-importable): the first time it opens the save dialog and asks for a location, and it remembers that file for the session so the next `⌘S` writes there again. `⌘⇧S` (⌘K → "Save a copy…") asks for a location every time. A cancelled dialog writes nothing; the message after saving shows the file name. In the web version `⌘S` keeps its quick save and `⌘⇧S` downloads the copy. |

## Import and export

Import accepts `.json`, Markdown, `.mm` (FreeMind/Freeplane), `.opml`, `.xmind`, `.canvas` (Obsidian) and anything a plugin adds. In an Obsidian canvas the arrows give the tree; an arrow that would give a card a second parent or close a loop becomes a cross-link. An XMind/Task-progress marker (`task-quarter`, `task-half`, `task-3quar`, `task-done`) becomes the node's progress ring (25 / 50 / 75 / 100 %); other XMind steps are left alone.

Export adds **OPML**, **XMind** (task progress becomes XMind's own task markers), a **web page** (one file: pan, zoom, fold, notes and links; no internet needed) and **PDF (vector)**.

**PDF note.** A PDF viewer's built-in fonts cannot draw Persian, Arabic, CJK or emoji. For a map that contains such text, "PDF (vector)" uses the image-based PDF instead (the picture is drawn by the browser engine, which can shape those scripts). Use "PDF (image)" to choose that yourself.

## Known limits

- In the mind-map layout, siblings on opposite sides of the central idea share one boundary box when you group them.
- Floating ideas are not part of presentations and are not laid out against the main map, so they can overlap it.
- The web-page export folds branches in place (no re-layout), and shows notes as plain text.
