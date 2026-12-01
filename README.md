# Pi extensions

This repository is the source of truth for global Pi extensions. Clone it directly to `$HOME/.pi/agent/extensions`; Pi auto-discovers `*.ts` and `*/index.ts` files there.

## Install on a new workstation

Prerequisites: `git`, Pi, and GitHub SSH access to this repository.

```bash
git clone git@github.com:theMladyPan/pi-extensions.git "$HOME/.pi/agent/extensions"
cd "$HOME/.pi/agent/extensions" && npm install   # root deps (e.g. `ignore`)
```

If that directory already exists, do **not** clone over it. Inspect it first:

```bash
git -C "$HOME/.pi/agent/extensions" status
git -C "$HOME/.pi/agent/extensions" pull --ff-only
```

Restart Pi or run `/reload` after syncing.

### Browser Screenshot

The `browser_screenshot` tool needs `uv` and the full Chromium build that matches the locked
Playwright version. From the extensions checkout, run on first setup and after a Playwright upgrade:

```bash
uv run --project browser-screenshot --locked playwright install --no-shell chromium
```

This installs Chromium in Playwright’s cache, not inside Pi. The full build is required to render
PDFs. Each tool call uses a fresh browser profile, not a security sandbox.

## Sync

```bash
git -C "$HOME/.pi/agent/extensions" pull --ff-only
```

`--ff-only` refuses to overwrite local work. Commit, stash, or resolve local changes before pulling.

## Change and publish

```bash
cd "$HOME/.pi/agent/extensions"
git status
git add -A
git commit -m "feat(extensions): describe change"
git push
```

Run the relevant test before publishing:

```bash
uv run --project browser-screenshot --locked python browser-screenshot/test_runner.py
node --test browser-screenshot/test_invoke-runner.mjs
(cd mdrender && node test/test_runner.mjs)
pi --list-models >/dev/null
```

Note: `pi --list-models` does not load extensions. To verify extension
loading without an LLM call, run `pi --mode rpc </dev/null` and check that
it exits cleanly with no stderr output.

`mdrender` needs its own dependencies on a fresh clone:

```bash
(cd mdrender && npm install)
```

## Retired extensions

Each one is tagged `last-seen/<name>` at the commit that still held it, so the tree it lived in is one
`git checkout` away without a branch to keep.

- **`mode-switch/`** — three working modes picked with a key (plan, agent, boss), each with its own brief and, while planning, a narrower tool set. A mode was the extension's own state, and its boss kept a copy of `delegate/orchestrator.md`; a board thread is now given its mode when it is started, and the tool rules live in pi-studio. Last seen: tag `last-seen/mode-switch`.

- **`next-steps/`** — a queue of things to do next, reordered with keys and dispatched one at a time. It refused to open outside a terminal session, so a board thread never saw it, and the board's cards are where a list of what is next lives now. Last seen: tag `last-seen/next-steps`.

- **`stats.ts`** — a footer line with time to the first token and tokens per second. A footer needs a terminal session, and the numbers it showed are on the studio's board already: a rate beside a running thought, and token and cost totals for a thread and for the whole workspace. Last seen: tag `last-seen/stats`.

- **`dashboard/`** — the single-session board, its server and its client page. [pi-studio](https://github.com/theMladyPan/pi-studio) replaced it with a daemon that gives every agent a card and a thread, so the extension, its `board_*` tools and its `docs/roadmap-board.md` plan are gone. The last tree that held them is branch `archive/dashboard-extension` (commit `dac4240`); pi-studio's `bridge/child-bridge.mjs` registers the `board_*` tools for its own threads. Leftover state in `~/.pi/agent/state/dashboard.json` and `~/.pi/agent/state/boards/` is inert.

- **`voice/`** — spoken driving of the console pi: live dictation from the microphone, breadcrumbs read aloud while tools run, and a spoken wrap-up. It registered `alt+s`, `alt+x`, `alt+l` and `/voice`, and it needed a TUI session (`ctx.mode === "tui"`), so a pi-studio thread never got anything from it. Last tree: branch `archive/voice-mode` (commit `06d5868`). What it did, and what a board version would touch, is recorded in pi-studio's `TODO.md`.

- **`delegate.ts`** — a tool that shelled out to a fresh pi process to run one bounded task as a scout, implement, review, chore or architect child, with pre-pass scouts and reviewers. pi-studio now spawns children as board threads with its own role prompts, tool rules and thinking levels, so the extension was a second path to the same place. Last seen: tag `last-seen/delegate` (commit `3f0b0ba`). Its `delegate/orchestrator.md` model routing and workflow are gone with it; the role bodies survive in pi-studio's `prompts/roles/`.

## Notes for Pi agents

- This directory is a Git repository. Check `git status` before edits or pulls.
- Never commit credentials, authentication files, machine settings, session history, caches, or `node_modules`.
- Use `git pull --ff-only`; stop on conflicts or uncommitted changes.
