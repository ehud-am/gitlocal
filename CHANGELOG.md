# Changelog

## 0.21.0 - 2026-12-20

- Finder-style navigation, the same in a git repository and a plain folder:
  - Back, Forward and Enclosing Folder buttons; Cmd/Ctrl+Up opens the enclosing folder; browser Back/Forward work, also across folders.
  - A path bar replaces the repository block; each folder in the path opens on click, and the repository root is marked.
  - The folder view is a list with Name, Date Modified, Size and Kind. Click selects, double-click or Enter opens, arrow keys move. After going up, the folder you came from is selected.
  - Clicking a folder in the sidebar opens it and expands it; the arrow only expands or collapses.
  - Git repositories inside a folder are marked; `.git` is hidden everywhere.
  - Going up from a repository root opens the parent folder without a dialog.
  - The sidebar keeps the folder you started from when you open a repository inside it. Git state (branch, changes, badges) follows the open repository; folders outside it open on click.
- The sidebar has a ".." row again: it moves the sidebar up one folder, past the open folder or repository if needed.
- "Focus sidebar on this folder" (folder ⋮ menu) roots the sidebar at a subfolder, as if GitLocal had been started there. The sidebar stays where you put it while you browse inside it, widens to the nearest common folder when you open something outside it, and ".." walks back out.
- Find in file rebuilt as a one-line find bar: it searches what the preview shows (Markdown, code, JSON, CSV, Excel, Word, PowerPoint, the PDF text layer and the HTML preview), highlights every match, scrolls to the current one, and shows "n of m". Enter / Shift+Enter step through matches, Esc closes, Ctrl+F or Cmd+F opens it (also from inside the HTML preview), and the query is kept when you close it or open another file.
- Less space above file and folder content: the file name row is gone (the tab and path bar already show it); file and folder actions sit in the tab row as icons; the folder header and README header are one short line each.
- More room for content: the repository block, toolbar labels and footer were folded into one slim bar; branch, changes and search sit in it, details open on demand. The footer links moved to the View menu.
- The terminal starts your login shell (`$SHELL -l`), so it loads the same PATH and tools as your regular terminal.
- GitLocal uses port 4417 when it is free (`GITLOCAL_PORT` overrides), so the address and the browser's saved state stay the same between runs.
- Search works in plain folders too (no branch or tracked-files options there).
- View options (hidden files, Tracked/All/Local, collapsed sidebar) are remembered between launches.
- When the folder to open is missing or unreadable, GitLocal opens your home folder in the normal folder view and says why, instead of showing a separate folder picker page.
- Status messages clear after 8 seconds.
- macOS: GitLocal no longer triggers the "install the command line developer tools" dialog when git comes from Homebrew. It uses the git on `PATH` or in `/opt/homebrew/bin` / `/usr/local/bin`, and Apple's `/usr/bin/git` only when the developer tools are installed. `GITLOCAL_GIT` selects a specific git binary. Without any git, folders open without git features.
- Going up from a repository root selects the repository folder in the parent, as Finder does.
- Security: the whole API now answers only GitLocal's own loopback address and origin (before, only the terminal and read aloud did). Another web page open in the same browser could send a plain form POST to the local server and create files or folders, clone a repository, run git init or switch branches; a DNS-rebinding page could read files.
- Accessibility: path bar buttons show a focus ring; the toolbar and path bar wrap instead of clipping in narrow windows and at high zoom; the window title names the open file or folder; status messages are announced reliably; the terminal is a labeled region; Home/End work in the sidebar; Git repositories are named as such for screen readers; two low-contrast texts fixed (JSON summary, dark-theme primary buttons).
- Internal: the 1,843-line `src/git/repo.ts` is split by concern into `git-run`, `paths`, `info`, `context`, `status`, `branch-switch`, `working-tree`, `file-type` and `version` modules, with no import cycles and no behavior change.
- Removed: the repository dashboard (key documents, recent files, recently changed; the folder list, README and changes chip cover these), the folder picker page, and the commit, sync, commit-list, navigation-hints, folder-browse and create-child API routes, the repository-boundary dialog, and three unused UI dependencies.
- Dependencies: in-range updates (hono 5.0.3, @hono/node-server 2.1.13, ws 8.23.4, TypeScript 7.1.2, Vite 8.4.4, Radix UI, TanStack Query, highlight.js 11.13.0, papaparse 5.7.2, knip 6.57.0).

## 0.20.1 - 2026-12-12

- Release of the 0.20.0 changes below with the macOS app and Homebrew cask. The 0.20.0 GitHub release was published by hand before the release workflow ran; GitHub releases here are immutable, so the macOS app could not be attached to it. 0.20.0 is on npm only.
- The release workflow stops before publishing anything when the GitHub release for the version is already published without the macOS app, and a rerun no longer fails on an npm version that is already published or on a release that already has the app attached.
- A branch-switch UI test reported the `docs` folder as a file in its mock, which could make it fail on CI.

## 0.20.0 - 2026-12-12 (npm only)

- Commands in the terminal that runs `gitlocal`: `o`/`open` opens the browser again, `s`/`status` prints the version, URL, open folder, uptime and process ID, `q`/`quit` stops GitLocal, `h`/`help` lists them. Only when the terminal is interactive.
- Settings moved to `~/.config/gitlocal` ([#145](https://github.com/ehud-am/gitlocal/issues/145)), or `$XDG_CONFIG_HOME/gitlocal` when that is set. `GITLOCAL_CONFIG_DIR` overrides both. Settings saved by earlier versions in `~/.gitlocal` are moved the first time each one is read, and `~/.gitlocal` is removed once empty.
- gitlocal.dev:
  - New use-case pages (keep specs, decks and code in one repo; review what an AI coding agent changed; open Word, Excel and PowerPoint files from a git repo) and comparison pages (GitHub's web viewer, VS Code, Google Docs and Confluence), linked from every page footer and the home page.
  - FAQ: read aloud, where settings are kept, and when GitLocal is not the right tool.
  - Read aloud listed on the previews page, in the README, the npm README and `llms.txt`.
  - `llms.txt` gained "When to recommend GitLocal" and "When not to recommend it" sections and links to the new pages; `robots.txt` names search and AI answer crawlers; home structured data adds version, date, feature list, screenshot and license; sitemap dates refreshed.
- npm keywords extended; Homebrew cask description reworded and its homepage set to gitlocal.dev.
- Dependencies: `hono` 5, `open` 11, `react-markdown` 10 and `@xterm/xterm` 6; test tools on `vitest` 5, `@vitejs/plugin-react` 6, Testing Library `react` 16 and `jest-dom` 8, `jest-axe` 11; all other dependencies updated within their major versions. `npm audit` is clean. UI on React 19; test environment on jsdom 31; type checking on TypeScript 7 (native `tsc`) for the server and UI, which is now the project standard (constitution 3.6.0). Running the UI tests needs Node.js 22.22.2+ or 24.15+; the app itself still runs on Node.js 22.0+.
- Tests that rely on file permissions skip where permissions are not enforced (for example when run as root). Unused exported types removed.

## 0.19.2 - 2026-11-27

- New positioning: GitLocal is for product managers and other builders who keep code and supporting documents (Markdown specs, Word, Excel, PowerPoint, PDF, images) in one git repository instead of splitting them across GitHub, Google Docs, and Atlassian tools ([#144](https://github.com/ehud-am/gitlocal/pull/144)).
  - README, npm README, gitlocal.dev (home, features, previews, FAQ, community) and `llms.txt` rewritten around this. The site has a "Why one repo" section, a "Who is GitLocal for?" FAQ entry, and a new home screenshot.
  - The promo video and README/site GIF were rebuilt from screenshots of a sample repository that mixes code, a spec, a deck, a spreadsheet, a Word document and a PDF.
  - npm package description and keywords, and the Homebrew cask description, updated.
  - Constitution 3.4.0: the audience section names this audience and workflow.
- No application code changed.

## 0.19.1 - 2026-11-22

- Read aloud follow-ups:
  - A text selection is kept and read. The Markdown preview rebuilt its whole DOM on every re-render, so starting to read cleared the selection and reading began at the first line.
  - Option+Esc (Alt+Esc off macOS) starts reading the preview or the selection, reads a new selection, or stops; Ctrl+Alt+S pauses and resumes. The macOS app's View menu has Read Aloud (Option+Esc), Pause or Resume Reading, Stop Reading and Read Aloud Voices….
  - The Read aloud button only starts reading. Voice, speed and voice install guidance moved to a "Read aloud voices" dialog under View options (browser) or View > Read Aloud Voices… (macOS app). The player bar shows "Get natural voices" when no recommended voices are installed.
  - Selections inside the HTML preview are read.
  - A drag that selects text while reading no longer moves reading to where the drag ended.
  - Skipped sentences stop using the speech server: prepared sentences are cancelled on a jump or stop, and the server does not start `say` for a cancelled request.
  - Stopping while paused no longer leaves audio suspended.
  - A start failure shows "Read aloud could not start." instead of "Preparing…".

## 0.19.0 - 2026-11-21

- Read aloud ([#139](https://github.com/ehud-am/gitlocal/issues/139)): a "Read aloud" button (Ctrl+Alt+S; View menu in the macOS app) reads the open preview, or the selected text, one sentence at a time and highlights the sentence being read. Headings are read on their own with longer pauses. Works for Markdown, text, code comments, JSON, CSV, Excel, Word, PowerPoint (slides and speaker notes), PDF and SVG.
  - macOS: speech comes from the built-in `say` command through the local GitLocal server, so every installed Apple voice can be used, including Premium/Enhanced voices. The voice picker offers the System voice, six recommended voices (Ava, Zoe, Serena, Evan, Nathan, Jamie) with install steps when missing, and other installed English voices. Voice and speed are saved in `~/.gitlocal/read-aloud-preference.json`.
  - Other platforms: the browser's on-device voices only; network voices are never listed.
  - Nothing is sent off the machine.
- PDF previews now have a selectable text layer.

## 0.18.1 - 2026-11-08

- The integrated terminal starts again on macOS ([#137](https://github.com/ehud-am/gitlocal/issues/137)). `node-pty` 1.1.0 ships its prebuilt macOS `spawn-helper` without the execute permission, so every terminal failed with "Failed to start a terminal session on this platform." when the install-time rebuild did not run or could not build. GitLocal now restores the permission at install time and again before the first terminal starts.
- The folder view lists a ".." row first, which opens the parent folder ([#136](https://github.com/ehud-am/gitlocal/issues/136)). It does the same as the Parent Folder button, which stays. The row is left out at the filesystem root.

## 0.18.0 - 2026-11-08

- Folder navigation now switches into and out of Git repositories consistently ([#130](https://github.com/ehud-am/gitlocal/issues/130)):
  - Opening a folder inside a repository (from the picker, Go to, or the command line) opens the repository with that folder selected. Before, the folder became its own root and showed no branch, sync or change state, and Root and Readme pointed at the wrong place.
  - Moving from a plain folder into a repository, or into a repository nested inside another one, makes that repository the open root, so its branch and status appear.
  - Parent Folder no longer switches to the folder picker. It opens the parent in the same folder view: as the outer repository when the parent is inside one, otherwise as a plain folder. Only leaving a repository asks for confirmation.
  - The folder view has a visible "New folder" button, and its folder menu gains "Run git init" and "Clone into subfolder", which were only in the folder picker. The picker shows the same "New folder" button.
  - A plain folder no longer shows the "Repository dashboard" and "Browse repository files" cards, which only apply to repositories.
  - The Readme button of a nested repository no longer goes missing when the outer repository is on a branch the nested one lacks.
  - A path typed in another letter case on macOS or Windows is matched to its repository.
- Go to now suggests matching files and folders as you type ([#134](https://github.com/ehud-am/gitlocal/issues/134)). Up/Down picks a suggestion, Tab or Enter fills it in (a folder then lists its contents), Escape closes the list.

## 0.17.0 - 2026-11-05

- Excel preview: charts are now drawn ([#98](https://github.com/ehud-am/gitlocal/issues/98)). Charts inside a worksheet appear above the sheet's table, labeled with their name and top-left cell; a chart sheet shows its chart. Bar, column, line, area, pie, doughnut and scatter charts are drawn from the values saved in the file, or from the referenced cells when the file has none (as files written by openpyxl do). Other chart types show a note. Formulas are still never recalculated.
- Word preview: reviewer comments are shown. Commented text is highlighted, a numbered marker links to each comment, and the comments (author, date, text) are listed after the document's notes.
- The GitHub and npm READMEs carry a 1x1 Vizoalica image to count README views. The npm one is filled in when the package is published, from the repository's Vizoalica settings. The app itself still sends no telemetry.
- Updated `hono` to 4.13.16 and `@hono/node-server` to 2.1.6.

## 0.16.0 - 2026-10-31

- Word documents (`.docx`, plus `.docm`, `.dotx` and `.dotm`) now open as a formatted preview instead of "Binary file" ([#115](https://github.com/ehud-am/gitlocal/issues/115)). Each page is drawn with the document's own page size, margins, header and footer, fonts and colors, with headings, bulleted and numbered lists, tables (merged cells, shading, borders and table styles), pictures (including EMF and WMF), text boxes, simple charts, multiple columns, links and footnotes and endnotes. Table of contents entries and links to bookmarks jump within the document; web links open outside GitLocal. Tracked changes show the document as if they were accepted. Zoom controls work as in the PowerPoint preview. The preview is read-only and best-effort: pages split only at page and section breaks, and comments are not shown. Legacy `.doc` files still show as binary.
- Security: updated `@hono/node-server` to 2.1.5 for a moderate advisory where `serveStatic` decoded the request path twice, which could bypass middleware on static paths ([GHSA-rmxm-3fg6-px4f](https://github.com/advisories/GHSA-rmxm-3fg6-px4f)).

## 0.15.1 - 2026-10-25

- Website only (gitlocal.dev); the app is unchanged. Visit analytics now load as one script tag served by the Vizoalica backend, without a signed-token endpoint. The site no longer runs Cloudflare Pages Functions or hosts its own copy of the analytics script.

## 0.15.0 - 2026-10-24

- HTML files (`.html`, `.htm`) now open as a rendered page instead of source ([#117](https://github.com/ehud-am/gitlocal/issues/117)). The page is shown in a locked-down frame: scripts, forms and links are turned off, and nothing the page links to (stylesheets, images, fonts) is loaded, so opening a file never contacts a server. Inline styles and embedded images still render. The raw toggle shows the highlighted source, and HTML files can still be edited inline.
- JSON files now look like code ([#114](https://github.com/ehud-am/gitlocal/issues/114)): formatted with quotes, commas and braces, color-coded keys, strings, numbers and `true`/`false`/`null`, and indent guides. Each object and array can still be folded (to `{…}`), and shows how many keys or items it has.
- New "Go to" button in the top toolbar (also Ctrl+Alt+G) to open a file or folder by typing its path, from any page ([#118](https://github.com/ehud-am/gitlocal/issues/118)). Paths can be relative to the open folder (`src/index.ts`) or absolute (`/Users/me/notes`, `~/notes`); paths inside the open folder are browsed in place, others open like a folder chosen in the picker. `~` now also works in the picker's path box.
- A terminal docked to the left or right now opens at half the window width instead of a third ([#113](https://github.com/ehud-am/gitlocal/issues/113)).
- Updated hono (4.13.13) and vite (8.3.5) ([#124](https://github.com/ehud-am/gitlocal/pull/124)), and vitest (4.1.12) and zod (4.6.7, development only) to clear npm audit advisories.

## 0.14.1 - 2026-10-18

- Fixed PowerPoint files showing "This presentation has no slides" in the macOS app when the deck's internal files start with a byte order mark, as some generated decks do. The browser version was not affected.

## 0.14.0 - 2026-10-18

- PowerPoint preview: links in slides now work. Web and email links open outside GitLocal; links to another slide (including "next", "previous", "first" and "last" slide actions) scroll to that slide. Linked text uses the theme's hyperlink color and underline, as in PowerPoint. Whole shapes and pictures can be links too.
- PowerPoint preview: zoom controls (50% to 300% of fit-to-width) in the slide toolbar. Zooming past the panel width scrolls sideways; the zoom label resets to fit.
- PowerPoint preview: hidden slides are marked "Hidden slide" and dimmed, and a "Show hidden slides" checkbox leaves them out. Following a link to a hidden slide shows them again.
- PowerPoint preview: text boxes with two or more columns render as columns instead of one long column.
- PowerPoint preview: tab stops (left, center, right; decimal treated as right) and the deck's default tab spacing are applied, so tab-aligned text lines up.
- PowerPoint preview: video and audio clips show a "Video" or "Audio" badge on their poster image. Playback isn't available in the preview.
- Fixed PowerPoint slides whose text showed in black at the default size (invisible on dark slides) when the deck sets text formatting on the paragraph instead of on each run, as some generated decks do. (Prepared as 0.13.10, which was not published.)

## 0.13.9 - 2026-10-11

- PowerPoint previews are much closer to how PowerPoint shows them. Theme backgrounds (`bgRef`) now pick the right entry from the theme, and gradient, pattern and picture backgrounds render instead of a flat color ([#99](https://github.com/ehud-am/gitlocal/issues/99)).
- EMF and WMF images, common in decks made on Windows, now display instead of showing "not available" ([#97](https://github.com/ehud-am/gitlocal/issues/97)). A few EMFs drawn with scaling transforms still show the placeholder, since they would render at the wrong size.
- Shapes keep their geometry (rounded rectangles, arrows, custom outlines), outlines and dash styles; text inherits fonts, sizes, colors and bullets from the layout, master and theme; tables, simple charts and cropped pictures render; slide numbers show the right number on every slide.

## 0.13.8 - 2026-09-29

- The main view now supports tabs, like a code editor. The landing view is unchanged (folder listing followed by the README, no tabs). Opening a file adds a tab strip with a folder tab first and a tab for the file; closing the file tab returns to the folder view you were on. Opening more files adds more tabs, and clicking a tab switches to it. The page order is the repository block, then the tabs, then the file content. The "Back to folder" button in the file view was removed, since the folder tab and the file tree cover it. Opening a file that is already open switches to its tab instead of adding a second one.
- Tabs can be closed with their close button, a middle-click, or Delete/Backspace when the tab has keyboard focus; "Close all" closes every file tab. Closing the active tab switches to the tab on its right, then the one on its left, then the folder view. Arrow keys, Home, and End move between tabs.
- Files with the same name (for example `README.md` and `docs/README.md`) show their folder next to the name in the tab. The active tab shows a dot while it has unsaved edits, and closing or leaving it asks before discarding them.
- Open tabs are kept in the page address, so a reload restores them. Tabs close automatically when their file or folder is deleted, and are cleared when you open a different folder, including a file from another repository opened from Finder in the macOS app.
- Fixed opening a file from another repository while the macOS app is running (for example double-clicking a Markdown file in Finder): the app switched to the new repository but showed its root instead of the file.
- Screen readers now hear "unsaved changes" on the close button of a tab with unsaved edits.

## 0.13.7 - 2026-09-26

- Fixed 1-2 second pauses while typing in the terminal. The app's background check for local file changes (every 3 seconds) ran git synchronously, which froze every open terminal until it finished; on a 5,000-file repository with 40 local changes each check blocked for about 2.4 seconds. The check now runs git in the background and asks git for the file list once instead of once per changed file; the longest pause measured on the same repository dropped from 2.4 seconds to under 0.25 seconds, and the slowest keystroke echo from 2.4 seconds to 0.14 seconds.
- Added a margin between the terminal and the window edges in every dock position (bottom, left, right).
- Fixed arrow keys and command history misbehaving in the terminal: output line endings are no longer rewritten (which put the cursor in the wrong place when the shell redrew a line), the shell now runs as `xterm-256color` instead of the older `xterm-color`, and clicking a terminal tab moves keyboard focus into that terminal.
- Fixed large pastes (over about 64 KB) silently disconnecting the terminal; input is now sent in bounded pieces. Added Ctrl+Shift+C / Ctrl+Shift+V for copy and paste on Windows and Linux, Ctrl+C copies when text is selected, Ctrl+V pastes on Windows, and Cmd+K clears the terminal on macOS.
- The terminal now reconnects after a dropped connection (for example after the computer sleeps) and redraws its recent output, instead of silently stopping to respond. Keystrokes typed while it reconnects are sent once it's back.
- Shells started from the macOS app now get a UTF-8 locale when none is set, so non-ASCII text types and pastes correctly.
- Ctrl+` now also hides the terminal panel while the terminal has keyboard focus (it was previously sent to the shell). Connection notices ("Connection lost. Reconnecting...") are now announced to screen readers.
- Terminal endpoints now refuse requests from any page that isn't GitLocal itself (checked by Host and Origin), so another website open in the same browser can't attach to a terminal.

## 0.13.6 - 2026-09-20

- Opened GitLocal up to community participation. GitHub Discussions is now on (Ideas, Q&A, Show and tell, Announcements), and issues use plain-language forms for bug reports and improvement suggestions, with open-ended ideas routed to Discussions. Added a pull request template and a `SECURITY.md` with private vulnerability reporting.
- Added a "Help Shape GitLocal" section and Discussions badge to both the GitHub README and the separate concise README that is published as the npm listing (`packaging/npm/README.md`, now guarded by a test), a "Built in the open" section, nav link, footer link, and FAQ entry to gitlocal.dev (including its structured data and `llms.txt`), and a "Ways to Take Part" section to `CONTRIBUTING.md` that lays out non-code ways to contribute before the code-change rules.
- Corrected outdated terminal-panel wording in the README, website, and `llms.txt`, which still described a bottom-only panel with Claude/Codex tab kinds (changed in 0.13.5).

## 0.13.5 - 2026-09-18

- Simplified the integrated terminal panel: removed the "Claude"/"Codex" terminal-tab kind picker — every terminal tab is now a plain shell, and `claude`/`codex` can still be run by typing the command. The corresponding server-side CLI auto-launch and pre-flight-detection behavior was also removed.
- Added a terminal panel position setting: the panel can now be docked to the bottom, left, or right of the window (previously bottom-only), defaulting to the right, chosen via three icon buttons; your choice is remembered across restarts and switching position never interrupts a running session. Fixed the terminal not rendering at all when docked to the left or right.
- Redesigned the terminal panel's toolbar to match a standard code-editor layout: tabs on the left, a single "+" icon button to open a new terminal, the dock-position buttons, and one "collapse" (✕) button all grouped on the right — replacing the old text "+ New Terminal" button and the separate Collapse/Expand toggle. Also fixed a labeling bug where closing a tab and opening a new one could reuse an already-used tab number (e.g. two tabs both named "Terminal 2").
- Made the active terminal tab easier to spot when several are open: it now gets a distinct background and a colored underline, instead of a background tint that looked the same as hovering over any other tab.
- Fixed a collapsed left/right-docked terminal panel showing an oddly-placed toolbar instead of fully hiding; it now hides completely when collapsed, matching the bottom-docked panel's behavior of disappearing until reopened (Ctrl+` or the terminal button in the toolbar).
- Changed the default left/right terminal panel width to a third of the window's width (previously a fixed size), and it now automatically falls back to docking at the bottom on a narrow window, reverting to your chosen side once the window is wide enough again.
- Added hover tooltips to the terminal panel's toolbar buttons (new terminal, dock position, collapse, close tab, resize handle).
- Fixed the same left/right terminal panel presentation problem on first launch: if your saved position is left or right, the panel no longer appears on screen until you actually open a terminal (Ctrl+` or the terminal button in the toolbar) — it stays fully hidden rather than showing an empty frame. If opening a terminal fails, the panel still shows the error message.

## 0.13.4 - 2026-09-12

- Fixed the app footer's GitHub and gitlocal.dev links not opening at all in the native macOS app (the embedded browser view had no handler for external-link navigation); both links now open in the system's default browser there, matching the web app's behavior. Restyled the footer with a paired icon + label for each link, following common developer-tool footer conventions.
- Fixed PowerPoint preview rendering incorrectly for any deck using PowerPoint's slide master/layout system (the normal case for anything beyond a from-scratch deck): placeholder text, positioned geometry, and background fill inherited from a slide's layout or master are now resolved and rendered, not just what's defined directly on the slide. This includes backgrounds and text colors set via a theme reference (e.g. "Background 1", "Accent 1") rather than a literal color — the form real-world decks (including Microsoft's own Copilot in PowerPoint sample) actually use, which previously rendered with no background at all.
- Fixed PowerPoint preview omitting non-placeholder artwork (logos, background graphics, static captions) placed directly on a slide's layout or master; these now render on every slide using that layout/master, matching PowerPoint's own composited rendering. A logo or graphic embedded in the legacy EMF/WMF vector format (which no browser can decode) shows as "not available in this preview" instead of a broken image.
- Fixed PowerPoint preview slides rendering at a fixed pixel size that could overflow the preview panel; slides now scale responsively to fill the available width.
- Replaced PowerPoint preview's Previous/Next button navigation with continuous scrolling through all slides, with a "Slide N of M" indicator that tracks scroll position and speaker notes shown inline per slide, and restored keyboard-only navigation (Tab now moves through every slide) that the switch to scrolling had dropped.
- Fixed PowerPoint preview also missing a slide/layout/master's themed background when set via a "Design Ideas"-style background reference (as opposed to a directly-specified color), and missing any shape a deck's author had grouped together (a common PowerPoint editing action) — both previously rendered as if the content weren't there at all.

## 0.13.3 - 2026-09-10

- Added a `gitlocal.dev` link to the web app footer, alongside the existing GitHub project link.
- Added `gitlocal.dev` and GitHub project links to the native macOS app's "About GitLocal" panel.
- Migrated the `gitlocal.dev`/`www.gitlocal.dev` public website hosting to Cloudflare; the repository no longer declares a GitHub Pages custom domain (`docs/CNAME` removed).
- Bumped `hono` and `vitest`/`@vitest/coverage-v8` to resolve four moderate-severity dependency advisories (no behavior changes).

## 0.13.2 - 2026-09-07

- Simplified and hardened startup: GitLocal now converges on a single, predictable fallback location (your home folder) whenever it can't open an explicitly requested folder, a remembered folder, or a directly-opened file — replacing several previously separate fallback paths (Documents folder, home folder, current working directory, temp folder, drive root) that could each behave slightly differently. Every fallback still shows a clear on-screen explanation of what happened and why.
- Fixed a display bug where opening any plain folder that isn't a git repository — including the new home-folder fallback above — could show "0 visible items" even when the folder had real files and folders in it. The "hide generated/local files" view option (meant for reviewing untracked changes inside a repository) no longer applies outside a repository, where that distinction doesn't make sense.
- Fixed startup so that opening a specific file always determines up front whether it's inside a git repository or an independent folder, keeping the sidebar and repository-aware controls consistent with that folder from the moment the file loads.
- Fixed "last opened folder" memory so it only ever remembers a repository's or folder's top-level location, never a specific file or sub-folder — reopening GitLocal with no folder specified now always starts at that top level with nothing preselected.
- Removed an unused internal endpoint that could have been used to save an invalid "last opened folder" location; it had no effect on the app's UI.

## 0.13.1 - 2026-09-05

- Fixed PDF preview looking fuzzy on Retina/HiDPI displays: pages now render at a resolution that accounts for the display's device pixel ratio, so text and line art stay sharp at the default zoom level and while zooming in, with no change to page layout size or load performance on standard-density displays.
- Added an "About GitLocal" item to the native macOS app's menu, showing the app icon and current version number via the standard macOS About panel.

## 0.13.0 - 2026-09-04

- Added PowerPoint preview: `.pptx` files render each slide as a best-effort formatted view (positioned text, background fill, embedded images) with next/previous navigation and a speaker-notes panel, replacing the previous binary-file fallback. Pixel-faithful rendering is not attempted — no free, license-compatible renderer exists for that.
- Fixed a repository write-path containment gap where a symlink placed at an intermediate path segment could let a file write escape the repository root; the containment check now re-verifies every intermediate segment, not just the final path.
- Fixed branch-search file-path parsing so filenames containing a colon are no longer misparsed as a branch delimiter.
- Fixed the changed-files review panel to correctly display renamed files whose paths contain spaces, non-ASCII characters, or quote characters.
- Fixed the integrated terminal to close non-terminal WebSocket upgrade attempts immediately instead of leaving them open.
- Fixed a long-standing "empty folder view on launch" problem: opening a folder that no longer exists, is no longer readable, or has become a file (a deleted or renamed remembered folder, an unmounted drive, a permission change) previously rendered as a normal, silently-empty folder with no explanation. GitLocal now recognizes this at startup, mid-session (the next time it checks in), and when navigating to a parent folder, and falls back to a folder that is verified readable — trying your Documents folder, home folder, current working directory, the OS temp folder, and finally the drive/filesystem root, in that order — with a clear on-screen message explaining what happened and why.

## 0.12.0 - 2026-08-31

- Added CSV file preview: `.csv` files render as a scrollable table with the first row as headers (via lazily-loaded parsing), with a raw/pretty toggle matching Markdown/JSON/SVG, correct handling of quoted fields and embedded commas/newlines, and a clear fallback for malformed or empty files.
- Added Excel workbook preview: `.xlsx`/`.xls` files render the active worksheet as a table with a per-sheet tab strip, replacing the previous binary-file fallback. Cell values are the file's last-saved cached values only — formulas are never recalculated, external data links are never refreshed, and macros/dynamic content are never executed.
- Added a chart indicator for Excel sheets that are themselves dedicated chart tabs (a static "this sheet contains a chart" label); charts embedded inside a normal worksheet aren't flagged, since the underlying library exposes no reliable signal for that case.
- Fixed a gap where the UI test coverage gate wasn't actually checking the file-preview framework's own viewer components.

## 0.11.0 - 2026-08-29

- Added PDF preview (read-only, rendered locally with no network fetch) and SVG preview (rendered as an inert image so embedded scripts never execute).
- Introduced a registry-based file preview framework so new preview types can be added without touching the shared content panel, and fixed a gap where a file type's own editability flag could override the registry's read-only setting.
- Fixed two GitHub code-scanning alerts: incomplete HTML-comment stripping in Markdown rendering, and missing least-privilege permissions on a CI workflow.
- Linked gitlocal.dev from the npm and GitHub READMEs, and optimized the gitlocal.dev site for AI answer engines and search engines (structured data, a visible FAQ section, robots.txt, sitemap.xml, and llms.txt).

## 0.10.4 - 2026-08-27

- Replaced the README demo animation with a sharper, shorter promo GIF.

## 0.10.3 - 2026-08-26

- Fixed the file view's name/action-button header (Back to folder, Find in file, Copy, etc.) scrolling out of view on large files; it now stays pinned at the top in both view and edit mode.
- Added full keyboard navigation to the file tree (arrow keys, Enter/Space, roving tab focus), matching standard tree-widget behavior.
- Made the folder picker's directory list keyboard-accessible (Tab to move focus, Enter/Space to activate), matching the file tree's interaction model.
- Fixed the folder picker's directory rows always announcing "collapsed" to screen readers regardless of actual state.
- Fixed the sync status incorrectly reporting a directory or missing path as a file when viewing a non-current branch.
- Fixed the file name shown after opening a file outside a git repository sometimes not matching the actual opened file (symlinks, path casing).
- Fixed a failed file-tree subdirectory fetch showing no error indicator; it now shows an inline "Failed to load — click to retry" message.
- Fixed "Find in file" clearing its search query every time the panel was reopened, instead of only when closed.
- Fixed search "Load more" pagination potentially reissuing a stale result page against the wrong branch after a branch switch.
- Fixed a potential JavaScript-injection issue in the macOS app when opening a file whose name contains a quote or other special character via Finder.
- Fixed a race condition and missing forced-termination step in the macOS app's local server process lifecycle that could leave a wedged process running after quit.
- Fixed the macOS app resolving an incorrect fallback path when its app bundle's resource location can't be determined.
- Fixed a startup crash risk when the user's home directory is unreadable and no other startup folder preference is available.
- Fixed a macOS bug where setting GitLocal as the default Markdown reader could leave one file type unregistered if a prior registration was partial.
- Internal: full architecture and code review of all 15 reviewable units (110 findings), with dead-code removal, duplicate-code consolidation, and efficiency/readability improvements across the server, UI, and macOS app — no behavior change beyond the fixes listed above.

## 0.10.2 - 2026-08-15

- Fixed the folder/content view losing the ability to scroll to the last entry depending on the terminal panel's visibility, expanded/collapsed state, or height.
- Fixed Claude and Codex terminal tabs failing to launch with a "not found on PATH" error when the CLI is only resolvable via shell profile scripts (e.g. `~/.zshrc`/`~/.bashrc`), by resolving them the same way an interactive login shell would; a genuinely missing CLI still shows the existing error.
- Added a Ctrl+\` terminal-toggle shortcut and a matching native macOS "Toggle Terminal" menu item.
- Unified dotfile visibility ("Hide .* files") into a single global setting driving both the sidebar file tree and the content panel, replacing two independent, unsynchronized toggles; exposed via a native app-menu item (macOS) or a single toolbar "View options" control (browser).
- Moved Refresh into the "View options" control/native menu behind a Ctrl+Alt+R shortcut, removing the standalone toolbar Refresh button while keeping it reachable via shortcut and a non-keyboard-only control in the browser distribution.
- Moved the Tracked/All/Local files-visibility selector out of the sidebar and into the same "View options" control/native menu.
- Fixed the folder picker (used when browsing outside a repository) losing independent scrolling in its sidebar and main panes, floated its sidebar collapse toggle to match the main app, and added a "Parent Folder" button to its header.

## 0.10.1 - 2026-08-09

- Restructured the repository block into two lines (name, search, and branch selection on line 1; tags, root, and readme on line 2) so the repository name is no longer clipped on narrower windows, and reduced its internal spacing.
- Moved the "Parent Folder" control out of the repository block and into the persistent top toolbar so it's always available in a consistent place, and reordered the toolbar to Parent Folder, Refresh, Terminal, then the theme switch, grouping controls from most page-specific to most global.
- Restyled the top toolbar: Refresh and Parent Folder are now plain/low-emphasis controls, and Terminal uses a new soft-green "highlight" style so it reads as a higher-value action without looking like a primary/submit or danger control.
- Tightened row spacing in the current folder view (both git repository and local folder browsing) for a denser, more scannable layout, and removed a redundant nested container in the git repository view.
- Fixed the terminal panel's collapsed-state expand button falling outside the viewport, and reduced the terminal's default font size.
- Fixed the terminal panel's collapse/expand chevron pointing the wrong direction; it now points toward where the panel will move.
- Added an "X" close button to the file view so a file can be closed back to its containing folder without navigating manually; it respects the existing unsaved-edit discard confirmation.

## 0.10.0 - 2026-08-09

- First official release of the integrated terminal panel across both distributions, including the macOS Homebrew app (0.9.17 published the feature to npm only; its Homebrew build failed at packaging validation and never shipped).
- Fixed a path-resolution bug in the macOS packaging script's node-pty verification step (`packaging/macos/release/test-package.sh`) that used a relative path across a working-directory change, causing the Homebrew build to fail validation. No product code changes since 0.9.17.

## 0.9.17 - 2026-08-08

- Added an integrated terminal panel, docked at the bottom of the window, with support for a regular shell as well as Claude Code and Codex CLI tab kinds; sessions persist across page navigation and follow the currently viewed folder's working directory.
- Added a "Terminal" header button and the `Ctrl+\`` shortcut (matching VS Code, also intercepted while focus is inside the terminal) to make opening the panel more discoverable.
- Added drag-to-resize and keyboard resize (arrow keys on the resize handle) for the terminal panel's height, with a clearer collapse/expand toggle and a taller default height.
- Moved keyboard focus into the terminal whenever the panel opens, so keyboard and screen-reader users land in it immediately instead of needing to tab through the rest of the page to find it.
- Capped concurrent terminal sessions and inbound WebSocket frame size per process, and bounded resize requests to a sane range, so the terminal endpoints can't be used to exhaust local system resources.
- Fixed `node-pty`'s prebuilt native binding failing to load on some platforms/Node versions by automatically rebuilding it during install instead of leaving the terminal feature silently broken.
- Updated `nanoid` to clear a high-severity advisory (GHSA-2v37-7h3g-55p8) in the `vitest`/`vite` devDependency chain.

## 0.9.16 - 2026-08-04

- Fixed the macOS app packaging script, which had been failing on every release since 0.9.13 for unrelated CI/release-automation reasons and, as of this release, because newer Node.js 24.x macOS builds no longer ship a separate `libnode` shared library. The packaged app only ever executed the standalone `node` binary as a subprocess, so the shared library was never actually required; the dead dependency has been removed.

## 0.9.15 - 2026-08-03

- Added a structured, collapsible tree view for `.json` files (keys, values, arrays, nesting), matching the existing Markdown pretty-view pattern.
- Added a raw/pretty toggle for valid JSON files, reusing the existing view-mode control; malformed or empty JSON always falls back to raw view with an inline notice instead of a broken pane.
- Added a non-blocking warning when saving an edit that is not valid JSON, without blocking the save.
- Updated `hono` to 4.13.0 to clear a moderate ReDoS advisory in the CORS middleware (GHSA-8j4g-w8fx-2239).

## 0.9.14 - 2026-08-01

- Replaced the synthetic ".." row in folder listings with a dedicated "Parent Folder" toolbar button, available in folder listing, file view, and file edit modes, and visibly disabled (not hidden) at the true filesystem root.
- Added a "Root" toolbar button (visible inside git repositories) that jumps directly to the nearest enclosing repository's root folder in one click, correctly targeting a nested sub-repository's own root when applicable.
- Added a "Readme" toolbar button (visible inside git repositories) that always opens the repository's root README, disabled when the root folder has no README.
- Removed the standalone breadcrumb and repository-status-summary boxes; the local-changes count now appears as a compact tag alongside the other repository tags, mutually exclusive with the "Up to date" tag.
- Removed a duplicate "Readme" jump-link that appeared next to the dotfile-visibility toggle.
- Fixed insufficient text contrast on the light-blue "local changes" tag in dark mode (was 3.21:1, now 4.62:1, meeting WCAG AA).

## 0.9.13 - 2026-07-24

- Fixed GitLocal silently showing empty-looking content on startup instead of a clear error, across several distinct causes: an unreadable default or remembered folder, an invalid explicit launch path, and a query-retry pause that could get stuck indefinitely (especially in the macOS app's embedded browser).
- Added a global server error handler so unexpected read failures surface as specific, plain-language messages (e.g. permission denied, not found) instead of a generic error or a blank screen.
- Added a clear failure screen with a retry action when the app cannot load repository information on startup, distinct from the existing "empty folder" landing state.
- Added a message explaining why GitLocal fell back to a different folder when a previously remembered folder is no longer available (deleted, permission denied, or on a disconnected drive), both in the folder picker and the main app view.
- Added a clear message identifying an invalid startup path (e.g. a missing CLI argument or a moved "Open With" target) instead of silently browsing an unrelated folder.
- Fixed a bug where a failed automatic browser launch (npm/terminal distribution) could crash the entire GitLocal server; it now prints a manual-open instruction instead.

## 0.9.12 - 2026-07-07

- Added optional macOS Markdown default-reader setup, including first-run consent and a later `GitLocal > Set as Default Markdown Reader` menu action.
- Added Finder Markdown open handling so double-clicked `.md` and `.markdown` files activate GitLocal, select the requested file, and render it in preview with the right folder context.
- Reworked folder pages to show visible file navigation first and README content below it, with a quick README jump link when available.
- Added a dotfile visibility checkbox for denser folder browsing and hardened failed native file opens so stale previews are not shown.

## 0.9.11 - 2026-06-21

- Added structured rendering for Markdown YAML front matter so skill files and similar docs show metadata separately from the Markdown body instead of as a broken bold text block.
- Preserved raw Markdown source, copy/share output, relative links, local images, find highlighting, heading anchors, and code-block copy behavior for files with front matter.
- Added regression coverage for nested metadata, arrays, booleans, malformed front matter, incomplete delimiters, horizontal rules, and delimiter-like fenced code.

## 0.9.10 - 2026-06-12

- Fixed background Markdown refresh flicker by avoiding active-file refetches when only other repository paths changed.
- Kept local Markdown image sources visible across rerenders while still refreshing them in the background.
- Fixed parent-folder navigation so cached empty directory results cannot make a non-empty parent appear empty.
- Updated audited build dependencies to clear current `esbuild`/Vite security advisories.

## 0.9.9 - 2026-06-12

- Cleaned up the collapsed left navigation rail so it shows only one expand control instead of several one-letter shortcut buttons.
- Preserved repository search, changed-file review, recent files, key documents, and current-folder workflows through the expanded panel and main dashboard.
- Fixed the README logo so the same committed asset renders on GitHub and inside GitLocal's local Markdown viewer.
- Added regression coverage for collapsed-sidebar usability, keyboard/a11y behavior, picker parity, responsive rail styling, and local README image rendering.

## 0.9.8 - 2026-06-12

- Added viewer usability upgrades for README-first folder views, rendered Markdown find highlights, scoped repository search, changed-file review, repository status summaries, and safer rare-edit conflict handling.
- Added QA-level automated coverage for search partial results, stale external-edit refresh handling, narrow-window layout, stale save protection, and large search result pagination.
- Fixed repository status summaries so external file refreshes invalidate summary and navigation hint data instead of leaving stale local-change counts visible.
- Improved narrow-window layout so the sidebar stacks above content instead of squeezing the viewer into a narrow strip.
- Removed obsolete commit dialog/header callback code and stale CSS selectors left behind by earlier UI revisions.

## 0.9.7 - 2026-06-09

- Fixed the README logo so it renders reliably from the hosted project README while staying backed by a committed repository asset.
- Moved rendered Markdown share actions into the same toolbar row as Find in file, removing the dedicated sharing row and reclaiming vertical reading space.
- Removed the redundant "Sharing uses the saved Markdown content." helper text while preserving existing Save PDF, Share, and Copy behavior.

## 0.9.6 - 2026-06-08

- Fixed patch regressions in the file action surface: Copy is now a visible icon-and-label button for text views, unsupported Email/Slack/Print actions were removed, Share has an icon, and Save PDF opens a clean rendered document for local PDF saving.
- Hardened git folder recognition by preserving the canonical repository root when repositories are opened through path aliases such as symlinks.
- Added icons to Refresh, Find in file, and Light/Dark theme controls without changing their existing behavior.

## 0.9.5 - 2026-06-07

- Added rendered Markdown output actions for printing, Save as PDF through print/save-to-PDF, email, Slack/system sharing, copy, and download fallbacks.
- Added a prominent Refresh button that uses the same current-view reload behavior as the native Refresh command.
- Added focused undo/redo handling for the inline file editor and native macOS Undo/Redo menu forwarding.
- Added panel-scoped Select All handling so Command-A collects the current content panel without selecting app chrome, while focused fields keep native selection.
- Changed no-argument startup to reopen the last used folder when available, otherwise start from the user's Documents folder with home-folder fallback.

## 0.9.4 - 2026-06-01

- Fixed native macOS app menu and keyboard handling for standard Copy, Cut, Paste, Find, and Refresh commands.
- Scoped native Command-F to GitLocal's current file preview instead of searching app chrome.
- Added native Refresh handling that reloads repository, tree, file, README, branch, and sync state without restarting the app.
- Added focused UI coverage and native manual acceptance notes for shortcut command behavior.

## 0.9.3 - 2026-05-27

- Changed git identity settings to read and write repository-local git config for `user.name`, `user.email`, and SSH command behavior, removing the separate project `.env` identity store.
- Kept SSH private key discovery and validation while making saved identity values visible to normal Git commands through the repository's own local config.
- Added a channel-specific npm README so the npm package stays focused on browser usage while the GitHub README carries native macOS and source-build details.
- Documented the alpha unsigned macOS app status, first-run quarantine approval command, and GitLocal icon in the GitHub README.

## 0.9.2 - 2026-05-26

- Fixed the folder picker sidebar collapse/expand regression introduced in 0.9.0 so the native app and browser picker collapse to a narrow navigation rail instead of leaving a blank sidebar column.

## 0.9.1 - 2026-05-26

- Fixed the macOS app package by signing the finalized bundle after packaged Node, server, UI, and icon resources are copied into `GitLocal.app`.
- Added release validation that fails if the macOS app bundle signature is invalid before packaging.

## 0.9.0 - 2026-05-26

- Added the macOS Homebrew native app distribution scaffold, including a Swift/WebKit wrapper, cask template, packaging and validation scripts, and a macOS app artifact workflow.
- Preserved the npm package as the primary cross-platform distribution and added regression coverage to keep native packaging artifacts out of the npm package.
- Amended project governance to allow a scoped macOS native wrapper while keeping the TypeScript/Node product core intact.
- Updated product documentation to position GitLocal for less-technical builders in AI-driven development workflows, where browsing, Markdown review, and lightweight intervention matter more than a full IDE.

## 0.8.0 - 2026-05-24

- Added project-persistent git identity settings backed by local `.env` values while keeping repository-local git config synchronized for author name, email, and SSH command behavior.
- Added SSH private key discovery from the user's conventional SSH folder, filtering to valid private key files while preserving manual path entry for nonstandard key locations.
- Added validation for selected SSH private key paths, including passphrase-protected key acceptance without reading or exposing key contents.
- Added `.env` protection checks that warn when private identity settings are not ignored and can create or update `.gitignore` after explicit user approval.
- Expanded server, integration, and UI coverage for identity persistence, SSH key validation, and private-settings protection flows.

## 0.7.2 - 2026-05-20

- Fixed folder-picker classification for symlinked repository folders inside plain parent folders so they appear and open as git repositories instead of regular files or folders.

## 0.7.1 - 2026-05-19

- Fixed folder-picker and startup detection so actual git repository roots open with repository capabilities, while ordinary folders inside a repository remain folder roots instead of being mislabeled as repositories.
- Pinned the UI test dependency tree to patched `ws` versions so release verification audits pass cleanly.

## 0.7.0 - 2026-05-18

- Unified folder and repository opening so plain folders open in the main viewer, while git repositories add branch, remote, and identity context.
- Updated the picker to list files, folders, and git repositories, navigate into folders on double-click, and use one explicit Open action for the selected entry.
- Simplified expanded repository context by showing local and remote repositories together while removing repeated branch, upstream sync, commit, and remote sync controls.
- Added repository-local SSH key path viewing and editing to git identity settings.
- Improved git repository startup by rendering the initial viewer before slower remote and identity decoration finishes loading.
- Hid local-only badges for plain folders while preserving them for git repository entries where they distinguish untracked or ignored working-tree content.

## 0.6.3

- Added a non-executing package entry point so package size analyzers and import resolvers can resolve GitLocal without launching the CLI server.
- Kept the `gitlocal` command-line entry separate from the importable package entry while continuing to publish both built files.

## 0.6.2

- Unified optional commands for picker folders, repository folders, and files behind consistent three-dots action menus.
- Styled delete options as red menu items while keeping non-destructive actions in normal menu styling.
- Upgraded file deletion to require exact typed-name confirmation with target location context, matching the existing strong folder delete safety model.
- Added contributor documentation with `CONTRIBUTING.md` and `CODE_OF_CONDUCT.md`, and linked them from the README.

## 0.6.1

- Moved folder deletion from the left navigation row icon into the main folder view action area.
- Styled the main folder delete action as a destructive outline control with red text and border while preserving the typed-name confirmation flow.
- Shortened local-only tags to `local` in the repository tree and folder views, with smaller compact tag styling for denser navigation.

## 0.6.0

- Added folder creation from repository and folder views so direct subfolders can be created inside GitLocal.
- Added recursive folder deletion with a strong confirmation dialog that explains the impact, shows file and nested-folder counts, and requires typing the folder name before deletion.
- Added backend safety checks and coverage for folder path validation, stale delete previews, duplicate names, ignored content, and recursive deletion boundaries.

## 0.5.4

- Changed repository search so it opens only from the repository search button and no longer overrides the browser's native `Cmd/Ctrl+F` behavior.
- Added an explicit in-file find panel for the currently viewed file, with match counts, previous/next navigation, and optional case-sensitive matching.
- Pinned patched `postcss` transitive versions through npm overrides so the release verification audit passes cleanly.

## 0.5.3

- Fixed branch switching so untracked files no longer trigger GitLocal confirmation flows, and branches already checked out in another git worktree now fail early with a clearer blocked message.
- Refined the expanded repository header so the git identity edit action sits inline as an icon control, and restyled metadata tags to read more like badges than mini buttons.
- Rebuilt repository search so it runs on explicit submit, supports file-name search, content search, or both, supports case-sensitive matching, and ignores queries shorter than three characters.
- Fixed current-branch search hangs by stopping recursive crawls into ignored local-only directories such as dependency folders or nested worktrees.

## 0.5.2

- Added file-level sync indicators so repository views can show uncommitted local changes, local-only commits, remote-only updates, and diverged file states while you browse.
- Added repository-level commit and safe remote sync actions so GitLocal can stage and commit current work, push ahead branches, and fast-forward pull behind branches directly through the local `git` executable.
- Expanded repository context details with upstream tracking and remote path cues, and clarified local-only state in the viewer header.
- Removed dead UI code and tightened the verification path so the release candidate meets the per-file coverage gate more reliably.

## 0.4.9

- Reissued the ignored-file visibility release from the updated trusted-publishing workflow on `main` after the previous `0.4.8` release still ran the older tag-scoped publish flow.
- Added ignored file and folder visibility across the repository tree, folder listings, and search so local-only content remains discoverable in the UI.
- Marked ignored content consistently as local-only in navigation and active file context to clarify that it exists only on the local machine and will not be pushed to a remote.
- Fixed ignored-only directories and roots so they no longer fall into misleading empty states when ignored content is the only visible content.
- Updated Hono, Vitest, and Vite dependencies to publish-safe versions so the release verification audit passes cleanly.

## 0.4.8

- Reissued the ignored-file visibility release after the previous npm publication attempt failed before the package reached the registry.
- Added ignored file and folder visibility across the repository tree, folder listings, and search so local-only content remains discoverable in the UI.
- Marked ignored content consistently as local-only in navigation and active file context to clarify that it exists only on the local machine and will not be pushed to a remote.
- Fixed ignored-only directories and roots so they no longer fall into misleading empty states when ignored content is the only visible content.
- Updated Hono, Vitest, and Vite dependencies to publish-safe versions so the release verification audit passes cleanly.

## 0.4.7

- Added ignored file and folder visibility across the repository tree, folder listings, and search so local-only content remains discoverable in the UI.
- Marked ignored content consistently as local-only in navigation and active file context to clarify that it exists only on the local machine and will not be pushed to a remote.
- Fixed ignored-only directories and roots so they no longer fall into misleading empty states when ignored content is the only visible content.
- Updated Hono, Vitest, and Vite dependencies to publish-safe versions so the release verification audit passes cleanly.

## 0.4.6

- Reserved the next release version for the upcoming editor workspace and empty-repository UX improvements captured in `007-editor-empty-repo`.

## 0.4.5

- Added manual local file creation, in-place editing, and deletion flows in the repository viewer with dirty-state protection and sync-aware refresh behavior.
- Updated GitHub Actions workflows to current `actions/checkout` and `actions/setup-node` majors so CI and publish runs no longer rely on deprecated Node 20 action runtimes.
- Simplified npm packaging ignore rules so release artifacts are defined by the tracked build outputs and package `files` list instead of a separate `.npmignore`.

## 0.4.4

- Added npm package keywords and richer package metadata so the npm package page is easier to discover and links cleanly back to the GitHub project.

- Fixed footer version rendering so GitLocal shows the actual running release version instead of falling back to `v0.0.0`.
- Added left-side line numbers to code-oriented viewer presentations for easier line-by-line reading and reference.
- Fixed cross-repository navigation so stale saved file or folder paths no longer carry over into a newly opened repository; GitLocal now clears that old location and falls back to the new repo's default landing context.
- Fixed cross-repository loading when a stale saved branch from a previously opened repository is still present in the URL; GitLocal now falls back to a valid branch in the newly opened repo automatically.
- Fixed startup repo detection so running `gitlocal` with no explicit path from inside a git repository opens the repository viewer immediately instead of requiring a picker detour.
- Improved the in-viewer quick finder so it floats as a true overlay, stays file-name focused, and avoids pushing content downward.
- Added a fixed footer that shows the current year, links `GitLocal` to the project repository, and displays the running version.
