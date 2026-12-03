# Claude Sessions

A board for Cursor and VS Code that shows every Claude Code session running on your machine and what each one is doing, in an editor tab.

If you keep several Claude Code sessions open across windows and projects, the board answers three questions at a glance: which session needs you, which one just finished, and which one is still working.

## Contents

- [What it shows](#what-it-shows)
- [Install](#install)
- [Use](#use)
- [Settings](#settings)
- [How it works](#how-it-works)
- [Limits](#limits)
- [Develop](#develop)
- [License](#license)

## What it shows

- **Status of each session**: waiting for your approval, just finished, working, working in the background (shell commands or subagents still running after the turn ended), idle, or ended.
- **Priority order**: sessions that need you come first, then the ones that just finished, then the ones that are working.
- **Status filters** with a count for each status.
- **Conversation as a chat**: your prompts (including the ones sent while Claude was mid-turn) and Claude's last reply, with markdown formatting. Scroll up to read earlier exchanges. The steps Claude took are hidden until you ask for them.
- **"Just finished" stays** until you press *Mark as seen*, so you do not miss a result by glancing at a session.
- **Notifications** when a session finishes a turn of 30 seconds or more, or starts waiting for approval. When several windows are open, only one of them notifies.
- **Edited files** for each session (hidden behind a toggle), with a warning when two sessions edited the same file in the last 6 hours.
- **Tokens used today** per session, with a small activity chart.
- **Two layouts**: a single list, or two columns with a resizable splitter (the list on the left, the detail on the right).
- **Six colour themes**, or follow the editor's theme.
- **English and Vietnamese** interface.

## Install

The extension is not on a marketplace. Build it from source:

```bash
git clone https://github.com/dotrungduchd/claude-sessions-view.git
cd claude-sessions-view
npm install
npm run package                      # writes claude-sessions-view.vsix
cursor --install-extension claude-sessions-view.vsix --force
# or: code --install-extension claude-sessions-view.vsix --force
```

After you reinstall over an older version, reload the window that shows the board so the new code loads. Reloading a window also restarts the Claude Code sessions running in it, so pick a window without sessions.

Requirements: Cursor, or VS Code 1.85 or newer, and Claude Code on the same machine. Tested on macOS.

## Use

- Run **Claude Sessions: Open board** from the command palette, or click the Claude Sessions item in the status bar.
- Click a session to open its detail. The buttons under the chat:
  - **Open Claude tab** brings up the session's Claude Code tab. This works when the session runs in the Claude Code extension in the current window's folder.
  - **Open folder window** opens the session's working folder in a new window.
  - **Open transcript** opens the session's transcript file.
  - **Copy session id** copies the session id.
- You cannot approve a request or reply to Claude from the board. Claude Code only takes input in its own tab or terminal, so the board takes you there.

## Settings

| Setting | Default | What it does |
|---|---|---|
| `claudeSessions.claudeDir` | `~/.claude` | Claude config directory to read. |
| `claudeSessions.refreshSeconds` | `5` | How often the board re-reads the session files while it is visible (minimum 2). |
| `claudeSessions.notify` | `true` | Notify when a session finishes or waits for approval. |
| `claudeSessions.notifyMuted` | `[]` | Session names or ids that never notify. |
| `claudeSessions.language` | `auto` | `auto` (the editor's language), `en` or `vi`. |
| `claudeSessions.theme` | `auto` | `auto` (the editor's theme), `fog`, `daylight`, `midnight`, `forest`, `dusk` or `contrast`. |

## How it works

The extension only reads local files. It makes no network calls and sends nothing anywhere.

- `~/.claude/sessions/<pid>.json` gives each running session's id, folder, name and status (`busy`, `idle` or `waiting`). The board checks that the process is still alive and is the same process (a reused pid counts as ended). It never reads the `*.key` files in that directory.
- `~/.claude/projects/<project>/<session>.jsonl` is the transcript: prompts, replies, tool calls, edited files and token usage. It is read incrementally, so only new lines are parsed on each refresh.
- Subagent transcripts and `ps` output show background work that is still running after a turn ends.

## Limits

- These files are Claude Code's internal format, not a public API. A Claude Code update can change them and break parts of the board.
- The board only sees sessions on the machine it runs on.
- Status comes from Claude Code itself, so it is only as fresh as Claude Code's own writes, plus the refresh interval.

## Develop

```bash
npm install
npm test          # compiles, then runs the unit tests with node --test
npm run build     # compile only, to out/
```

The code lives in `src/`:

- `sessions.ts` reads and parses the session files.
- `notify.ts` decides when to notify.
- `extension.ts` holds the commands, status bar and webview host.
- `webview.ts` builds the board page.

The tests in `test/` cover the parser, the notification rules, and the page script, which they run in a sandbox with a fake DOM.

## License

[MIT](LICENSE)
