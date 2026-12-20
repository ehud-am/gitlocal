# GitLocal

<p align="center">
  <img src="ui/public/gitlocal-logo.svg" alt="GitLocal icon" width="96" height="96">
</p>

<p align="center"><strong>One git repo for your code and your docs. GitLocal opens all of it locally: code, Markdown, Word, Excel, PowerPoint, PDF, and images.</strong></p>

[![CI](https://github.com/ehud-am/gitlocal/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/ehud-am/gitlocal/actions/workflows/ci.yml)
[![npm version](https://img.shields.io/npm/v/gitlocal)](https://www.npmjs.com/package/gitlocal)
[![Website](https://img.shields.io/badge/website-gitlocal.dev-34d67a)](https://gitlocal.dev)
[![Discussions](https://img.shields.io/badge/discussions-join%20in-8957e5)](https://github.com/ehud-am/gitlocal/discussions)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](LICENSE)
[![Node.js](https://img.shields.io/badge/node-%3E%3D22-brightgreen)](https://nodejs.org)

**Website:** [gitlocal.dev](https://gitlocal.dev) — screenshots, feature overview, [use cases](https://gitlocal.dev/use-cases/), [comparisons](https://gitlocal.dev/compare/), and one-line install.

**Community:** got an idea, a question, or a rough edge? [Start a discussion](https://github.com/ehud-am/gitlocal/discussions) or [open an issue](https://github.com/ehud-am/gitlocal/issues/new/choose). GitLocal is built in the open, and [your input shapes it](#help-shape-gitlocal).

GitLocal is for product managers and other builders who are not full-time programmers. A product repo holds more than code: specs, Markdown notes, slide decks, Word documents, spreadsheets, PDFs, and images. Many teams split that across GitHub for code, Google Docs for documents, and Atlassian tools for specs. GitLocal lets you keep all of it in one git repository and view every file in place.

- **One repo, one history.** Code, specs, decks, and spreadsheets are versioned, branched, and reviewed together in git.
- **Every file opens in place.** Built-in viewers for Word, Excel, PowerPoint, PDF, CSV, SVG, HTML, Markdown, and images, where GitHub's web UI often offers only a download.
- **No IDE required.** Browse, read, search, review what changed, and make small edits. An integrated terminal is there when you want to run an AI coding agent such as Claude Code or Codex.

Everything runs locally, there are no accounts or telemetry, and any clone, fetch, pull, or push action goes through your installed `git` only when you choose it.

<p align="center">
  <img src="docs/assets/gitlocal-demo.gif" alt="GitLocal demo: one repository with code and documents, reading a Markdown spec, previewing a PowerPoint deck, an Excel sheet and a PDF, reviewing changes, and running an AI agent in a split-screen terminal" width="800">
</p>

---

## Requirements

| Dependency | npm package | macOS app |
|-----------|-------------|-----------|
| Node.js | 22+ | Bundled in the app |
| git | 2.22+ | 2.22+ |

---

## Choose an Install

Choose the npm package for any OS, or the native macOS app if you'd rather skip the terminal. Both run the same GitLocal server and React viewer — the Mac app is a native wrapper around the same code, not a separate fork.

| Option | Best for | What you get | Tradeoff |
|--------|----------|--------------|----------|
| npm package | macOS, Windows, and Linux users who are comfortable with a terminal | One-command install, opens in your browser, mature distribution | The terminal process must stay open while GitLocal is running |
| macOS app beta | Mac users who want GitLocal to behave like an app | Homebrew install, opens as `GitLocal.app`, no terminal needed after install | Unsigned beta app — one extra command is required or macOS Gatekeeper blocks it from opening |

### Option 1: npm Package

```bash
npm install -g gitlocal
```

npm 11.16 and later list `node-pty` (the integrated terminal's native module) under "install scripts not yet covered by allowScripts". On macOS and Windows the terminal works without that script, so the warning can be ignored. On Linux, node-pty has no prebuilt binary and its script compiles one (needs `make`, a C++ compiler and Python), so install with `npm install -g gitlocal --allow-scripts=node-pty`, or the terminal panel won't open.

Open a folder or repository:

```bash
gitlocal .
```

GitLocal starts a local server, opens your default browser, and prints the local URL:

```text
gitlocal listening on http://127.0.0.1:4417
```

GitLocal uses port 4417 when it is free, so the browser keeps your theme and view options between runs; set `GITLOCAL_PORT` to choose another port. When the port is taken (for example by a second GitLocal), it picks any free one.

On macOS, GitLocal uses the git on your `PATH` or from Homebrew (`/opt/homebrew/bin`, `/usr/local/bin`), and Apple's `/usr/bin/git` only when the command line developer tools are installed, so it never triggers the "install developer tools" dialog. Set `GITLOCAL_GIT` to use a specific git binary.

Keep that terminal window open while you use GitLocal. Press **Ctrl+C** when you want to stop it.

While it runs, type `o` (or `open`) and Enter to open the browser again, `s` (`status`) to print the version, URL, open folder and uptime, or `q` (`quit`) to stop GitLocal. Ctrl+C also stops it.

You can also run GitLocal without installing it globally:

```bash
npx gitlocal
```

### Option 2: macOS App Beta

Install with Homebrew:

```bash
brew tap ehud-am/gitlocal
brew install --cask gitlocal
```

Then open `GitLocal.app` from your Applications folder.

The macOS app starts the same local GitLocal service in the background for the app session, shows the viewer in an embedded WebKit window, and stops the service when the app quits. You do not need to keep a terminal open.

On first launch, the app asks before setting GitLocal as the default Markdown reader. If you accept, double-clicking `.md` and `.markdown` files in Finder opens GitLocal, activates the file's local folder or repository, and selects the Markdown file in the preview. If you decline, GitLocal leaves your current Markdown default unchanged. You can also choose **GitLocal > Set as Default Markdown Reader** later from the macOS app menu.

**Unsigned beta notice:** the current Mac app is not signed or notarized with an Apple Developer ID. Without the command below, macOS Gatekeeper blocks it from opening at all — this isn't just a dismissible warning. After installing, run:

```bash
xattr -dr com.apple.quarantine /Applications/GitLocal.app
```

Then open `GitLocal.app` normally. Future signed releases should remove this extra step.

Upgrade the app:

```bash
brew update
brew upgrade --cask gitlocal
```

Uninstall the app:

```bash
brew uninstall --cask gitlocal
```

### Which One Should I Use?

Use the npm package if you want the most mature and portable install path, especially on Windows or Linux.

Use the macOS app beta if you are on a Mac and want a normal app experience without a running terminal. It is aligned with the npm version, but the one-time `xattr` step above is required until the app is signed and notarized.

---

## What GitLocal Helps With

- **Open documents next to code** with built-in Word (`.docx`), Excel (`.xlsx`/`.xls`), PowerPoint (`.pptx`), PDF, CSV, SVG, and HTML viewers alongside Markdown, JSON, and images. These are files GitHub's web UI often can't render inline and offers only as a raw download.
- **Listen with read aloud**: the open preview, or the text you select, is read one sentence at a time with the sentence highlighted (Markdown, Word, PowerPoint slides and notes, PDF, Excel, CSV, text). macOS uses its system voices through the built-in `say` command; other systems use the browser's on-device voices. Nothing leaves the machine.
- **Browse local projects like in Finder**: a path bar from the filesystem root to the current item, Back/Forward (browser Back, Alt+Left/Right, Cmd+[ / Cmd+] in the macOS app), Cmd/Ctrl+Up for the enclosing folder, and a folder list with Date Modified, Size and Kind columns where a click selects, arrow keys move, and a double click or Enter opens. Folders and Git repositories behave the same way; a repository is marked "Git" and moving in or out of one needs no confirmation. The keyboard-navigable sidebar tree works alongside it.
- **Keep several files open in tabs**, like a code editor: opening a file adds a tab next to a folder tab, and closing the last file tab returns to the folder view. Open tabs survive a reload.
- **Read Markdown clearly** in the normal repository viewer with GitHub-like rendering, relative links, heading anchors, rendered find highlights, and share/copy actions.
- **Start from the folder itself**: the root view lists the files and shows the README below them; changes and branch status sit in the location bar.
- **Review background changes** with active-file refresh/deletion notices and a changed-files panel for modified, deleted, untracked, generated, and local-only paths.
- **Search intentionally** with a separate repository search surface, current-folder and Markdown-focused scopes, generated/local controls, result counts, and file-level find inside the current file.
- **Understand git state quickly** through a plain-language repository summary with branch, remote, sync, and local-change context backed by technical badges.
- **Make small edits safely** by creating, updating, and deleting files directly from the viewer with dirty-navigation warnings and revision-token conflict protection.
- **Manage folders** by creating child folders or deleting subfolders with typed confirmation and impact counts.
- **Switch branches safely** with commit or discard confirmation when the working tree is dirty.
- **Manage local git identity** by saving repo-local `user.name`, `user.email`, and optional SSH key settings.
- **Use an integrated terminal** docked to the right, left, or bottom of the window (your choice is remembered), discoverable via a header button or the `Ctrl+\`` shortcut (matching VS Code), with drag/keyboard-resizable size and cross-page session persistence. Every tab is a login shell, as in macOS Terminal, so tools your profile puts on `PATH` (Homebrew, nvm, pyenv, `claude`, `codex`) are available. Copy and paste with Cmd+C / Cmd+V on macOS or Ctrl+Shift+C / Ctrl+Shift+V on Windows and Linux; the terminal reconnects on its own after the computer sleeps.
- **Share rendered Markdown** through print, Save as PDF, local email/share flows, copy, and download fallbacks.
- **Stay local-first** because browsing, editing, and git actions run against your local filesystem and installed `git`; there are no accounts or telemetry.

Settings (last used folder, terminal position, read-aloud voice) are kept in `~/.config/gitlocal`, or `$XDG_CONFIG_HOME/gitlocal` when that is set; `GITLOCAL_CONFIG_DIR` overrides both. Settings from versions before 0.20.0 in `~/.gitlocal` move there automatically.

GitLocal supports light and dark themes. The macOS app also supports native menu and keyboard shortcuts for standard editing commands, preview-scoped Find, panel-scoped Select All, and Refresh.

---

## Help Shape GitLocal

GitLocal is built in the open for product managers and builders who keep their work in git, and it gets better when those people tell us what they need. You don't have to write code to take part:

- **Share an idea or a wish** in [Discussions → Ideas](https://github.com/ehud-am/gitlocal/discussions/categories/ideas). Describe the job you're trying to get done, and we'll figure out the rest together.
- **Ask a question or show how you use it** in [Q&A](https://github.com/ehud-am/gitlocal/discussions/categories/q-a) and [Show and tell](https://github.com/ehud-am/gitlocal/discussions/categories/show-and-tell).
- **Report a bug** by [opening an issue](https://github.com/ehud-am/gitlocal/issues/new/choose). Plain language and a screenshot are plenty.
- **Build something.** Browse [`help wanted`](https://github.com/ehud-am/gitlocal/labels/help%20wanted) and [`good first issue`](https://github.com/ehud-am/gitlocal/labels/good%20first%20issue) issues. Using an AI coding tool to write your change is welcome.

Taking part happens on GitHub and needs a free GitHub account. GitLocal itself still has no accounts and no telemetry. See [CONTRIBUTING.md](CONTRIBUTING.md) for the details.

---

## Homebrew Troubleshooting

- If `brew` is not found, install Homebrew first from the official Homebrew site.
- If installation reports a checksum mismatch, run `brew update` and retry. Do not bypass checksum verification.
- If macOS blocks the beta app, run `xattr -dr com.apple.quarantine /Applications/GitLocal.app`, then launch it again.
- If your macOS version or processor architecture is unsupported, use the npm package until a compatible native artifact is available.
- If app launch fails, the npm browser workflow remains available as a fallback.

---

## From Source

```bash
git clone https://github.com/ehud-am/gitlocal.git
cd gitlocal
npm ci
npm --prefix ui ci
npm run build
```

Run the built CLI from the repository root:

```bash
# Open the current repository
node dist/cli.js .

# Open a specific repository
node dist/cli.js ~/projects/my-app

# Open the last folder you used (or your home folder)
node dist/cli.js
```

---

## Development

### Prerequisites

- Node.js 22+

### Run in dev mode

```bash
# Terminal 1: backend with auto-restart on changes
npm run dev:server

# Terminal 2: Vite dev server for the frontend
npm run dev:ui
```

Use both commands together during development:

- `npm run dev:server` starts the backend in watch mode
- `npm run dev:ui` starts the Vite frontend with hot reload

### Run tests

```bash
npm test
```

Runs backend tests (Vitest + coverage) and frontend tests. All source files must maintain **≥90% branch coverage** per file.
Frontend component tests also include automated accessibility checks for key browsing surfaces.

### Backend tests only

```bash
npm run test:server
```

### Build

```bash
npm run build
```

Builds the React frontend and compiles the Node.js CLI into `dist/cli.js`.

### Build and run the macOS native app from source

On macOS with Xcode installed, build the shared GitLocal app and the native wrapper:

```bash
packaging/macos/release/package-app.sh
```

This runs the normal npm build, builds `GitLocal.app`, bundles the server/UI assets, copies the local Node runtime into the app bundle, and creates a local unsigned artifact in `packaging/macos/release/artifacts/`.

List the generated artifacts:

```bash
ls packaging/macos/release/artifacts/
```

Or open the artifact folder in Finder:

```bash
open packaging/macos/release/artifacts/
```

Launch the locally built app:

```bash
open native/macos/build/Build/Products/Release/GitLocal.app
```

Validate the local app bundle:

```bash
packaging/macos/release/test-package.sh
```

Validate the local Homebrew cask against the generated artifact:

```bash
packaging/macos/cask/test-install-cask.sh \
  packaging/macos/cask/gitlocal.rb \
  packaging/macos/release/artifacts/GitLocal-$(node -p "require('./package.json').version")-macos.zip
```

The local app is unsigned unless you run the signing/notarization release flow. It is intended for development validation, not public distribution.

### Full verification

```bash
npm run verify
```

Runs tests, builds, and dependency audits for both the root package and the UI package.

---

## Architecture

GitLocal is a Node.js CLI that serves a React SPA:

```
gitlocal/
├── src/
│   ├── cli.ts           — entry point: arg parsing, server start, browser/app-mode launch
│   ├── server.ts        — Hono app, route registration, static serving + SPA fallback
│   ├── git/
│   │   ├── git-binary.ts — which git executable to run (never the macOS /usr/bin/git stub)
│   │   ├── git-run.ts   — running git (cached reads), current branch, commit check
│   │   ├── paths.ts     — path classification (repository root/inside/outside), open targets, safe path resolution
│   │   ├── info.ts      — repository info, branches, README lookup
│   │   ├── context.ts   — remotes, web URL, repository-local identity
│   │   ├── status.ts    — working-tree changes, sync state, changed-file review
│   │   ├── branch-switch.ts — branch switching (worktrees, discard, remote branches)
│   │   ├── working-tree.ts — reading, writing and listing files and folders; git init and clone
│   │   ├── file-type.ts — file type and language detection
│   │   ├── version.ts   — app version from package.json
│   │   ├── identity-settings.ts — SSH private key path expansion, discovery, and validation
│   │   └── tree.ts      — listDir (git ls-tree wrapper, sorted dirs-first)
│   ├── services/
│   │   └── repo-watch.ts — working-tree revision and sync status snapshots for the UI
│   └── handlers/
│       ├── repo.ts      — /api/info, /api/readme, /api/branches, /api/repo/open, and git-specific repo actions
│       ├── file.ts      — /api/tree and /api/file
│       ├── folder.ts    — /api/folder create, delete, git init and clone actions
│       ├── sync.ts      — /api/sync
│       └── search.ts    — /api/search
└── ui/src/
    ├── App.tsx                      — layout, navigation and history, repo sync polling, README auto-load
    ├── components/
    │   ├── FileTree/                — lazy expand/collapse tree
    │   ├── ContentPanel/            — Markdown, code, image, binary rendering, and local file editing
    │   ├── ContentTabs/             — file tab strip above the content panel
    │   └── RepoContext/             — path bar, branch switcher, sync summary, and identity editing
    └── services/api.ts              — typed fetch wrappers for all endpoints
```

Optional macOS native app distribution:

```
native/macos/           — Swift/AppKit/WebKit wrapper for GitLocal.app
packaging/macos/        — Homebrew cask, package, checksum, and release helpers
```

**Key design decisions:**

- **No external runtime dependencies beyond Node.js for the product core** — all git operations shell out to the local `git` binary via `child_process.spawnSync`
- **Primary npm toolchain** — build, test, and install the cross-platform package via `npm`; macOS app packaging adds scoped Swift and shell/Ruby release helpers outside the npm package
- **Shared app code across distributions** — npm and Homebrew use the same TypeScript server and React UI; the Mac wrapper only owns native windowing, service lifecycle, and packaging
- **Hash-based routing** — `HashRouter` means the server only needs to serve `index.html` for all non-asset routes
- **Local-first editing and repo awareness** — GitLocal can create, update, and delete files in folder roots and repository working trees while using git commands for branch, repository metadata, changed files, and conflict-safe revision checks

---

## API

All endpoints are served under `/api/`:

| Endpoint | Description |
|----------|-------------|
| `GET /api/info` | Active root metadata (name, branch, isGitRepo) |
| `GET /api/git/context` | Deferred git identity and selected remote context for the active repository |
| `GET /api/readme` | Detects and returns the README filename for the current repo |
| `GET /api/branches` | List of branches with `isCurrent` flag |
| `POST /api/branches/switch` | Switch branches with dirty-tree confirmation flows |
| `PUT /api/git/identity` | Save repository-local `user.name`, `user.email`, and optional SSH command behavior in local git config |
| `GET /api/git/identity/ssh-keys` | List valid SSH private keys from the user's conventional SSH folder |
| `POST /api/git/identity/ssh-key/validate` | Validate an arbitrary SSH private key path before saving it |
| `GET /api/tree?path=&branch=` | Directory listing (dirs first, alphabetical) |
| `GET /api/file?path=&branch=` | File content with type and language detection |
| `GET /api/repo/summary?branch=` | Plain-language repository status, key documents, and local/generated visibility context |
| `GET /api/repo/changes?branch=&includeGeneratedLocal=` | Changed-file review items with status, availability, and local/generated labels |
| `GET /api/search?query=&branch=&mode=&caseSensitive=&rootPath=&contentKinds=&trackedMode=&limit=&cursor=` | Scoped repository search across file names, contents, Markdown, current folder, and generated/local modes |
| `POST /api/file` | Create a new file in the current folder root or repository working tree |
| `PUT /api/file` | Update an existing file using its revision token, returning a conflict if the file changed on disk |
| `DELETE /api/file` | Delete an existing file using its revision token |
| `GET /api/folder/list?path=` | List any folder by absolute path (sidebar entries outside the open folder) |
| `POST /api/folder` | Create a direct child folder in the current folder root or repository working tree |
| `GET /api/folder/delete-preview?path=` | Preview recursive folder deletion impact before confirmation |
| `DELETE /api/folder` | Delete a subfolder after exact typed-name confirmation and preview-impact validation |
| `GET /api/sync?path=&branch=` | Working-tree and upstream sync summary for the current path and branch |
| `POST /api/repo/open` | Open a local folder or repository root (body: `{"path":"..."}`) |
| `POST /api/folder/init-repository` | Initialize git in a folder |
| `POST /api/folder/clone-repository` | Clone a repository into a child folder |
| `POST /api/repo/parent-folder` | Leave the current repository view and browse its parent folder |

---

## License

MIT — see [LICENSE](LICENSE).

---

## Contributing

Ideas, questions, bug reports, and pull requests are all welcome. See [Help Shape GitLocal](#help-shape-gitlocal) for where to start, and [CONTRIBUTING.md](CONTRIBUTING.md) for how to make a code change. Please follow the [Code of Conduct](CODE_OF_CONDUCT.md), and report security problems privately per [SECURITY.md](SECURITY.md). Code changes follow the [GitLocal constitution](.specify/memory/constitution.md), including ≥90% branch coverage per file, which CI checks for you.

<!-- readme-pixel:start -->

![](https://prod-worker.vizoalica.dev/v1/pixel.gif?website=522bcab2-d8e5-4707-a290-c631d1527a15&path=/readme)

<!-- readme-pixel:end -->
