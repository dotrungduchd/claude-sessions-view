# Claude Sessions

A board for Cursor and VS Code that shows every Claude Code session running on your machine and what each one is doing, in an editor tab.

If you keep several Claude Code sessions open across windows and projects, the board answers three questions at a glance: which session needs you, which one just finished, and which one is still working.

## Contents

- [What it shows](#what-it-shows)
- [Install](#install)
- [Use](#use)
- [Notifications](#notifications)
- [Settings](#settings)
- [How it works](#how-it-works)
- [Limits](#limits)
- [Develop](#develop)
- [Credits](#credits)
- [License](#license)

## What it shows

- **Status of each session**:
  - waiting for your approval;
  - just finished;
  - working;
  - working in the background (shell commands or subagents still running after the turn ended);
  - idle;
  - ended.
- **Each status looks different**:
  - Working: a small spinner, and an orange bar that breathes.
  - Waiting for you: a yellow outline, a background that swells and fades, and a yellow badge.
  - Just finished: a green dot that pings.
  - Background work: a violet bar with a light running along it.
  - Idle: grey and still.
  - The motion stops when the system asks for reduced motion.
- **Grouped by what they need from you**: *Needs you*, *Just finished*, *Running*, *Idle* and *Ended*, in that order, each under a heading with a count. Click a heading to fold its group into one line of names. A session that moves to another group flashes once.
- **Activity over the last 6 hours** as a column chart, one column per 15 minutes, taller when busier. All rows share one time axis at the top, with a dashed *now* line at the right end.
- **Repository badges**: the initials of the repositories whose files the session edited (up to three, latest first), which may differ from the folder the session was opened in. Hover a badge for the repository name. Badges never use red; red only means an error.
- **Character mode** (off by default, in **⚙**): a small animated character stands above the *now* end of each row and acts out the session's status: writing, waving for you, celebrating, a robot for background work, asleep, or waving goodbye. When the system asks for reduced motion, still emoji stand in.
- **Status filters** with a count for each status, including *Background work running*.
- **Jobs**: sessions started with `claude -p` carry a `job` label.
- **Conversation as a chat**:
  - your prompts, including the ones sent while Claude was mid-turn;
  - Claude's last reply, with markdown formatting;
  - earlier exchanges above, if you scroll up;
  - the steps Claude took, hidden until you ask for them.
- **"Just finished" stays** until you press *Mark as seen*, so you do not miss a result by glancing at a session.
- **Edited files** for each session (hidden behind a toggle), with a warning when two sessions edited the same file in the last 6 hours.
- **Tokens used today** per session.
- **Every row the same height**: long status lines are cut with "…", and the full text is in the tooltip.
- **Two layouts**: a single list, or two columns with a resizable splitter (the list on the left, the detail on the right).
- **Ten colour themes**, or follow the editor's theme.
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

After you reinstall over an older version, an open board switches to the new code without a window reload.

Reload the window only in these cases:

- **The extension shell changed** (`extension.ts`, `reload.ts`). The board then shows a one-time message.
- **`package.json` adds a setting or command.** Until the reload, the board keeps a new setting for the current window only.

Reloading a window also restarts the Claude Code sessions running in it, so pick a window without sessions.

Requirements: Cursor, or VS Code 1.85 or newer, and Claude Code on the same machine. Tested on macOS. Spoken notifications need macOS.

## Use

- **Open the board**: run **Claude Sessions: Open board** from the command palette, or click the Claude Sessions item in the status bar.
- **Open a session (list layout)**: click its row. The tooltip on the row says what the click does:
  - the session's Claude Code tab, when the session runs in the Claude Code extension in this window's folder;
  - otherwise, a new window on the session's folder;
  - for a `claude -p` job in this window, its transcript;
  - for an ended session, its chat history.

  The row shows *Opening…* while the tab comes up.
- **Read the chat (list layout)**: press **Chat history** under the row, and **Hide chat history** to close it.
- **Buttons under an open chat**:
  - **Open folder window**: open the session's folder in a new window.
  - **Open transcript**: open the session's transcript file.
  - **Copy session id**: copy the session id.
  - **Session info**: show the session's details.
- **Two-column layout**: click a row to select it. Its chat and buttons, including **Open Claude tab**, show in the right column. Up and down arrows move the selection.
- **The header** keeps the title and two buttons:
  - **ⓘ** shows the summary: the number of sessions in each status, and the tokens used today. Hover to read it, or click to keep it open.
  - **⚙** holds every option:
    - what notifies you, and how;
    - volume;
    - character mode;
    - layout;
    - the side the buttons sit on;
    - theme;
    - language;
    - the time of the last read, and **Reload**.

  **Esc** or a click outside closes the panel.
- **No input from the board**: you cannot approve a request or reply to Claude from the board. Claude Code only takes input in its own tab or terminal, so the board takes you there.

## Notifications

Two events notify you:

- **Finished**: a session ends a turn of 30 seconds or more, or its background work ends.
- **Needs you**: a session starts waiting for your approval.

For each event, choose in **⚙** what it does. You can pick both, one or neither:

- **Popup**: a Cursor/VS Code notification. It has a button to open the session, and one to mute that session for good.
- **Read aloud**: the Mac says *"Work done."* or *"Work needs you."*.
- **Telegram**: a message to your Telegram chat. It is off until you set it up (see below).

More about spoken notifications:

- Several announcements in a row are spoken one after another.
- If speech fails, a chime plays instead.
- The volume slider goes from 10% to 200%. Releasing it plays a sample.

When several windows are open, only one of them notifies.

### Telegram

Set it up in **⚙ → Set up Telegram**. The board asks for three things, then sends a test message:

1. **Bot token**, from [@BotFather](https://t.me/BotFather). Send `/start` to your bot first.
2. **Chat id**: yours comes from [@userinfobot](https://t.me/userinfobot). A group id is negative.
3. **Route**:
   - **Your relay**, for example a Cloudflare Worker. It takes the Bot API's own request, `/bot<token>/sendMessage`, and passes it on to Telegram. Use this where `api.telegram.org` is blocked. Its key is sent in the `X-Proxy-Secret` header.
   - **A proxy**: `socks5://`, `http://` or `https://host:port`, with an optional `user:pass@`. A Telegram MTProto link (`tg://proxy?…&secret=…`) does not work: it only serves the Telegram apps.
   - **Direct** to `api.telegram.org`.

Secrets and limits:

- The bot token, the relay key and the proxy password are kept in the editor's secret store. They are never written to the settings and never shown in logs or errors.
- The settings themselves (chat id, relay, proxy) only come from your own user settings. A repository's `.vscode/settings.json` cannot change where the secrets go.
- A message holds the session's name, its project and its state. It never includes what Claude or you wrote.
- A send that fails before the request leaves the machine is tried up to three times. After that it is only logged.
- **Change** on the same row lets you change the setup or remove it. **Send test** checks the route.

## Settings

The board writes these settings itself. You can also edit them in the settings UI.

| Setting | Default | What it does |
|---|---|---|
| `claudeSessions.claudeDir` | `~/.claude` | Claude config directory to read. |
| `claudeSessions.refreshSeconds` | `5` | How often the board re-reads the session files while it is visible (minimum 2). |
| `claudeSessions.notifyEvents` | popup and read-aloud `true`, Telegram `false` | Per event and channel: keys `done.popup`, `done.sound`, `done.telegram`, `waiting.popup`, `waiting.sound`, `waiting.telegram`. |
| `claudeSessions.telegram.chatId` | empty | Telegram chat that gets the messages. Set up on the board. |
| `claudeSessions.telegram.relay` | empty | Your relay's address (`https://…`), if messages go through one. |
| `claudeSessions.telegram.proxy` | empty | Proxy for Telegram, if messages go through one. The password is not kept here. |
| `claudeSessions.soundVolume` | `1` | Volume of the spoken notification: `0.1` (quiet) to `2` (loud). |
| `claudeSessions.notifyMuted` | `[]` | Session names or ids that never notify. |
| `claudeSessions.language` | `auto` | `auto` (the editor's language), `en` or `vi`. |
| `claudeSessions.theme` | `auto` | `auto` (the editor's theme), `fog`, `daylight`, `midnight`, `forest`, `dusk`, `graphite`, `ocean`, `ember`, `plum` or `contrast`. |
| `claudeSessions.notify`, `claudeSessions.sound` | `true` | Older on/off switches. They apply only until `notifyEvents` is set. |

These settings stay in the board itself, not in the editor settings:

- the layout;
- the side the buttons sit on;
- which chats are open;
- what you marked as seen.

## How it works

The extension reads local files. It writes only small files in the system temp directory:
- the token totals cache and each window's open Claude tabs, readable by your user only;
- a marker per notification, so that only one window notifies;
- the spoken notification's sound file, removed once played.

Its only network call is the Telegram message, and only once you have set Telegram up.

- `~/.claude/sessions/<pid>.json` gives each running session's id, folder, name and status (`busy`, `idle` or `waiting`).
  - The board checks that the process is still alive and is the same process; a reused pid counts as ended.
  - It never reads the `*.key` files in that directory.
- `~/.claude/projects/<project>/<session>.jsonl` is the transcript: prompts, replies, tool calls, edited files and token usage. It is read incrementally, so only new lines are parsed on each refresh.
- Subagent transcripts and `ps` output show background work that is still running after a turn ends.
- The character pictures are bundled with the extension and loaded from its own folder.
- To open a session, the board calls the Claude Code extension's `claude-vscode.editor.open` command with the session id.
- Spoken notifications use macOS `say` and `afplay`.

## Limits

- These files are Claude Code's internal format, not a public API. A Claude Code update can change them and break parts of the board.
- The board only sees sessions on the machine it runs on.
- Status comes from Claude Code itself, so it is only as fresh as Claude Code's own writes, plus the refresh interval.
- A Claude tab opens as fast as the Claude Code extension shows it. The board only asks it to.

## Develop

```bash
npm install
npm test          # compiles, then runs the unit tests with node --test
npm run build     # compile only, to out/
```

The code lives in `src/`:

- `extension.ts` is the shell: it registers the command and the board tab, and swaps in new code from `app.js` when you reinstall.
- `reload.ts` does that swap.
- `app.ts` is the running app:
  - the board tab;
  - status bar;
  - notifications and speech;
  - settings;
  - opening sessions.
- `sessions.ts` reads and parses the session files.
- `notify.ts` decides when to notify, and what is spoken.
- `webview.ts` builds the board page.

`media/buddies/` holds the character pictures (see [Credits](#credits)).

The tests in `test/` cover the parser, the notification rules, and the page script, which they run in a sandbox with a fake DOM.

## Credits

The character pictures in `media/buddies/` are from [Noto Animated Emoji](https://googlefonts.github.io/noto-emoji-animation/) by Google, licensed under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). They were scaled down to 96 px and re-encoded as WebP; `dead.webp` is the first frame of the waving hand. The emoji used (also the still fallback): ✍️ busy, 👋 waiting, 🥳 done, 🤖 background work, 😴 idle.

## License

[MIT](LICENSE)
