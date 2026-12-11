import * as crypto from 'crypto';

/**
 * The board page. Two layouts: a list whose rows open in place, and two
 * columns (sessions left, the selected session's detail right, resizable).
 * Colours come from the editor theme (--vscode-*), so it follows light / dark /
 * high contrast. The CSP allows no inline style attributes: sizes are classes
 * or CSS variables set from script.
 */
export function boardHtml(cspSource: string, lang: 'vi' | 'en' = 'vi', theme = 'auto', media = ''): string {
  theme = /^[a-z]+$/.test(theme) ? theme : 'auto';
  // Where the bundled pictures are (a webview URI); empty = draw the characters as plain emoji.
  media = /^[\w.+-]+:[^"'<>\s\\]*$/.test(media) ? media.replace(/\/$/, '') : '';
  const nonce = crypto.randomBytes(16).toString('base64');
  return /* html */ `<!doctype html>
<html lang="${lang}" data-theme="${theme}">
<head>
<meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src ${cspSource}; style-src ${cspSource} 'nonce-${nonce}'; script-src 'nonce-${nonce}';">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Claude Sessions</title>
<style nonce="${nonce}">
  /* App colour tokens. "auto" maps them to Cursor's theme; data-theme picks one of ours. */
  :root {
    --bg: var(--vscode-editor-background);
    --fg: var(--vscode-editor-foreground);
    --muted: var(--vscode-descriptionForeground);
    --line: var(--vscode-editorWidget-border, var(--vscode-panel-border, rgba(128,128,128,.25)));
    --hover: var(--vscode-list-hoverBackground);
    --sel: var(--vscode-list-inactiveSelectionBackground, var(--vscode-list-hoverBackground));
    --focus: var(--vscode-focusBorder);
    --btn-bg: var(--vscode-button-background);
    --btn-fg: var(--vscode-button-foreground);
    --btn2-bg: var(--vscode-button-secondaryBackground);
    --btn2-fg: var(--vscode-button-secondaryForeground);
    --btn-border: var(--vscode-button-border, transparent);
    --link: var(--vscode-textLink-foreground);
    --code-bg: var(--vscode-textCodeBlock-background, rgba(128,128,128,.15));
    --busy: var(--vscode-charts-green, #3fb950);
    --idle: var(--muted);
    --dead: var(--vscode-errorForeground);
    --wait: var(--vscode-editorWarning-foreground, #cca700);
    /* every state its own colour: working orange, just finished green, background work violet, idle grey, waiting yellow, ended red */
    /* not --vscode-charts-orange: it defaults to minimap.findMatchHighlight, which themes make see-through
       (GitLab Midnight: #ad95e929), so the working state came out faint */
    --work: #f0883e;
    --donec: var(--busy);
    --bgw: var(--tool);
    --you: var(--vscode-textLink-foreground, #3794ff);
    --claude: var(--vscode-charts-green, #3fb950);
    --tool: var(--vscode-symbolIcon-functionForeground, var(--vscode-charts-purple, #b180d7));
    --mono: var(--vscode-editor-font-family, ui-monospace, monospace);
    --left: 460px;
  }
  :root[data-theme="auto"] body.vscode-light { --work: #d9580b; }
  :root[data-theme="fog"] { color-scheme: light; --bg: #eef2f5; --fg: #1d2733; --muted: #5f6d7c; --line: #cfd8e0; --hover: #e2e9ef; --sel: #d6e0e9; --focus: #2f6fb0; --btn-bg: #2f6fb0; --btn-fg: #ffffff; --btn2-bg: #dde5ec; --btn2-fg: #1d2733; --link: #2f6fb0; --code-bg: #e2e8ee; --busy: #2e8b57; --wait: #9a7b00; --dead: #c0392b; --you: #2f6fb0; --claude: #2e8b57; --tool: #7a4fbf; --idle: #5f6d7c; --btn-border: transparent; --work: #e0620d; }
  :root[data-theme="daylight"] { color-scheme: light; --bg: #ffffff; --fg: #111827; --muted: #6b7280; --line: #e5e7eb; --hover: #f3f4f6; --sel: #e8eefc; --focus: #2563eb; --btn-bg: #2563eb; --btn-fg: #ffffff; --btn2-bg: #eef0f3; --btn2-fg: #111827; --link: #2563eb; --code-bg: #f3f4f6; --busy: #15803d; --wait: #a16207; --dead: #b91c1c; --you: #2563eb; --claude: #15803d; --tool: #7c3aed; --idle: #6b7280; --btn-border: transparent; --work: #ea580c; }
  :root[data-theme="midnight"] { color-scheme: dark; --bg: #0e1624; --fg: #d7e0ee; --muted: #8393ab; --line: #22324a; --hover: #16223a; --sel: #1c2c47; --focus: #4ea1ff; --btn-bg: #2d6fd6; --btn-fg: #ffffff; --btn2-bg: #1f2d45; --btn2-fg: #d7e0ee; --link: #6cb2ff; --code-bg: #15213a; --busy: #4cc38a; --wait: #f0b44c; --dead: #ff7a7a; --you: #6cb2ff; --claude: #4cc38a; --tool: #c792ea; --idle: #8393ab; --btn-border: transparent; --work: #ff9f5a; }
  :root[data-theme="forest"] { color-scheme: dark; --bg: #141c18; --fg: #d9e3d6; --muted: #8a9c8c; --line: #26342c; --hover: #1b2620; --sel: #22312a; --focus: #9ccf5a; --btn-bg: #5d8f2f; --btn-fg: #ffffff; --btn2-bg: #24332b; --btn2-fg: #d9e3d6; --link: #a7d36b; --code-bg: #1c2822; --busy: #9ccf5a; --wait: #e6c35c; --dead: #f08a6c; --you: #7fc8d6; --claude: #9ccf5a; --tool: #d6a8e0; --idle: #8a9c8c; --btn-border: transparent; --work: #f0a05a; }
  :root[data-theme="dusk"] { color-scheme: dark; --bg: #1c1622; --fg: #ece2ef; --muted: #a294ab; --line: #34283e; --hover: #251d2d; --sel: #2e2338; --focus: #ff8c69; --btn-bg: #d9634a; --btn-fg: #ffffff; --btn2-bg: #2e2338; --btn2-fg: #ece2ef; --link: #ffa48a; --code-bg: #261d2f; --busy: #7fd1a4; --wait: #ffcb6b; --dead: #ff6b81; --you: #ff9e7a; --claude: #7fd1a4; --tool: #c3a6ff; --idle: #a294ab; --btn-border: transparent; --work: #ffa36c; }
  :root[data-theme="graphite"] { color-scheme: dark; --bg: #1b1d21; --fg: #e3e5e8; --muted: #9196a0; --line: #2f3238; --hover: #24272c; --sel: #2c3036; --focus: #8ab4f8; --btn-bg: #3b6fd4; --btn-fg: #ffffff; --btn2-bg: #2a2d33; --btn2-fg: #e3e5e8; --link: #8ab4f8; --code-bg: #23262b; --busy: #5fd08f; --wait: #f2c14e; --dead: #f47174; --you: #8ab4f8; --claude: #5fd08f; --tool: #d4a5f5; --idle: #9196a0; --btn-border: transparent; --work: #ff9f43; }
  :root[data-theme="ocean"] { color-scheme: dark; --bg: #0b1d24; --fg: #d5ecef; --muted: #7fa3ab; --line: #183943; --hover: #11303a; --sel: #164150; --focus: #2fd3c4; --btn-bg: #0f7f78; --btn-fg: #ffffff; --btn2-bg: #143440; --btn2-fg: #d5ecef; --link: #5fe0d3; --code-bg: #102a33; --busy: #6ee7a8; --wait: #ffc857; --dead: #ff7b8a; --you: #5fe0d3; --claude: #9ad1ff; --tool: #c6a4ff; --idle: #7fa3ab; --btn-border: transparent; --work: #ffa260; }
  :root[data-theme="ember"] { color-scheme: dark; --bg: #1a1512; --fg: #f0e6dc; --muted: #a8998b; --line: #33291f; --hover: #241c17; --sel: #2f241c; --focus: #ffa94d; --btn-bg: #b5601a; --btn-fg: #ffffff; --btn2-bg: #2d231b; --btn2-fg: #f0e6dc; --link: #ffb871; --code-bg: #241c16; --busy: #9ccc65; --wait: #ffd54f; --dead: #ff7043; --you: #ffb871; --claude: #9ccc65; --tool: #e1a3ff; --idle: #a8998b; --btn-border: transparent; --work: #ff8a3d; }
  :root[data-theme="plum"] { color-scheme: dark; --bg: #17121f; --fg: #e9e1f5; --muted: #9d90b3; --line: #2e2440; --hover: #201a2c; --sel: #2a2140; --focus: #b388ff; --btn-bg: #6f42e8; --btn-fg: #ffffff; --btn2-bg: #271f38; --btn2-fg: #e9e1f5; --link: #c4a7ff; --code-bg: #211a2e; --busy: #69f0ae; --wait: #ffd740; --dead: #ff6e8a; --you: #c4a7ff; --claude: #69f0ae; --tool: #80d8ff; --idle: #9d90b3; --btn-border: transparent; --work: #ffab70; }
  :root[data-theme="contrast"] { color-scheme: dark; --bg: #000000; --fg: #ffffff; --muted: #c8c8c8; --line: #6b6b6b; --hover: #1f1f1f; --sel: #2a2a2a; --focus: #ffd60a; --btn-bg: #ffd60a; --btn-fg: #000000; --btn2-bg: #2a2a2a; --btn2-fg: #ffffff; --link: #7cc7ff; --code-bg: #161616; --busy: #3ddc84; --wait: #ffd60a; --dead: #ff5c5c; --you: #7cc7ff; --claude: #3ddc84; --tool: #e0a3ff; --idle: #c8c8c8; --btn-border: transparent; --work: #ff9f1a; }
  :root[data-theme="contrast"] .row, :root[data-theme="contrast"] .msg { outline: 1px solid var(--line); }
  * { box-sizing: border-box; }
  html, body { height: 100%; }
  body {
    margin: 0; padding: 24px 32px 0;
    display: flex; flex-direction: column;
    background: var(--bg);
    color: var(--fg);
    font: 13px/1.5 var(--vscode-font-family);
  }
  header { display: flex; align-items: baseline; gap: 16px; flex-wrap: nowrap; margin-bottom: 16px; flex: none; }
  h1 { font-size: 20px; font-weight: 600; margin: 0; letter-spacing: -.01em; flex: none; }
  .summary { color: var(--muted); }
  .opts.infop { white-space: normal; max-width: 320px; min-width: 0; font-size: 12.5px; line-height: 1.5; }
  .summary b { color: var(--work); font-weight: 600; }
  .summary .waitsum { color: var(--wait); font-weight: 600; }
  .tools { flex: none; margin-left: auto; display: flex; align-items: center; gap: 12px; color: var(--muted); font-variant-numeric: tabular-nums; }
  .tools { position: relative; }
  .opts { position: fixed; top: 48px; right: 8px; max-width: calc(100vw - 16px); box-sizing: border-box; z-index: 20; display: grid; grid-template-columns: 1fr; gap: 8px; min-width: 210px;
          padding: 10px; border: 1px solid var(--line); border-radius: 6px; background: var(--bg, #1e1e1e); background-color: var(--vscode-editorWidget-background, var(--bg, #1e1e1e));
          box-shadow: 0 8px 24px rgba(0,0,0,.4); white-space: nowrap; animation: pop .14s ease-out; }
  .opts[hidden] { display: none; }
  .opts > * { justify-self: stretch; }
  .opts .seg { display: flex; }
  .opts .seg button { flex: 1; }
  .opts > select { width: 100%; }
  .orow { display: flex; align-items: center; gap: 8px; }
  .evgrid { display: grid; grid-template-columns: 1fr auto auto auto; gap: 6px 14px; align-items: center; }
  .evgrid input:disabled { cursor: not-allowed; opacity: .45; }
  .tgrow { gap: 8px; }
  .tgst { flex: 1; color: var(--muted); }
  .tgst.on { color: var(--fg); }
  .evh { font-size: 11px; color: var(--muted); text-align: center; }
  .evh.evt { text-align: left; }
  .evl { font-size: 12.5px; color: var(--fg); }
  .evgrid input { justify-self: center; margin: 0; accent-color: var(--btn-bg); cursor: pointer; }
  .cuterow { cursor: pointer; } .cuterow input { margin: 0; accent-color: var(--btn-bg); }
  /* Cute mode: the character leads the name line, before the repository badges (the chart stays clear). */
  .buddy { position: relative; flex: none; align-self: center; width: 22px; height: 22px; font-size: 17px; line-height: 22px; text-align: center;
    transform-origin: 50% 90%; pointer-events: none; }
  .title .buddy { margin-right: -2px; }
  .b-busy { animation: type .5s ease-in-out var(--ph, 0s) infinite; }
  .b-waiting { animation: wave 1.2s ease-in-out var(--ph, 0s) infinite; }
  .b-done { animation: hop 1.2s ease-out var(--ph, 0s) infinite; }
  .b-bg { animation: sway 2.4s ease-in-out var(--ph, 0s) infinite; }
  .b-idle { opacity: .8; }
  .buddy.pic { animation: none; opacity: 1; }
  .buddy.pic.b-dead { opacity: .5; }
  .b-dead { opacity: .45; filter: grayscale(1); }
  .b-idle i { position: absolute; left: 70%; top: -2px; font: 600 9px/1 var(--vscode-font-family, sans-serif); color: var(--muted); font-style: normal; opacity: 0;
    animation: zz 3s ease-out var(--ph, 0s) infinite; }
  .b-idle i + i { left: 85%; animation-delay: calc(var(--ph, 0s) + 1.5s); font-size: 11px; }
  @keyframes type { 50% { transform: translateY(-2px) rotate(-3deg); } }
  @keyframes wave { 0%, 100% { transform: rotate(-10deg); } 50% { transform: rotate(12deg) translateY(-1px); } }
  @keyframes hop { 0%, 60%, 100% { transform: translateY(0) scale(1); } 20% { transform: translateY(-6px) scale(1.08); } 40% { transform: translateY(0) scale(.96, 1.04); } }
  @keyframes sway { 0%, 100% { transform: rotate(-6deg); } 50% { transform: rotate(6deg); } }
  @keyframes zz { 0% { opacity: 0; transform: translate(0, 4px); } 30% { opacity: .9; } 100% { opacity: 0; transform: translate(6px, -12px); } }
  .osep { border: 0; border-top: 1px solid var(--line); margin: 2px 0; }
  .orow > .vol { margin-left: auto; }
  .orow > #clock { margin-right: auto; }
  @keyframes pop { from { opacity: 0; transform: translateY(-4px); } }
  /* Header icon buttons: quiet line icons, a soft square on hover, filled while their panel is open. */
  .ib { display: inline-grid; place-items: center; width: 28px; height: 28px; padding: 0; border: 1px solid transparent; border-radius: 7px;
    background: none; color: var(--muted); cursor: pointer; transition: background .12s, color .12s, border-color .12s; }
  .ib svg { width: 17px; height: 17px; }
  .ib:hover { color: var(--fg); background: color-mix(in srgb, var(--fg) 8%, transparent); }
  .ib:focus-visible { outline: 1px solid var(--focus); outline-offset: 1px; }
  .ib[aria-expanded="true"] { color: var(--fg); background: color-mix(in srgb, var(--fg) 12%, transparent); border-color: var(--line); }
  /* Tokens over 1 / 7 / 30 days, under the summary. */
  .usage { display: grid; grid-template-columns: auto auto; gap: 2px 16px; margin-top: 8px; padding-top: 8px; border-top: 1px solid var(--line); }
  .usage:empty { display: none; }
  .usage .uh { grid-column: 1 / -1; color: var(--muted); font-size: 11.5px; margin-bottom: 2px; }
  .usage .ul { color: var(--muted); }
  .usage .uv { text-align: right; font-variant-numeric: tabular-nums; font-weight: 600; color: var(--fg); }
  .seg { display: inline-flex; border: 1px solid var(--line); border-radius: 3px; overflow: hidden; }
  .seg button { font: inherit; font-size: 12px; padding: 2px 10px; border: 0; background: none; color: var(--muted); cursor: pointer; }
  .seg button[aria-pressed="true"] { background: var(--btn2-bg); color: var(--btn2-fg); }
  .sel-theme { font: inherit; font-size: 12px; padding: 1px 4px; border-radius: 3px; border: 1px solid var(--line); background: var(--bg); color: var(--fg); }
  .sel-theme:focus-visible { outline: 1px solid var(--focus); }
  .vol { width: 90px; accent-color: var(--btn-bg); cursor: pointer; }
  .vol:disabled { opacity: .4; cursor: default; }
  .volv { min-width: 3.2em; text-align: right; font-size: 12px; color: var(--muted); font-variant-numeric: tabular-nums; }
  #clock { font-size: 10px; opacity: .6; font-variant-numeric: tabular-nums; }
  .seg button:focus-visible { outline: 1px solid var(--focus); outline-offset: -1px; }

  .filters { display: flex; gap: 6px; flex-wrap: wrap; margin: -6px 0 12px; flex: none; }
  .chip { font: inherit; font-size: 12px; padding: 1px 10px; border-radius: 12px; cursor: pointer; border: 1px solid var(--line); background: none; color: var(--fg); }
  .chip .n { color: var(--muted); margin-left: 2px; }
  .chip[aria-pressed="true"] { background: var(--btn2-bg); color: var(--btn2-fg); border-color: transparent; }
  .chip.waiting { border-color: color-mix(in srgb, var(--wait) 60%, transparent); }
  .chip.waiting .n { color: var(--wait); font-weight: 600; }
  .chip.done { border-color: color-mix(in srgb, var(--donec) 60%, transparent); }
  .chip.done .n { color: var(--donec); font-weight: 600; }
  .chip.bg { border-color: color-mix(in srgb, var(--bgw) 60%, transparent); }
  .chip.bg .n { color: var(--bgw); font-weight: 600; }
  .chip.busy .n { color: var(--work); font-weight: 600; }
  .chip:focus-visible { outline: 1px solid var(--focus); outline-offset: 1px; }
  #app { flex: 1; min-height: 0; }
  #app.list { overflow: auto; padding-bottom: 40px; }
  #app.list #splitter, #app.list #right { display: none; }
  #app.split { display: grid; grid-template-columns: var(--left) 7px minmax(0, 1fr); }
  #left { min-width: 0; container-type: inline-size; }
  #app.split #left, #app.split #right { overflow: auto; padding-bottom: 32px; }
  #app.split #right { padding-left: 20px; }
  #splitter { cursor: col-resize; position: relative; touch-action: none; }
  #splitter::after { content: ''; position: absolute; top: 0; bottom: 0; left: 3px; width: 1px; background: var(--line); }
  #splitter:hover::after, #splitter.drag::after, #splitter:focus-visible::after { left: 2px; width: 3px; background: var(--focus); }
  #splitter:focus-visible { outline: none; }
  body.dragging { user-select: none; cursor: col-resize; }

  ol { list-style: none; margin: 0; padding: 0; max-width: 1180px; border-top: 1px solid var(--line); }
  #list > li { border-bottom: 1px solid var(--line); }
  .row {
    display: grid; grid-template-columns: 4px minmax(0, 1.15fr) minmax(150px, 1fr) 190px; gap: 0 18px; align-items: center;
    width: 100%; padding: 12px 12px 12px 0; text-align: left; color: inherit; font: inherit;
    background: none; border: 0; cursor: pointer;
  }
  .row.nc { grid-template-columns: 4px minmax(0, 1fr) 190px; } /* chart off: its column goes to the name and question */
  /* The row and its button bar light up together, so the buttons sit inside the hover, not on its edge. */
  li:hover > .row, li:hover > .quick { background: var(--hover); }
  .row.opening { cursor: progress; }
  .row.opening .state .t { color: var(--link); }
  .row:focus-visible { outline: 1px solid var(--focus); outline-offset: -1px; }
  #app.split li.sel > .row { background: var(--sel); }
  .mark { align-self: stretch; border-radius: 2px; background: var(--idle); opacity: .35; }
  li.busy .mark { background: var(--work); opacity: 1; animation: breathe 2.4s ease-in-out var(--ph, 0s) infinite; }
  li.dead .mark { background: var(--dead); opacity: .8; }
  li.waiting .mark, li.conf .mark { background: var(--wait); animation: none; opacity: 1; }
  li.bg .mark { background: var(--bgw); opacity: .8; }
  li.done .mark { background: var(--donec); opacity: 1; animation: none; }
  li.done > .row { background: color-mix(in srgb, var(--donec) 9%, transparent); }
  li.done .name::after { content: ''; display: inline-block; width: 7px; height: 7px; margin-left: 7px; border-radius: 50%; background: var(--donec); vertical-align: middle; }
  li.waiting > .row { background: color-mix(in srgb, var(--wait) 10%, transparent); }
  /* Working sessions stand out; plain idle ones step back (clear again on hover or when selected). */
  li.busy > .row, li.busy > .quick { background: color-mix(in srgb, var(--work) 7%, transparent); }
  li.bg > .row, li.bg > .quick { background: color-mix(in srgb, var(--bgw) 5%, transparent); }
  li.idle:not(.done):not(.bg):not(.sel):not(.scr-focus) > .row .main,
  li.idle:not(.done):not(.bg):not(.sel):not(.scr-focus) > .row .state,
  li.idle:not(.done):not(.bg):not(.sel):not(.scr-focus) > .row .lane { opacity: .55; transition: opacity .15s; }
  li.idle:not(.done):not(.bg):hover > .row .main,
  li.idle:not(.done):not(.bg):hover > .row .state,
  li.idle:not(.done):not(.bg):hover > .row .lane { opacity: 1; }
  @keyframes breathe { 50% { opacity: .45; } }
  /* State motion. Every period divides 12 s and starts at --ph (set from the clock on each draw), so a redraw
     of the list never restarts a loop. */
  .busy .state .s::before, .busy > .dhead .s::before { content: ''; display: inline-block; width: 8px; height: 8px; margin-right: 6px; vertical-align: -1px;
    border: 1.5px solid currentColor; border-right-color: transparent; border-radius: 50%; animation: spin 1.2s linear var(--ph, 0s) infinite; }
  li.waiting .mark { animation: callout 1.5s ease-out var(--ph, 0s) infinite; }
  .waiting .state .s, .waiting > .dhead .s { animation: blink 1.5s ease-in-out var(--ph, 0s) infinite; }
  li.done .name::after { animation: ping 3s ease-out var(--ph, 0s) infinite; }
  li.bg .mark { background: linear-gradient(180deg, var(--bgw), color-mix(in srgb, var(--bgw) 25%, transparent), var(--bgw)); background-size: 100% 200%;
    opacity: 1; animation: flow 3s linear var(--ph, 0s) infinite; }
  @keyframes spin { to { transform: rotate(360deg); } }
  @keyframes callout { 0% { box-shadow: 0 0 0 0 color-mix(in srgb, var(--wait) 70%, transparent); } 70%, 100% { box-shadow: 0 0 0 5px transparent; } }
  @keyframes blink { 50% { opacity: .55; } }
  @keyframes ping { 0% { box-shadow: 0 0 0 0 color-mix(in srgb, var(--donec) 70%, transparent); } 40%, 100% { box-shadow: 0 0 0 5px transparent; } }
  @keyframes flow { to { background-position: 0 200%; } }

  .main { min-width: 0; }
  .title { display: flex; align-items: baseline; gap: 10px; min-width: 0; }
  .title .pb + .pb { margin-left: -6px; }
  .name { font-size: 14px; font-weight: 600; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  /* On screen: the editor's focus colour (no state uses it). Viewing: a ring and a pill; shown elsewhere: a faint eye. */
  .scr { display: inline-flex; align-items: center; gap: 4px; flex: none; align-self: center; color: var(--muted); font-size: 11px; line-height: 18px; }
  .scr svg { width: 14px; height: 14px; }
  /* --view: the "viewing" colour. Our themes: their (vivid) focus colour; auto: a bright blue, Cursor's own focus border is too dim. */
  :root { --view: var(--focus); }
  :root[data-theme="auto"] { --view: #3ea6ff; }
  :root[data-theme="auto"] body.vscode-light { --view: #0b63ce; }
  .scr.v { color: color-mix(in srgb, var(--view) 75%, var(--muted)); }
  .jobtag { font-family: var(--mono); font-size: 10.5px; padding: 0 5px; margin-right: 6px; border: 1px solid var(--muted); border-radius: 3px; color: var(--muted); }
  .proj { font-family: var(--mono); font-size: 11.5px; color: var(--muted); white-space: nowrap; }
  /* Project badge: the project's initials in its own colour, the same in every row and window. No red: red means an error. */
  .pb { flex: none; align-self: center; min-width: 22px; padding: 1px 4px; border-radius: 4px; text-align: center; font-size: 9.5px; font-weight: 700;
    letter-spacing: .02em; color: var(--ph-c); background: color-mix(in srgb, var(--ph-c) 18%, transparent); box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--ph-c) 35%, transparent); }
  ${['#6cc3d5', '#f0a35c', '#d9c14a', '#7fcf6e', '#45c4b0', '#5fb3e8', '#7c8cf0', '#b07cf0', '#e27ac8', '#9aa5b4'].map((c, i) => `.pb.ph${i} { --ph-c: ${c}; }`).join('\n  ')}
  :root[data-theme="fog"] .pb, :root[data-theme="daylight"] .pb, :root[data-theme="auto"] body.vscode-light .pb { color: color-mix(in srgb, var(--ph-c) 60%, #000); }
  /* Busy now: a light runs along the ribbon's last piece, into the "now" line. */
  li.busy .rib i.nw { background-image: linear-gradient(90deg, transparent 0%, rgba(255, 255, 255, .55) 50%, transparent 100%); background-size: 200% 100%;
    background-repeat: no-repeat; animation: shine 1.2s linear var(--ph, 0s) infinite; }
  @keyframes shine { from { background-position: 200% 0; } to { background-position: -100% 0; } }
  /* A session that just moved to another group flashes once, so the change is seen. */
  li.flash.flash > .row { animation: flash 1.4s ease-out 1; } /* doubled class: wins over the waiting pulse, defined later */
  @keyframes flash { 0% { box-shadow: inset 0 0 0 2px var(--c); background: color-mix(in srgb, var(--c) 30%, transparent); } 100% { box-shadow: inset 0 0 0 2px transparent; } }
  .grph svg { flex: none; width: 14px; height: 14px; color: var(--gc, var(--muted)); transform: translateY(2px); }
  .prompt, .action { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .prompt { margin-top: 2px; color: var(--you); }
  .prompt::before { content: '“'; color: var(--muted); }
  .prompt::after { content: '”'; color: var(--muted); }
  .action { font-family: var(--mono); font-size: 11.5px; color: var(--muted); margin-top: 1px; }
  li.dead .name, li.dead .prompt { color: var(--muted); }
  .conflict { color: var(--wait); font-size: 12px; margin-top: 2px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }

  /* The timeline: every row shares one 6-hour axis ending at "now" (the dashed line); each 15-minute slot with
     activity is a piece of the ribbon, darker when busier; the dot at "now" is the session's state. */
  li { --c: var(--idle); }
  li.busy { --c: var(--work); } li.waiting { --c: var(--wait); } li.done { --c: var(--donec); } li.bg { --c: var(--bgw); } li.dead { --c: var(--dead); }
  .lane { position: relative; align-self: stretch; display: flex; align-items: center; }
  .lane::before { content: ''; position: absolute; right: 6px; top: -12px; bottom: -12px; border-right: 1px dashed var(--line); }
  .rib { position: relative; flex: 1; display: grid; grid-template-columns: repeat(24, minmax(0, 1fr)); gap: 2px; align-items: end; height: 30px;
    margin-right: 14px; border-bottom: 1px solid var(--line); }
  .rib i { position: relative; background: var(--c); opacity: .85; border-radius: 1px 1px 0 0; }
  .rib i.z { height: 2px; background: var(--idle); opacity: .18; }
  ${Array.from({ length: 10 }, (_, i) => `.rib i.h${i + 1} { height: ${(i + 1) * 10}%; }`).join('\n  ')}
  .lane::after { content: ''; position: absolute; right: 1px; top: 50%; width: 11px; height: 11px; margin-top: -5.5px; border-radius: 50%;
    background: var(--c); box-shadow: 0 0 0 3px var(--bg); }
  li.dead .lane::after { background: var(--bg); border: 1.5px solid var(--dead); box-sizing: border-box; }
  li.waiting .lane::after { animation: tipglow 2.4s ease-in-out var(--ph, 0s) infinite; }
  li.busy .lane::after { animation: breathe 2.4s ease-in-out var(--ph, 0s) infinite; }
  @keyframes tipglow { 50% { box-shadow: 0 0 0 3px var(--bg), 0 0 10px 4px color-mix(in srgb, var(--wait) 65%, transparent); } }
  /* The shared axis above the list: hours, and "now" over the dashed line. */
  li.axisrow > .row { cursor: default; padding-top: 0; padding-bottom: 6px; background: none !important; border-bottom: 1px solid var(--line); }
  li.axisrow .lane::before, li.axisrow .lane::after { display: none; }
  .rib.ax { border-bottom: 0; height: auto; align-items: center; }
  .rib.ax b { font-weight: 400; font-size: 10.5px; color: var(--muted); white-space: nowrap; }
  ${Array.from({ length: 24 }, (_, i) => `.rib.ax b.c${i + 1} { grid-column: ${i + 1}; }`).join('\n  ')}
  .axnow { font-size: 10.5px; color: var(--fg); justify-self: start; margin-left: -14px; }
  /* Group headings: what needs you, what just finished, what runs, what rests. A click folds a group. */
  li.grp { margin-top: 14px; }
  li.grp:first-child, li.axisrow + li.grp { margin-top: 6px; }
  .grph { display: flex; align-items: baseline; gap: 8px; width: 100%; padding: 4px 0 6px; border: 0; background: none; color: var(--fg); font: inherit;
    font-size: 13px; font-weight: 600; text-align: left; cursor: pointer; }
  .grph .n { font-weight: 600; color: var(--gc, var(--muted)); font-variant-numeric: tabular-nums; }
  .grph::before { content: ''; width: 0; height: 0; border: 4px solid transparent; border-top-color: var(--muted); transform: translateY(2px); transition: transform .12s; }
  .grph[aria-expanded="false"]::before { transform: rotate(-90deg) translate(-1px, 2px); }
  .grph:focus-visible { outline: 1px solid var(--focus); }
  li.g-need { --gc: var(--wait); } li.g-done { --gc: var(--donec); } li.g-run { --gc: var(--work); }
  li.grpmini { padding: 2px 0 8px 16px; color: var(--muted); font-size: 12.5px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  li.grpmini b { color: var(--fg); font-weight: 500; opacity: .8; }

  .state { text-align: right; font-variant-numeric: tabular-nums; }
  .state .s { font-weight: 600; }
  .busy .state .s, .busy > .dhead .s { color: var(--work); }
  .bg .state .s, .bg > .dhead .s { color: var(--bgw); }
  .waiting .state .s, .waiting > .dhead .s { color: var(--wait); }
  .done .state .s, .done > .dhead .s { color: var(--donec); }
  .dead .state .s, .dead > .dhead .s { color: var(--dead); }
  .state .t { color: var(--muted); font-size: 12px; }
  .state { min-width: 0; }
  .state > div { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; } /* one line each: every row the same height; the full text is the tooltip */
  .tok { color: var(--muted); font-size: 11.5px; }

  .more { padding: 4px 12px 16px 22px; }
  /* Buttons under a closed row (list layout); same tint as the row above it. */
  /* Right-aligned, the way-in button last: Open Claude tab lines up in one column down the list. */
  .quick { display: flex; flex-wrap: wrap; justify-content: flex-end; align-items: center; gap: 8px; padding: 4px 16px 14px 22px; }
  li.done > .quick { background: color-mix(in srgb, var(--donec) 9%, transparent); }
  .quick button.b.go { font-weight: 600; padding: 3px 14px; }
  li.waiting > .quick { background: color-mix(in srgb, var(--wait) 10%, transparent); }
  .dhead { display: flex; align-items: baseline; gap: 12px; flex-wrap: wrap; margin: 4px 0 14px; }
  .dhead h2 { font-size: 17px; font-weight: 600; margin: 0; }
  .dhead .s { font-weight: 600; }
  .dhead .t { color: var(--muted); }
  .detail dl { display: grid; grid-template-columns: 130px minmax(0, 1fr); gap: 4px 16px; margin: 0 0 14px; }
  .detail dt { color: var(--muted); }
  .detail dd { margin: 0; overflow-wrap: anywhere; }
  .detail dd.mono { font-family: var(--mono); font-size: 12px; }
  .detail .t { color: var(--muted); font-size: 11.5px; }

  .convo { margin: 0 0 16px; max-width: 900px; }
  .turn { margin: 0 0 10px; padding: 8px 12px; border-left: 3px solid var(--line); border-radius: 0 4px 4px 0; }
  .turn .who { font-size: 11.5px; color: var(--muted); margin-bottom: 2px; }
  /* The person's question stands out; Claude's reply is calmer; steps are muted. */
  .turn.you { border-left-color: var(--you); background: color-mix(in srgb, var(--you) 13%, transparent); }
  .turn.you .who { color: var(--you); font-weight: 600; }
  .turn.claude { border-left-color: color-mix(in srgb, var(--claude) 70%, transparent); background: color-mix(in srgb, var(--claude) 6%, transparent); }
  .turn.claude .who { color: var(--claude); font-weight: 600; }
  .turn.pending { border-left-color: var(--line); }
  /* Chat */
  .chat { display: flex; flex-direction: column; gap: 10px; overflow-y: auto; padding: 12px 4px 12px 0; border-top: 1px solid var(--line); max-height: clamp(220px, 40vh, 420px); }
  #app.split #right { display: flex; flex-direction: column; overflow: hidden; padding-bottom: 0; }
  #app.split #detail { flex: 1; min-height: 0; display: flex; flex-direction: column; }
  #app.split .detail { flex: 1; min-height: 0; display: flex; flex-direction: column; }
  #app.split .detail .chat { flex: 1; min-height: 0; max-height: none; }
  #app.split .info { max-height: 40vh; overflow: auto; flex: none; }
  .actions { margin: 10px 0 12px; flex: none; }
  .info { margin-bottom: 8px; }
  .msg { max-width: 88%; padding: 8px 12px; border-radius: 10px; }
  .msg .who { font-size: 11px; color: var(--muted); margin-bottom: 3px; display: flex; gap: 8px; }
  .msg .who .at { font-weight: normal; color: var(--muted); }
  .msg.you { align-self: flex-end; background: color-mix(in srgb, var(--you) 22%, transparent); border: 1px solid color-mix(in srgb, var(--you) 45%, transparent); border-bottom-right-radius: 3px; }
  .msg.you .who { color: var(--you); font-weight: 600; justify-content: flex-end; }
  .msg.you .txt p:first-child { font-weight: 600; }
  .msg.claude { align-self: flex-start; background: color-mix(in srgb, var(--claude) 7%, transparent); border: 1px solid color-mix(in srgb, var(--claude) 25%, transparent); border-bottom-left-radius: 3px; }
  .msg.claude .who { color: var(--claude); font-weight: 600; }
  .msg.pending { color: var(--muted); font-style: italic; }
  .msg.step { max-width: 100%; padding: 4px 10px; background: none; border-style: dashed; }
  .chatsteps { align-self: flex-start; color: var(--muted); font-size: 11.5px; padding-left: 4px; }
  .chatnote { align-self: center; color: var(--muted); font-size: 11.5px; }
  .chat .steps { align-self: stretch; margin: 0; }
  .histbar { margin-top: 10px; }
  .hist { margin-top: 10px; }
  .hist .ex { padding: 10px 0 4px; border-top: 1px solid var(--line); opacity: .92; }
  .hist .exsteps { margin: -4px 0 6px 15px; }
  .turn.you .txt { font-weight: 600; }
  .txt { overflow-wrap: anywhere; }
  .txt p { margin: 0 0 8px; }
  .txt p:last-child { margin-bottom: 0; }
  .txt h4 { font-size: 13px; font-weight: 600; margin: 10px 0 4px; }
  .txt ul, .txt ol { margin: 0 0 8px; padding-left: 20px; }
  .txt li { margin: 1px 0; }
  .txt li.i1 { margin-left: 18px; }
  .txt li.i2 { margin-left: 36px; }
  .txt code { font-family: var(--mono); font-size: 12px; padding: 0 3px; border-radius: 3px; background: var(--code-bg); }
  .txt pre { margin: 0 0 8px; padding: 8px 10px; overflow: auto; border-radius: 3px; background: var(--code-bg); }
  .txt pre code { padding: 0; background: none; white-space: pre; }
  .txt table { border-collapse: collapse; margin: 0 0 8px; font-size: 12.5px; }
  .txt th, .txt td { border: 1px solid var(--line); padding: 3px 8px; text-align: left; vertical-align: top; }
  .txt th { font-weight: 600; }
  .txt blockquote { margin: 0 0 8px; padding-left: 10px; border-left: 2px solid var(--line); color: var(--muted); }
  .turn.you .txt { font-weight: normal; }
  .turn.you .txt p:first-child { font-weight: 600; }
  .turn.pending .txt { color: var(--muted); font-style: italic; }
  .steps { margin: 8px 0 0; padding: 8px 0 0 12px; border-left: 1px dashed var(--line); }
  .steps .turn { margin-bottom: 6px; padding: 4px 10px; background: none; }
  .steps .turn .who { font-weight: normal; }
  .steps .tool { margin: 0 0 3px; font-family: var(--mono); font-size: 11.5px; color: var(--muted); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .steps .tool .tn { color: var(--tool); font-weight: 600; }
  .txt h4 { color: var(--you); }
  .txt th { background: color-mix(in srgb, var(--you) 10%, transparent); }
  .txt b { color: var(--fg); }

  .files { list-style: none; margin: 6px 0 0; padding: 0; }
  .files li { display: block; }
  .files button { font-family: var(--mono); font-size: 12px; color: var(--link); background: none; border: 0; padding: 0; cursor: pointer; text-align: left; overflow-wrap: anywhere; }
  .files button:hover { text-decoration: underline; }
  .files button:focus-visible { outline: 1px solid var(--focus); }
  .files .hot button { color: var(--wait); }
  .files .t { margin-left: 8px; white-space: nowrap; }

  .actions { display: flex; gap: 8px; flex-wrap: wrap; }
  /* Button side (header toggle): the way in (Open Claude tab) always sits at the outer end of its row. */
  #app:not(.btnleft) .actions { justify-content: flex-end; }
  #app:not(.btnleft) .actions [data-act="openSession"] { order: 1; }
  #app.btnleft .quick { justify-content: flex-start; }
  #app.btnleft .quick .go, #app.btnleft .actions [data-act="openSession"] { order: -1; }
  button.b {
    font: inherit; padding: 4px 12px; border-radius: 2px; cursor: pointer;
    color: var(--btn2-fg); background: var(--btn2-bg);
    border: 1px solid var(--btn-border);
  }
  button.b.seenbtn { color: var(--donec); background: color-mix(in srgb, var(--donec) 16%, transparent); border-color: color-mix(in srgb, var(--donec) 70%, transparent); font-weight: 600; }
  button.b.small { padding: 1px 10px; font-size: 12px; }
  button.b.primary { color: var(--btn-fg); background: var(--btn-bg); }
  button.b:hover { filter: brightness(1.1); }
  button.b.stop { color: var(--dead); border-color: color-mix(in srgb, var(--dead) 45%, transparent); margin-left: 8px; }
  button.b.stop:hover { background: color-mix(in srgb, var(--dead) 12%, transparent); }
  button.b:focus-visible { outline: 1px solid var(--focus); outline-offset: 2px; }
  .empty, .err { color: var(--muted); padding: 24px 0; max-width: 1180px; }
  .err { color: var(--dead); }
  .nosel { color: var(--muted); padding: 24px 0; }

  /* Narrow list column (two columns, or a narrow tab): drop the activity bars. After the base rules so it wins. */
  @container (max-width: 640px) {
    .row, .row.nc { grid-template-columns: 4px minmax(0, 1fr) 150px; gap: 0 12px; }
    .lane { display: none; }
    li.axisrow { display: none; }
  }
  @media (max-width: 760px) {
    body { padding: 18px 16px 0; }
    .row, .row.nc { grid-template-columns: 4px minmax(0, 1fr) 110px; }
    .lane { display: none; }
    li.axisrow { display: none; }
  }
  /* Waiting for the person: the loudest row. A yellow outline, the background swells and fades, the state
     is a yellow badge that brightens softly — seen at a glance from across the screen. */
  li.waiting > .row, li.waiting > .quick { animation: wantyou 2.4s ease-in-out var(--ph, 0s) infinite; }
  li.waiting { outline: 1px solid color-mix(in srgb, var(--wait) 35%, transparent); outline-offset: -1px; } /* around the row and its buttons */
  /* The session being viewed: a bright ring with a glow and a light tint; wins over the waiting outline. */
  li.scr-focus.scr-focus { outline: 2px solid var(--view); outline-offset: -2px; border-radius: 2px;
    box-shadow: 0 0 0 3px color-mix(in srgb, var(--view) 22%, transparent), 0 0 18px color-mix(in srgb, var(--view) 30%, transparent); position: relative; z-index: 1; }
  li.scr-focus > .row, li.scr-focus > .quick { background-image: linear-gradient(color-mix(in srgb, var(--view) 8%, transparent), color-mix(in srgb, var(--view) 8%, transparent)); }
  li.waiting .state .s, .waiting > .dhead .s { display: inline-block; max-width: 100%; box-sizing: border-box; overflow: hidden; text-overflow: ellipsis;
    padding: 1px 9px; border-radius: 10px; background: color-mix(in srgb, var(--wait) 85%, var(--bg)); color: var(--bg); animation: badge 2.4s ease-in-out var(--ph, 0s) infinite; }
  li.waiting .state > div.s { overflow: hidden; }
  @keyframes wantyou { 0%, 100% { background: color-mix(in srgb, var(--wait) 7%, transparent); } 50% { background: color-mix(in srgb, var(--wait) 14%, transparent); } }
  @keyframes badge { 50% { filter: brightness(1.12); } }
  @media (prefers-reduced-motion: reduce) { *, *::before, *::after { animation: none !important; } }
</style>
</head>
<body>
<header>
  <h1 id="h1"></h1>
  <span class="tools">
    <button class="ib" id="infobtn" aria-expanded="false" aria-controls="infop" aria-haspopup="true"><svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" aria-hidden="true"><circle cx="8" cy="8" r="6.25"></circle><path d="M8 7.25v4"></path><circle cx="8" cy="4.9" r=".55" fill="currentColor" stroke="none"></circle></svg></button>
    <div id="infop" class="opts infop" hidden><span class="summary" id="summary"></span><div class="usage" id="usage"></div></div>
    <button class="ib" id="optsbtn" aria-expanded="false" aria-controls="opts" aria-haspopup="true"><svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" aria-hidden="true"><path d="M2.5 4.5h5.5M11.5 4.5h2M2.5 11.5h2M8 11.5h5.5"></path><circle cx="9.75" cy="4.5" r="1.75"></circle><circle cx="6.25" cy="11.5" r="1.75"></circle></svg></button>
    <div id="opts" class="opts" hidden>
      <div class="evgrid" id="evgrid" role="group">
        <span class="evh evt" id="evh-when"></span><span class="evh" id="evh-popup"></span><span class="evh" id="evh-sound"></span><span class="evh" id="evh-telegram"></span>
        <span class="evl" id="evl-done"></span><input type="checkbox" id="ev-done-popup"><input type="checkbox" id="ev-done-sound"><input type="checkbox" id="ev-done-telegram">
        <span class="evl" id="evl-waiting"></span><input type="checkbox" id="ev-waiting-popup"><input type="checkbox" id="ev-waiting-sound"><input type="checkbox" id="ev-waiting-telegram">
      </div>
      <span class="orow tgrow"><span class="evl tgst" id="tg-st"></span><button class="b small" id="tgset"></button><button class="b small" id="tgtest"></button></span>
      <span class="orow"><button class="b small" id="ntest"></button></span>
      <span class="orow"><span class="evl" id="vol-l"></span><input type="range" id="vol" class="vol" min="0.1" max="2" step="0.05"><span id="volv" class="volv"></span></span>
      <label class="orow cuterow"><input type="checkbox" id="cute"><span class="evl" id="cute-l"></span></label>
      <label class="orow cuterow"><input type="checkbox" id="chart"><span class="evl" id="chart-l"></span></label>
      <label class="orow cuterow"><input type="checkbox" id="replies"><span class="evl" id="replies-l"></span></label>
      <hr class="osep">
      <span class="seg" id="seg-layout" role="group">
        <button id="lay-list" data-layout="list"></button><button id="lay-split" data-layout="split"></button>
      </span>
      <span class="seg" id="seg-align" role="group">
        <button id="al-left" data-align="left"></button><button id="al-right" data-align="right"></button>
      </span>
      <select id="theme" class="sel-theme"></select>
      <span class="seg" id="seg-lang" role="group" aria-label="Language / Ngôn ngữ">
        <button id="lang-vi" data-lang="vi">VI</button><button id="lang-en" data-lang="en">EN</button>
      </span>
      <span class="orow"><span id="clock"></span><button class="b small" id="reload"></button></span>
    </div>
  </span>
</header>
<div id="filters" class="filters" role="group"></div>
<div id="err" class="err" hidden></div>
<main id="app" class="list">
  <section id="left">
    <ol id="list"></ol>
    <div id="empty" class="empty" hidden></div>
  </section>
  <div id="splitter" role="separator" aria-orientation="vertical" aria-valuemin="260" tabindex="0"></div>
  <section id="right"><div id="detail"></div></section>
</main>

<script nonce="${nonce}">
  const vscode = acquireVsCodeApi();
  const MEDIA = ${JSON.stringify(media)};
  const INITIAL_LANG = '${lang}';
  const THEMES = ['auto', 'fog', 'daylight', 'midnight', 'forest', 'dusk', 'graphite', 'ocean', 'ember', 'plum', 'contrast'];
  let theme = THEMES.includes('${theme}') ? '${theme}' : 'auto';
  // How each event tells the person (claudeSessions.notifyEvents), sent with each data message.
  const EVS = ['done', 'waiting'], CHS = ['popup', 'sound', 'telegram'];
  let events = { done: { popup: true, sound: true, telegram: false }, waiting: { popup: true, sound: true, telegram: false } };
  let tgReady = false; // a bot token and a chat id are set (extension side)
  const okVol = (v) => typeof v === 'number' && v >= 0.1 && v <= 2;
  let volume = 1; // claudeSessions.soundVolume: afplay's -v, 1 = the system sound as is
  const state = Object.assign({ open: [], files: [], steps: [], hist: [], layout: 'list', align: 'right', selected: null, leftW: 460, cute: true, chart: false, replies: false }, vscode.getState() || {});
  state.opts = false; state.sum = false; // the panels open on demand, never on load
  const open = new Set(state.open);
  const filesOpen = new Set(state.files);
  const stepsOpen = new Set(state.steps);
  const histOpen = new Set(state.hist);
  const infoOpen = new Set(state.info || []);
  // seen[id] = the idle time the person has looked at; a later idle time = finished and not yet seen.
  const seen = Object.assign({}, state.seen || {});
  let filter = state.filter || 'all';
  const save = () => vscode.setState({ open: [...open], files: [...filesOpen], steps: [...stepsOpen], hist: [...histOpen], info: [...infoOpen], seen, filter, layout: state.layout, align: state.align, collapsed: [...collapsed], cute: !!state.cute, chart: !!state.chart, replies: !!state.replies, selected: state.selected, leftW: state.leftW });
  let data = { now: Date.now(), sessions: [] };
  let receivedAt = Date.now();
  let gotData = false;

  const $ = (id) => document.getElementById(id);
  /* Every visible word, in both languages. Functions get numbers or ALREADY-ESCAPED text. */
  const I18N = {
    vi: {
      locale: 'vi-VN', replyPrefix: 'Trả lời: ', markSeen: 'Đánh dấu đã xem', chatShow: 'Lịch sử chat', cute: 'Nhân vật (vui mắt)', chart: 'Biểu đồ hoạt động 6 giờ', replies: 'Lịch sử chat: chỉ hiện câu trả lời (ẩn các bước)', olderSteps: 'Chữ ở các bước cũ hơn của lượt này đã bị lược', repoTip: (r) => 'Đã sửa code ở ' + r, groups: { need: 'Cần bạn', done: 'Vừa xong', run: 'Đang chạy', idle: 'Rảnh', dead: 'Đã kết thúc' }, opening: 'Đang mở…', chatHide: 'Ẩn lịch sử chat', goTip: { openSession: 'Bấm để mở tab Claude', openFolder: 'Bấm để mở cửa sổ thư mục của session này', openTranscript: 'Bấm để mở file hội thoại', toggleChat: 'Bấm để xem lịch sử chat' }, themeLabel: 'Giao diện',
      themes: { auto: 'Theo Cursor', fog: 'Sương (sáng)', daylight: 'Ban ngày (sáng)', midnight: 'Nửa đêm (tối)', forest: 'Rừng (tối)', dusk: 'Hoàng hôn (tối)', graphite: 'Than chì (tối)', ocean: 'Đại dương (tối)', ember: 'Than hồng (tối)', plum: 'Tím mận (tối)', contrast: 'Tương phản cao' }, title: 'Session Claude Code', layout: 'Bố cục', layList: 'Danh sách', laySplit: 'Hai cột', align: 'Phía đặt nút', optsShow: 'Hiện tuỳ chọn: bố cục, phía nút, giao diện, ngôn ngữ, âm lượng', optsHide: 'Ẩn tuỳ chọn', info: 'Tóm tắt: số session, token hôm nay', alLeft: 'Nút trái', alRight: 'Nút phải',
      reload: 'Đọc lại', reloadTitle: 'Đọc lại ngay', evWhen: 'Báo khi', evPopup: 'Popup', evSound: 'Đọc to', tgOn: 'Telegram: đã cài', tgOff: 'Telegram: chưa cài', tgSetup: 'Cài Telegram', tgChange: 'Đổi', tgTest: 'Gửi thử', tgFirst: 'Cài Telegram trước (nút bên dưới)', ntest: 'Thử thông báo', ntestTip: 'Chạy ngay các kênh đang tick cho "Session xong việc": popup, đọc to, Telegram', evDone: 'Session xong việc', evWaiting: 'Cần bạn xác nhận', volLabel: 'Âm lượng', volume: 'Độ lớn âm thanh (đổi là nghe thử)', filterLabel: 'Lọc theo trạng thái',
      empty: 'Không có session Claude Code nào đang chạy trên máy này.', splitter: 'Kéo để đổi độ rộng cột (mũi tên trái/phải)',
      sec: (n) => n + ' giây', min: (n) => n + ' phút', hour: (h, m) => h + ' giờ' + (m ? ' ' + m + ' phút' : ''), day: (n) => n + ' ngày',
      ago: (x) => x + ' trước', million: ' tr', billion: ' tỷ', thousand: ' k', decimal: ',',
      agents: (n) => n + ' agent', shells: (n) => n + ' lệnh nền',
      waitPermission: 'xin quyền chạy lệnh', waitAsking: 'đang hỏi bạn',
      waiting: 'Chờ bạn duyệt', running: 'Đang chạy lệnh', busy: 'Đang làm', done: 'Mới xong', doneSub: (c) => 'lúc ' + c + ', chưa xem',
      idleBg: 'Rảnh, việc nền đang chạy', idle: 'Rảnh', idleSub: (a) => 'từ ' + a + ' trước', dead: 'Đã tắt', deadSub: (p) => 'tiến trình ' + p + ' không còn', unknown: 'Không rõ',
      fAll: 'Tất cả', fWaiting: 'Chờ duyệt', fDone: 'Mới xong', fBusy: 'Đang làm', fBg: 'Việc nền đang chạy', fIdle: 'Rảnh', fDead: 'Đã tắt',
      bar: (n, a, b) => n + ' lượt, ' + a + '–' + b + ' phút trước', noPrompt: 'chưa có câu hỏi', scrVisTip: 'Đang mở trên màn hình', jobTag: 'job', jobTip: 'Chạy nền bằng claude -p (script, job hẹn giờ): không có tab Claude', jobPrompt: 'job chạy nền, không có câu hỏi gõ tay',
      conflict: (who, file, more) => 'Cùng sửa với ' + who + ': ' + file + (more ? ' và ' + more + ' file khác' : ''),
      axisNow: 'bây giờ', tokToday: (n) => n + ' token hôm nay',
      loadingHist: (n) => 'Đang tải ' + n + ' lượt trước…', histCap: 'Giữ 30 lượt gần nhất trong phần hội thoại đã đọc. Muốn xem cũ hơn: Mở file hội thoại.',
      you: 'Bạn', noReply: 'Không có câu trả lời bằng chữ', steps: (n) => n + ' bước', hideSteps: 'Ẩn các bước', showSteps: (n) => 'Hiện ' + n + ' bước Claude đã làm',
      stepsOf: (a, b) => a + ' bước gần nhất trong ' + b + ' bước', pendingWait: 'Đang chờ bạn duyệt…', pendingWork: 'Claude đang làm…',
      folder: 'Thư mục', started: 'Bắt đầu', bgWork: 'Việc nền', tokens: 'Token hôm nay',
      tokDetail: (i, o, r, w) => ' (đầu vào ' + i + ', đầu ra ' + o + ', đọc cache ' + r + ', ghi cache ' + w + ')',
      tokFrom: (c) => ', chỉ tính từ ' + c + ' (hội thoại quá dài để đọc lùi tới 0 giờ)',
      edited: 'File đã sửa', filesBtn: (open, n, conf) => (open ? 'Ẩn' : 'Hiện') + ' ' + n + ' file đã sửa' + (conf ? ' (' + conf + ' file trùng với session khác)' : ''),
      alsoEdited: (who) => ', ' + who + ' cũng sửa', moreFiles: (n) => 'và ' + n + ' file khác', transcript: 'Hội thoại',
      openTab: 'Mở tab Claude', openFolder: 'Mở cửa sổ thư mục', openTranscript: 'Mở file hội thoại', copyId: 'Sao chép session id', rename: 'Đổi tên', renameTip: 'Đổi tên session như /rename: tên mới hiện ở tab Claude, bảng này và danh sách resume', closeSession: 'Đóng session', closeTip: 'Đóng tab Claude của session này và dừng nó (hội thoại vẫn còn)',
      info: 'Thông tin session', hideInfo: 'Ẩn thông tin session',
      summary: (c) => c.total + ' session: ' + (c.waiting ? '<span class="waitsum">' + c.waiting + ' chờ bạn duyệt</span>, ' : '') +
        (c.busy ? '<b>' + c.busy + ' đang làm</b>, ' : '0 đang làm, ') + c.idle + ' rảnh' + (c.dead ? ', ' + c.dead + ' đã tắt' : '') + (c.unknown ? ', ' + c.unknown + ' không rõ' : '') +
        (c.tok ? '. Hôm nay ' + c.tok + ' token' : ''),
      usageHead: 'Token đã dùng (mọi session, kể cả đã tắt)', usageRows: ['Hôm nay', '7 ngày', '30 ngày'], usageWait: 'Đang tính token 7 và 30 ngày…',
      readAt: (c) => 'đọc lúc ' + c, nosel: 'Chọn một session ở cột trái.', readErr: (m) => 'Không đọc được trạng thái: ' + m,
    },
    en: {
      locale: 'en-GB', replyPrefix: 'Reply: ', markSeen: 'Mark as seen', chatShow: 'Chat history', cute: 'Little characters', chart: 'Activity chart (6 hours)', replies: 'Chat history: replies only (hide the steps)', olderSteps: 'Text from earlier steps of this turn is left out', repoTip: (r) => 'Changed code in ' + r, groups: { need: 'Needs you', done: 'Just finished', run: 'Running', idle: 'Idle', dead: 'Ended' }, opening: 'Opening…', chatHide: 'Hide chat history', goTip: { openSession: 'Click to open the Claude tab', openFolder: 'Click to open the window of its folder', openTranscript: 'Click to open the transcript', toggleChat: 'Click to see the chat history' }, themeLabel: 'Theme',
      themes: { auto: 'Follow Cursor', fog: 'Fog (light)', daylight: 'Daylight (light)', midnight: 'Midnight (dark)', forest: 'Forest (dark)', dusk: 'Dusk (dark)', graphite: 'Graphite (dark)', ocean: 'Ocean (dark)', ember: 'Ember (dark)', plum: 'Plum (dark)', contrast: 'High contrast' }, title: 'Claude Code sessions', layout: 'Layout', layList: 'List', laySplit: 'Two columns', align: 'Button side', optsShow: 'Show options: layout, button side, theme, language, volume', optsHide: 'Hide options', info: 'Summary: sessions, tokens today', alLeft: 'Buttons left', alRight: 'Buttons right',
      reload: 'Reload', reloadTitle: 'Read again now', evWhen: 'Notify when', evPopup: 'Popup', evSound: 'Read aloud', tgOn: 'Telegram: set up', tgOff: 'Telegram: not set up', tgSetup: 'Set up Telegram', tgChange: 'Change', tgTest: 'Send test', tgFirst: 'Set up Telegram first (button below)', ntest: 'Test notifications', ntestTip: 'Run every channel ticked for "A session finishes" now: popup, read aloud, Telegram', evDone: 'A session finishes', evWaiting: 'A session needs you', volLabel: 'Volume', volume: 'Sound volume (plays a sample on change)', filterLabel: 'Filter by state',
      empty: 'No Claude Code session is running on this machine.', splitter: 'Drag to resize the columns (left/right arrows)',
      sec: (n) => n + ' s', min: (n) => n + ' min', hour: (h, m) => h + ' h' + (m ? ' ' + m + ' min' : ''), day: (n) => n + (n === 1 ? ' day' : ' days'),
      ago: (x) => x + ' ago', million: 'M', billion: 'B', thousand: 'k', decimal: '.',
      agents: (n) => n + (n === 1 ? ' agent' : ' agents'), shells: (n) => n + (n === 1 ? ' background command' : ' background commands'),
      waitPermission: 'permission to run a tool', waitAsking: 'asking you',
      waiting: 'Waiting for you', running: 'Running a command', busy: 'Working', done: 'Just finished', doneSub: (c) => 'at ' + c + ', not seen yet',
      idleBg: 'Idle, background work running', idle: 'Idle', idleSub: (a) => 'for ' + a, dead: 'Ended', deadSub: (p) => 'process ' + p + ' is gone', unknown: 'Unknown',
      fAll: 'All', fWaiting: 'Waiting', fDone: 'Just finished', fBusy: 'Working', fBg: 'Background work running', fIdle: 'Idle', fDead: 'Ended',
      bar: (n, a, b) => n + (n === 1 ? ' entry, ' : ' entries, ') + a + '–' + b + ' min ago', noPrompt: 'no question yet', scrVisTip: 'Open on screen', jobTag: 'job', jobTip: 'Started by claude -p (a script or scheduled job): it has no Claude tab', jobPrompt: 'background job, no typed question',
      conflict: (who, file, more) => 'Also edited by ' + who + ': ' + file + (more ? ' and ' + more + ' more' : ''),
      axisNow: 'now', tokToday: (n) => n + ' tokens today',
      loadingHist: (n) => 'Loading ' + n + ' earlier exchanges…', histCap: 'Keeping the last 30 exchanges of the part read. For older ones: Open transcript.',
      you: 'You', noReply: 'No text reply', steps: (n) => n + (n === 1 ? ' step' : ' steps'), hideSteps: 'Hide steps', showSteps: (n) => 'Show ' + n + (n === 1 ? ' step' : ' steps') + ' Claude took',
      stepsOf: (a, b) => 'last ' + a + ' of ' + b + ' steps', pendingWait: 'Waiting for your approval…', pendingWork: 'Claude is working…',
      folder: 'Folder', started: 'Started', bgWork: 'Background work', tokens: 'Tokens today',
      tokDetail: (i, o, r, w) => ' (input ' + i + ', output ' + o + ', cache read ' + r + ', cache write ' + w + ')',
      tokFrom: (c) => ', counted from ' + c + ' only (transcript too long to read back to midnight)',
      edited: 'Edited files', filesBtn: (open, n, conf) => (open ? 'Hide' : 'Show') + ' ' + n + (n === 1 ? ' edited file' : ' edited files') + (conf ? ' (' + conf + ' also edited by another session)' : ''),
      alsoEdited: (who) => ', also edited by ' + who, moreFiles: (n) => 'and ' + n + ' more', transcript: 'Transcript',
      openTab: 'Open Claude tab', openFolder: 'Open folder window', openTranscript: 'Open transcript', copyId: 'Copy session id', rename: 'Rename', renameTip: 'Rename the session like /rename: the new name shows on the Claude tab, this board and the resume list', closeSession: 'Close session', closeTip: 'Close the Claude tab of this session and stop it (the conversation is kept)',
      info: 'Session info', hideInfo: 'Hide session info',
      summary: (c) => c.total + (c.total === 1 ? ' session: ' : ' sessions: ') + (c.waiting ? '<span class="waitsum">' + c.waiting + ' waiting for you</span>, ' : '') +
        (c.busy ? '<b>' + c.busy + ' working</b>, ' : '0 working, ') + c.idle + ' idle' + (c.dead ? ', ' + c.dead + ' ended' : '') + (c.unknown ? ', ' + c.unknown + ' unknown' : '') +
        (c.tok ? '. Today ' + c.tok + ' tokens' : ''),
      usageHead: 'Tokens used (every session, ended ones too)', usageRows: ['Today', '7 days', '30 days'], usageWait: 'Counting the 7- and 30-day tokens…',
      readAt: (c) => 'read at ' + c, nosel: 'Pick a session on the left.', readErr: (m) => 'Could not read the state: ' + m,
    },
  };
  let lang = INITIAL_LANG;
  const L = () => I18N[lang] || I18N.vi;

  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  function ago(ms, now) {
    if (!ms) return '';
    const s = Math.max(0, Math.round((now - ms) / 1000));
    if (s < 60) return L().sec(s);
    const m = Math.round(s / 60);
    if (m < 60) return L().min(m);
    const h = Math.floor(m / 60);
    if (h < 24) return L().hour(h, m % 60);
    return L().day(Math.floor(h / 24));
  }
  // Inline marks on already-escaped text: \`code\`, **bold**.
  function inline(h) {
    return h
      .replace(/\`([^\`]+)\`/g, '<code>$1</code>')
      .replace(/\\*\\*([^*]+)\\*\\*/g, '<b>$1</b>');
  }
  const bold = inline;

  /**
   * A small Markdown subset for Claude's replies, on already-escaped text:
   * paragraphs and line breaks, # headings, - / * / 1. lists (indent kept),
   * | tables |, \`\`\` code blocks, > quotes. Anything else stays plain text.
   */
  function md(escaped) {
    const lines = escaped.split('\\n');
    const out = [];
    let para = [];
    let list = null; // { tag, items: [] }
    const flushPara = () => { if (para.length) { out.push('<p>' + para.map(inline).join('<br>') + '</p>'); para = []; } };
    const flushList = () => { if (list) { out.push('<' + list.tag + '>' + list.items.join('') + '</' + list.tag + '>'); list = null; } };
    const flush = () => { flushPara(); flushList(); };
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      if (/^\\s*\`\`\`/.test(line)) {
        flush();
        const code = [];
        for (i++; i < lines.length && !/^\\s*\`\`\`/.test(lines[i]); i++) code.push(lines[i]);
        out.push('<pre><code>' + code.join('\\n') + '</code></pre>');
        continue;
      }
      if (/^\\s*\\|.*\\|\\s*$/.test(line)) {
        flush();
        const rows = [];
        for (; i < lines.length && /^\\s*\\|.*\\|\\s*$/.test(lines[i]); i++) rows.push(lines[i]);
        i--;
        const cells = (r) => r.trim().replace(/^\\|/, '').replace(/\\|$/, '').split('|').map((c) => inline(c.trim()));
        const body = rows.filter((r) => !/^\\s*\\|[\\s:|-]+\\|\\s*$/.test(r));
        const head = rows.length > 1 && /^\\s*\\|[\\s:|-]+\\|\\s*$/.test(rows[1]);
        out.push('<table>' + body.map((r, k) => '<tr>' + cells(r).map((c) => (head && k === 0 ? '<th>' + c + '</th>' : '<td>' + c + '</td>')).join('') + '</tr>').join('') + '</table>');
        continue;
      }
      const h = /^(#{1,6})\\s+(.*)$/.exec(line);
      if (h) { flush(); out.push('<h4>' + inline(h[2]) + '</h4>'); continue; }
      const li = /^(\\s*)([-*•]|\\d+[.)])\\s+(.*)$/.exec(line);
      if (li) {
        flushPara();
        const tag = /\\d/.test(li[2]) ? 'ol' : 'ul';
        if (!list || list.tag !== tag) { flushList(); list = { tag, items: [] }; }
        const depth = Math.min(2, Math.floor(li[1].replace(/\\t/g, '  ').length / 2));
        list.items.push('<li' + (depth ? ' class="i' + depth + '"' : '') + '>' + inline(li[3]) + '</li>');
        continue;
      }
      const q = /^&gt;\\s?(.*)$/.exec(line);
      if (q) { flush(); out.push('<blockquote>' + inline(q[1]) + '</blockquote>'); continue; }
      if (!line.trim()) { flush(); continue; }
      if (list && /^\\s{2,}\\S/.test(line)) { list.items[list.items.length - 1] = list.items[list.items.length - 1].replace(/<\\/li>$/, () => '<br>' + inline(line.trim()) + '</li>'); continue; } // a function: the text may hold $& / $'
      flushList();
      para.push(line);
    }
    flush();
    return out.join('');
  }
  const clock = (ms) => ms ? new Date(ms).toLocaleTimeString(L().locale, { hour12: false }) : '';
  const dateTime = (ms) => ms ? new Date(ms).toLocaleString(L().locale, { hour12: false }) : '';
  function size(b) {
    if (!b) return '';
    return b > 1048576 ? (b / 1048576).toFixed(1) + ' MB' : Math.round(b / 1024) + ' KB';
  }
  function num(n) {
    if (n >= 1e9) return (n / 1e9).toFixed(n >= 1e10 ? 1 : 2).replace('.', L().decimal) + L().billion;
    if (n >= 1e6) return (n / 1e6).toFixed(1).replace('.', L().decimal) + L().million;
    if (n >= 1e3) return Math.round(n / 1e3) + L().thousand;
    return String(n);
  }
  const tokTotal = (t) => t.input + t.output + t.cacheRead + t.cacheWrite;
  const rel = (file, cwd) => (cwd && file.startsWith(cwd + '/') ? file.slice(cwd.length + 1) : file);

  function bgText(b) {
    const p = [];
    if (b.agents.length) p.push(L().agents(b.agents.length));
    if (b.shells) p.push(L().shells(b.shells));
    return p.join(', ');
  }
  const waitReason = (w) => (w === 'permission prompt' ? L().waitPermission : w || L().waitAsking);

  function stateText(s, now) {
    const T = L();
    if (s.status === 'waiting') return [T.waiting, waitReason(s.waitingFor) + ', ' + ago(s.statusSince, now)];
    if (s.running) return [T.running, ago(s.running.since, now)];
    if (s.status === 'busy') return [T.busy, ago(s.statusSince, now)];
    if (isDone(s)) return [T.done, T.doneSub(clock(s.statusSince))];
    if (s.status === 'idle' && s.background) return [T.idleBg, bgText(s.background)];
    if (s.status === 'idle') return [T.idle, T.idleSub(ago(s.statusSince, now))];
    if (s.status === 'dead') return [T.dead, T.deadSub(s.pid)];
    return [T.unknown, ''];
  }
  /** Finished (busy -> idle) after the person last marked it seen (the "Mark as seen" button), nothing left running. */
  const isDone = (s) => s.status === 'idle' && !s.background && (seen[s.sessionId] || 0) < (s.statusSince || 0);
  /** Filter group of a session. */
  const group = (s) => (s.status === 'waiting' ? 'waiting' : isDone(s) ? 'done' : s.status === 'busy' ? 'busy' : s.status === 'idle' ? (s.background ? 'bg' : 'idle') : s.status === 'dead' ? 'dead' : 'idle'); // unknown (one unreadable read) is not "ended"
  /** Order: what needs the person first (waiting, just finished), then work in progress, then the rest. */
  const rank = (s) => ({ waiting: 0, done: 1, busy: 2, bg: 3, idle: s.status === 'unknown' ? 5 : 4, dead: 6 })[group(s)];
  const cls = (s) => s.status + (s.screen === 'focus' ? ' scr-focus' : s.screen === 'visible' ? ' scr-vis' : '') + (isDone(s) ? ' done' : '') + (s.status === 'idle' && s.background ? ' bg' : '') + (s.conflicts && s.conflicts.length ? ' conf' : '');
  const FILTERS = () => [['all', L().fAll], ['waiting', L().fWaiting], ['done', L().fDone], ['busy', L().fBusy], ['bg', L().fBg], ['idle', L().fIdle], ['dead', L().fDead]];

  /** The column chart: one column per 15 minutes, taller when busier (classes h1..h10: the CSP allows no inline styles). */
  function bars(a) {
    const max = Math.max(1, ...a);
    return a.map((n, i) => {
      const t = (a.length - i) * 15;
      if (!n) return '<i class="z" title="' + L().bar(0, t - 15, t) + '"></i>';
      const h = Math.max(1, Math.min(10, Math.round(10 * Math.log1p(n) / Math.log1p(max))));
      const cls = 'h' + h + (i === a.length - 1 ? ' nw' : '');
      return '<i class="' + cls + '" title="' + L().bar(n, t - 15, t) + '"></i>';
    }).join('');
  }

  /** The shared axis: the full hours of the last 6 hours over the ribbon's 24 cells, and "now". */
  function axisHtml(now) {
    const from = now - 6 * 3600e3;
    let labels = '';
    for (let h = Math.ceil(from / 3600e3) * 3600e3; h < now; h += 3600e3) {
      const col = Math.floor(((h - from) / (6 * 3600e3)) * 24) + 1;
      if (col > 21) continue; // keep clear of "now"
      labels += '<b class="c' + col + '">' + new Date(h).getHours() + 'h</b>';
    }
    return '<li class="axisrow" aria-hidden="true"><div class="row"><span></span><span></span><span class="lane"><span class="rib ax">' + labels +
      '</span></span><span class="axnow">' + L().axisNow + '</span></div></li>';
  }

  // Group icons (inline SVG, drawn with the group's colour): a raised hand, a tick, a turning arrow, a moon, a stop square.
  // Written the way the browser serialises it (<path></path>, not <path/>): setHtml compares innerHTML, a mismatch would redraw every time.
  const svg = (d) => '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + d.replace(/<(\\w+)([^<>]*?)\\s*\\/>/g, '<$1$2></$1>') + '</svg>';
  const GROUP_ICON = {
    need: svg('<path d="M5.5 8V3.5a1 1 0 0 1 2 0V7M7.5 7V2.5a1 1 0 0 1 2 0V7M9.5 7V3.5a1 1 0 0 1 2 0V9.5a4.5 4.5 0 0 1-8.2 2.6L2 9.6a1 1 0 0 1 1.6-1.2l1.9 1.6"/>'),
    done: svg('<circle cx="8" cy="8" r="6.2"/><path d="M5.2 8.2l1.9 1.9 3.8-4"/>'),
    run: svg('<path d="M13.5 8a5.5 5.5 0 1 1-1.6-3.9"/><path d="M13.6 2.6v2.8h-2.8"/>'),
    idle: svg('<path d="M12.8 10.2A5.5 5.5 0 0 1 5.8 3.2a5.5 5.5 0 1 0 7 7z"/>'),
    dead: svg('<rect x="3.5" y="3.5" width="9" height="9" rx="1.5"/>'),
  };

  /** Cute mode: a little character before the name acting out the session's state. */
  const BUDDY = { busy: '✍️', waiting: '👋', done: '🥳', bg: '🤖', idle: '😴', dead: '👋' };
  const still = () => !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  function buddy(s) {
    const g = group(s);
    const k = BUDDY[g] ? g : 'dead';
    // The animated Noto pictures move by themselves; with reduced motion asked for, the still emoji stand in.
    if (MEDIA && !still()) return '<img class="buddy pic b-' + k + '" src="' + MEDIA + '/buddies/' + k + '.webp" alt="" aria-hidden="true">';
    return '<span class="buddy b-' + k + '" aria-hidden="true">' + BUDDY[k] + (k === 'idle' ? '<i>z</i><i>z</i>' : '') + '</span>';
  }

  /** On screen in some window: a small eye. The session being viewed has only its ring (a label would push the name out). */
  const EYE = '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M1.5 8s2.4-4.5 6.5-4.5S14.5 8 14.5 8s-2.4 4.5-6.5 4.5S1.5 8 1.5 8z"></path><circle cx="8" cy="8" r="2"></circle></svg>';
  function screenMark(s) {
    if (s.screen === 'visible') return '<span class="scr v" title="' + esc(L().scrVisTip) + '" aria-label="' + esc(L().scrVisTip) + '">' + EYE + '</span>';
    return '';
  }

  /** Repository badge: initials of the repo's words ("ass-api" → AA), a colour from its name. */
  function badge(project) {
    const p = String(project || '?');
    const words = p.split(/[^A-Za-z0-9]+/).filter(Boolean);
    const ini = (words.length > 1 ? words[0][0] + words[1][0] : p.slice(0, 2)).toUpperCase();
    let h = 0;
    for (const ch of p) h = (h * 31 + ch.charCodeAt(0)) % 9973;
    return '<span class="pb ph' + (h % 10) + '" title="' + esc(L().repoTip(p)) + '">' + esc(ini) + '</span>';
  }

  // Groups, in the order the list is sorted: what needs you first.
  const GROUP_OF = { waiting: 'need', done: 'done', busy: 'run', bg: 'run', idle: 'idle', dead: 'dead' };
  const collapsed = new Set(state.collapsed || []);
  const lastGroup = new Map(); // session → its group at the last draw (in memory: a reload does not flash everything)
  const flashAt = {};
  const FLASH_MS = 1400;

  /**
   * The way into a session from a click on its row (list layout): its Claude tab; no tab here → its folder's
   * window; a claude -p job here → its transcript; otherwise (ended, …) → its chat history on the board.
   */
  function wayIn(s) {
    if (s.status === 'dead') return 'toggleChat';
    if (s.canOpenTab) return 'openSession';
    if (!s.here) return 'openFolder';
    if (s.job && s.transcriptPath) return 'openTranscript';
    return 'toggleChat';
  }

  /** Two columns: the row selects the session. List: the row opens the session (wayIn). */
  function rowHtml(s, now, selected, pick) {
    let [st, t] = stateText(s, now);
    const go = wayIn(s);
    const isOpening = !pick && Date.now() - (openingAt[s.sessionId] || 0) < OPENING_MS;
    if (isOpening) t = L().opening; // the click is seen at once, before the tab shows
    const nc = state.chart ? '' : ' nc'; // no chart: its column goes to the name and question
    return (pick ? '<button class="row' + nc + '" data-act="row" aria-expanded="' + selected + '"' + NO_EDIT_MENU + '>'
      : '<button class="row' + nc + (isOpening ? ' opening' : '') + '" data-act="go" data-go="' + go + '" title="' + esc(L().goTip[go]) + '"' + NO_EDIT_MENU + '>') +
      '<span class="mark"></span>' +
      '<span class="main">' +
        // Badges: the repositories whose code the session changed (not the folder it was opened in); none before any edit.
        '<span class="title">' + (state.cute ? buddy(s) : '') + (s.repos || []).map(badge).join('') + '<span class="name">' + esc(s.name) + '</span>' + screenMark(s) + (s.job ? '<span class="jobtag" title="' + esc(L().jobTip) + '">' + L().jobTag + '</span>' : '') + '<span class="proj">' + esc(s.project) + '</span></span>' +
        (s.lastPrompt ? '<div class="prompt">' + esc(s.lastPrompt) + '</div>' : '<div class="action">' + (s.job ? L().jobPrompt : L().noPrompt) + '</div>') +
        (s.lastAction ? '<div class="action">' + (s.lastActionReply ? L().replyPrefix : '') + esc(s.lastAction) + (s.lastActionAt ? ', ' + esc(L().ago(ago(s.lastActionAt, now))) : '') + '</div>' : '') +
        (s.conflicts && s.conflicts.length ? '<div class="conflict">' + L().conflict(esc(s.conflicts[0].with.join(', ')), esc(rel(s.conflicts[0].file, s.cwd)), s.conflicts.length - 1) + '</div>' : '') +
      '</span>' +
      (state.chart ? '<span class="lane"><span class="rib">' + bars(s.activity) + '</span></span>' : '') +
      '<span class="state"><div class="s" title="' + esc(st) + '">' + esc(st) + '</div><div class="t" title="' + esc(t) + '">' + esc(t) + '</div>' + (s.tokensToday ? '<div class="tok">' + esc(L().tokToday(num(tokTotal(s.tokensToday)))) + '</div>' : '') + '</span>' +
    '</button>';
  }

  /** "Bash: Run tests" -> the tool name coloured, the rest plain. */
  function toolLine(t) {
    const m = /^([^:\\s]+): ([\\s\\S]*)$/.exec(t);
    return m ? '<span class="tn">' + esc(m[1]) + '</span>: ' + esc(m[2]) : '<span class="tn">' + esc(t) + '</span>';
  }

  /** One chat message: the person on the right, Claude on the left. */
  function msg(r, who, extra) {
    return '<div class="msg ' + r.who + (extra ? ' ' + extra : '') + '"><div class="who">' + who + (r.at ? '<span class="at">' + esc(dateTime(r.at)) + '</span>' : '') + '</div><div class="txt">' + md(esc(r.text)) + '</div></div>';
  }

  /**
   * The conversation as a chat, oldest at the top: earlier exchanges (prompt and
   * last reply), then the current one (prompt, its steps behind a button, the
   * last reply or "working"). It scrolls on its own; see keepScroll.
   */
  function chatHtml(s) {
    let h = '';
    const hist = s.history || [];
    if (s.historyCount && !hist.length) h += '<div class="chatnote">' + L().loadingHist(s.historyCount) + '</div>';
    else if (hist.length >= 30) h += '<div class="chatnote">' + L().histCap + '</div>';
    for (const x of hist) {
      h += msg(x.prompt, L().you);
      h += x.reply ? msg(x.reply, 'Claude') : '<div class="msg claude pending"><div class="txt">' + L().noReply + '</div></div>';
      if (x.steps && !state.replies) h += '<div class="chatsteps">' + L().steps(x.steps) + '</div>';
    }
    const first = s.recent && s.recent[0] && s.recent[0].who === 'you' ? s.recent[0] : null;
    const prompt = first ? first : s.lastPrompt ? { who: 'you', text: s.lastPrompt, at: s.lastPromptAt } : null;
    if (prompt) h += msg(prompt, L().you, 'current');
    let steps = first ? s.recent.slice(1) : s.recent || [];
    const last = steps[steps.length - 1];
    const replyIsLast = !!(s.lastReply && last && last.who === 'claude' && last.text === s.lastReply.text && last.at === s.lastReply.at);
    if (replyIsLast) steps = steps.slice(0, -1);
    const total = Math.max(0, (s.steps || 0) - (replyIsLast ? 1 : 0));
    if (state.replies) {
      // replies only: what Claude wrote along the way, no tool lines and no button
      // (the last reply is shown below, also when tool calls came after it)
      const isReply = (r) => !!s.lastReply && r.text === s.lastReply.text && r.at === s.lastReply.at;
      if (total > steps.length) h += '<div class="chatnote">' + L().olderSteps + '</div>';
      h += steps.filter((r) => r.who === 'claude' && !isReply(r)).map((r) => msg(r, 'Claude', 'step')).join('');
    } else if (total) {
      const isOpen = stepsOpen.has(s.sessionId);
      h += '<div class="chatsteps"><button class="b small" data-act="toggleSteps" aria-expanded="' + isOpen + '">' + (isOpen ? L().hideSteps : L().showSteps(total)) + '</button></div>';
      if (isOpen) {
        h += '<div class="steps">' + (total > steps.length ? '<div class="t">' + L().stepsOf(steps.length, total) + '</div>' : '') +
          steps.map((r) => (r.who === 'tool' ? '<div class="tool">' + toolLine(r.text) + '</div>' : msg(r, 'Claude', 'step'))).join('') + '</div>';
      }
    }
    if (s.lastReply) h += msg(s.lastReply, 'Claude', 'current');
    else if (s.status === 'busy' || s.status === 'waiting') h += '<div class="msg claude pending"><div class="txt">' + (s.status === 'waiting' ? L().pendingWait : L().pendingWork) + '</div></div>';
    if (!h) return '';
    return '<div class="chat" data-chat="' + esc(s.sessionId) + '">' + h + '</div>';
  }

  function infoHtml(s, now) {
    const id = esc(s.sessionId);
    return '<dl>' +
        '<dt>' + L().folder + '</dt><dd class="mono">' + esc(s.cwd) + '</dd>' +
        '<dt>' + L().started + '</dt><dd>' + esc(dateTime(s.startedAt)) + ' (' + esc(L().ago(ago(s.startedAt, now))) + ')</dd>' +
        '<dt>Session id</dt><dd class="mono">' + id + ', pid ' + s.pid + '</dd>' +
        (s.background ? '<dt>' + L().bgWork + '</dt><dd>' + esc(bgText(s.background)) + (s.background.agents.length ? ': ' + esc(s.background.agents.join('; ')) : '') + '</dd>' : '') +
        (s.tokensToday ? '<dt>' + L().tokens + '</dt><dd>' + esc(num(tokTotal(s.tokensToday))) + esc(L().tokDetail(num(s.tokensToday.input), num(s.tokensToday.output), num(s.tokensToday.cacheRead), num(s.tokensToday.cacheWrite))) + (s.tokensFrom ? esc(L().tokFrom(clock(s.tokensFrom))) : '') + '</dd>' : '') +
        (s.edited && s.edited.length ? '<dt>' + L().edited + '</dt><dd>' +
          '<button class="b small" data-act="toggleFiles" aria-expanded="' + filesOpen.has(s.sessionId) + '">' + L().filesBtn(filesOpen.has(s.sessionId), s.edited.length, (s.conflicts || []).length) + '</button>' +
          (filesOpen.has(s.sessionId) ? '<ul class="files">' + s.edited.slice(0, 20).map((e) => {
            const c = (s.conflicts || []).find((x) => x.file === e.file);
            return '<li class="' + (c ? 'hot' : '') + '"><button data-act="openFile" data-file="' + esc(e.file) + '" title="' + esc(e.file) + '">' + esc(rel(e.file, s.cwd)) + '</button><span class="t">' + esc(L().ago(ago(e.at, now))) + (c ? L().alsoEdited(esc(c.with.join(', '))) : '') + '</span></li>';
          }).join('') + '</ul>' + (s.edited.length > 20 ? '<span class="t">' + L().moreFiles(s.edited.length - 20) + '</span>' : '') : '') +
        '</dd>' : '') +
        (s.transcriptBytes ? '<dt>' + L().transcript + '</dt><dd>' + esc(size(s.transcriptBytes)) + '</dd>' : '') +
      '</dl>';
  }

  /**
   * List layout (chosen, or forced by a narrow window): the main buttons under a
   * closed row, so a session can be marked seen or opened without unfolding it.
   * An open row already has the full set under its chat.
   */
  function quickHtml(s) {
    // The way into the session is a click on the row itself (wayIn); here only what the row cannot do.
    if (s.status === 'dead') return ''; // ended: the row opens its chat
    return '<div class="quick">' + chatBtn(false, true) + (isDone(s) ? '<button class="b small seenbtn" data-act="markSeen">' + L().markSeen + '</button>' : '') + '</div>';
  }

  // A row just clicked to open: "opening…" for a few seconds, so a slow tab does not look like a lost click.
  const OPENING_MS = 4000;
  const openingAt = {};

  /** The way into a session's chat history in the list layout (the row itself no longer opens it). */
  function chatBtn(isOpen, small) {
    return '<button class="b' + (small ? ' small' : '') + ' chatbtn" data-act="toggleChat" aria-expanded="' + isOpen + '">' + (isOpen ? L().chatHide : L().chatShow) + '</button>';
  }

  // The editor's right-click menu on a session (package.json webview/context): which row, and what it allows.
  // On the whole row and its chat, so selected chat text keeps the editor's Copy next to it.
  function menuCtx(s) {
    return ' data-vscode-context="' + esc(JSON.stringify({ webviewSection: 'session', sessionId: s.sessionId, canRename: canRename(s), canMarkUnread: canMarkUnread(s) })) + '"';
  }
  // The row header has no text to copy: there the editor's Cut / Copy / Paste are left out.
  const NO_EDIT_MENU = ' data-vscode-context="' + esc(JSON.stringify({ preventDefaultContextMenuItems: true })) + '"';
  const canRename = (s) => s.status !== 'dead' || !!s.transcriptPath;
  // Unseen = back to "just finished": only an idle session with nothing running that was already seen.
  const canMarkUnread = (s) => s.status === 'idle' && !s.background && (s.statusSince || 0) > 0 && !isDone(s);

  function actionsHtml(s, inList) {
    return '<div class="actions">' + (inList ? chatBtn(true, false) : '') +
        (isDone(s) ? '<button class="b seenbtn" data-act="markSeen">' + L().markSeen + '</button>' : '') +
        (s.canOpenTab && !inList ? '<button class="b primary" data-act="openSession">' + L().openTab + '</button>' : '') + // list: the row opens it
        (s.here ? '' : '<button class="b' + (s.canOpenTab || inList ? '' : ' primary') + '" data-act="openFolder">' + L().openFolder + '</button>') +
        (s.transcriptPath ? '<button class="b" data-act="openTranscript">' + L().openTranscript + '</button>' : '') +
        (canRename(s) ? '<button class="b" data-act="renameSession" title="' + esc(L().renameTip) + '">' + L().rename + '</button>' : '') +
        '<button class="b" data-act="copyId">' + L().copyId + '</button>' +
        '<button class="b" data-act="toggleInfo" aria-expanded="' + infoOpen.has(s.sessionId) + '">' + (infoOpen.has(s.sessionId) ? L().hideInfo : L().info) + '</button>' +
        (s.status !== 'dead' ? '<button class="b stop" data-act="closeSession" title="' + esc(L().closeTip) + '">' + L().closeSession + '</button>' : '') +
      '</div>';
  }

  function detailHtml(s, now, withHead) {
    const [st, t] = stateText(s, now);
    return (withHead ? '<div class="dhead"><h2>' + esc(s.name) + '</h2><span class="s">' + esc(st) + '</span><span class="t">' + esc(t) + '</span></div>' : '') +
      chatHtml(s) +
      actionsHtml(s, !withHead) +
      (infoOpen.has(s.sessionId) ? '<div class="info">' + infoHtml(s, now) + '</div>' : '');
  }

  /** Where each chat was scrolled to, so a redraw keeps the place (at the bottom it follows new messages). */
  function chatScroll() {
    const m = {};
    for (const c of document.querySelectorAll('[data-chat]')) {
      m[c.dataset.chat] = { top: c.scrollTop, bottom: c.scrollHeight - c.scrollTop - c.clientHeight < 40 };
    }
    return m;
  }
  function keepScroll(saved) {
    for (const c of document.querySelectorAll('[data-chat]')) {
      const s = saved[c.dataset.chat];
      c.scrollTop = s && !s.bottom ? s.top : c.scrollHeight;
    }
  }

  /** Tell the extension which sessions are shown open, so only those carry their history. */
  let sentVisible = '';
  function reportVisible() {
    const ids = layout() === 'split' ? (state.selected ? [state.selected] : []) : [...open];
    const key = ids.slice().sort().join(',');
    if (key !== sentVisible) {
      sentVisible = key;
      vscode.postMessage({ type: 'visible', ids });
    }
  }

  const layout = () => (window.innerWidth < 760 ? 'list' : state.layout);

  const MIN_W = 260;
  const maxW = () => Math.max(MIN_W + 20, ($('app').clientWidth || window.innerWidth) - 320);
  /** state.leftW is the person's preference; only the value on screen is clamped (a narrow window must not shrink it). */
  function applyWidth() {
    if (!Number.isFinite(state.leftW)) state.leftW = 460;
    const w = Math.round(Math.min(Math.max(state.leftW, MIN_W), maxW()));
    document.documentElement.style.setProperty('--left', w + 'px');
    const sp = $('splitter');
    sp.setAttribute('aria-valuenow', String(w));
    sp.setAttribute('aria-valuemax', String(maxW()));
    return w;
  }

  let deferred = false;
  const selecting = () => {
    const sel = document.getSelection && document.getSelection();
    return !!(sel && !sel.isCollapsed && sel.toString() && $('app').contains(sel.anchorNode));
  };

  // A button being pressed: redrawing between press and release replaces the
  // button, so the browser fires no click and the person has to click again.
  // Hold the redraw until the click is done (or 2 s, if the release was lost).
  let pressedAt = 0;
  let lastSlowReport = 0;
  const pressing = () => pressedAt > 0 && Date.now() - pressedAt < 2000;

  function render() {
    // Text being selected (to copy), or a button being pressed: redraw once that is over.
    if (selecting() || pressing()) {
      deferred = true;
      return;
    }
    deferred = false;
    // Keep keyboard focus across the redraw, in the same column, without scrolling.
    const f = document.activeElement;
    const holder = f && f.closest && f.closest('[data-id]');
    const root = holder && (holder.closest('#detail') ? 'detail' : 'list');
    const focus = holder ? [root, holder.dataset.id, f.dataset.act, f.dataset.file] : null;
    const grpFocus = f && f.dataset && f.dataset.grp; // a group heading (no [data-id] holder)
    const scroll = chatScroll();
    const t0 = typeof performance !== 'undefined' ? performance.now() : 0;
    draw();
    const dt = typeof performance !== 'undefined' ? performance.now() - t0 : 0;
    if (dt > 50 && Date.now() - lastSlowReport > 10000) { // a slow redraw delays clicks: tell the extension's log
      lastSlowReport = Date.now();
      vscode.postMessage({ type: 'perf', ms: Math.round(dt), rows: (data.sessions || []).length });
    }
    keepScroll(scroll);
    reportVisible();
    if (focus) {
      const h = [...$(focus[0]).querySelectorAll('[data-id]')].find((x) => x.dataset.id === focus[1]);
      const el = h && [...h.querySelectorAll('[data-act="' + focus[2] + '"]')].find((x) => !focus[3] || x.dataset.file === focus[3]);
      if (el) el.focus({ preventScroll: true });
    }
    if (grpFocus) {
      const el = [...$('list').querySelectorAll('[data-grp]')].find((x) => x.dataset.grp === grpFocus);
      if (el) el.focus({ preventScroll: true });
    }
  }
  document.addEventListener('selectionchange', () => { if (deferred && !selecting()) render(); });
  const released = () => {
    pressedAt = 0;
    setTimeout(() => { if (deferred) render(); }, 0); // after the click handler has run
  };
  let pressStart = 0; // the last press, kept after the release (for the open log)
  // The main button only: a right-click opens the editor's menu, whose release never reaches the page.
  document.addEventListener('pointerdown', (e) => { if (e.button === undefined || e.button === 0) pressedAt = pressStart = Date.now(); }, true);
  document.addEventListener('pointerup', released, true);
  document.addEventListener('pointercancel', released, true);
  window.addEventListener('blur', () => { if (pressedAt) released(); });

  /** Replace an element's HTML only when it changed (fewer redraws under the pointer and the eye). */
  function setHtml(el, html) {
    if (el.innerHTML !== html) el.innerHTML = html;
  }

  /** Fixed page text in the current language. */
  function chrome() {
    const T = L();
    document.documentElement.lang = lang;
    $('h1').textContent = T.title;
    $('seg-layout').setAttribute('aria-label', T.layout);
    $('lay-list').textContent = T.layList;
    $('lay-split').textContent = T.laySplit;
    $('seg-align').setAttribute('aria-label', T.align);
    $('al-left').textContent = T.alLeft;
    $('al-right').textContent = T.alRight;
    $('opts').hidden = !state.opts;
    $('infop').hidden = !state.sum;
    placeOpts();
    $('infobtn').setAttribute('aria-expanded', String(!!state.sum));
    $('infobtn').setAttribute('aria-label', T.info);
    $('optsbtn').setAttribute('aria-expanded', String(!!state.opts));
    $('optsbtn').setAttribute('title', state.opts ? T.optsHide : T.optsShow);
    $('optsbtn').setAttribute('aria-label', state.opts ? T.optsHide : T.optsShow);
    $('reload').textContent = T.reload;
    $('reload').setAttribute('title', T.reloadTitle);
    $('evgrid').setAttribute('aria-label', T.evWhen);
    $('evh-when').textContent = T.evWhen;
    $('evh-popup').textContent = T.evPopup;
    $('evh-sound').textContent = T.evSound;
    $('evl-done').textContent = T.evDone;
    $('evl-waiting').textContent = T.evWaiting;
    $('vol-l').textContent = T.volLabel;
    $('cute-l').textContent = T.cute;
    $('cute').checked = !!state.cute;
    $('chart-l').textContent = T.chart;
    $('chart').checked = !!state.chart;
    $('replies-l').textContent = T.replies;
    $('replies').checked = !!state.replies;
    for (const ev of EVS) for (const ch of CHS) {
      const box = $('ev-' + ev + '-' + ch);
      box.checked = events[ev][ch];
      box.setAttribute('aria-label', (ev === 'done' ? T.evDone : T.evWaiting) + ': ' + (ch === 'popup' ? T.evPopup : ch === 'sound' ? T.evSound : 'Telegram'));
      if (ch === 'telegram') {
        box.disabled = !tgReady && !events[ev][ch]; // set it up first (a tick already made can still be removed)
        box.title = tgReady ? '' : T.tgFirst;
      }
    }
    $('evh-telegram').textContent = 'Telegram';
    $('tg-st').textContent = tgReady ? T.tgOn : T.tgOff;
    $('tg-st').className = 'evl tgst' + (tgReady ? ' on' : '');
    $('tgset').textContent = tgReady ? T.tgChange : T.tgSetup;
    $('tgtest').textContent = T.tgTest;
    $('tgtest').hidden = !tgReady;
    $('ntest').textContent = T.ntest;
    $('ntest').title = T.ntestTip;
    const vol = $('vol');
    vol.setAttribute('aria-label', T.volume);
    vol.setAttribute('title', T.volume);
    vol.disabled = !events.done.sound && !events.waiting.sound; // no sound chosen: nothing to set
    if (document.activeElement !== vol) { vol.value = String(volume); $('volv').textContent = Math.round(volume * 100) + '%'; } // not while it is being dragged
    $('filters').setAttribute('aria-label', T.filterLabel);
    $('empty').textContent = T.empty;
    $('splitter').setAttribute('aria-label', T.splitter);
    document.documentElement.setAttribute('data-theme', theme);
    const sel = $('theme');
    sel.setAttribute('aria-label', T.themeLabel);
    sel.setAttribute('title', T.themeLabel);
    const opts = THEMES.map((k) => '<option value="' + k + '"' + (k === theme ? ' selected' : '') + '>' + esc(T.themes[k]) + '</option>').join('');
    if (sel.innerHTML !== opts) sel.innerHTML = opts;
    $('lang-vi').setAttribute('aria-pressed', String(lang === 'vi'));
    $('lang-en').setAttribute('aria-pressed', String(lang === 'en'));
  }

  /** The panel hangs under the gear, kept inside the window whatever the width. */
  function placeOpts() {
    for (const [open, pid, bid] of [[state.opts, 'opts', 'optsbtn'], [state.sum, 'infop', 'infobtn']]) {
      const p = $(pid), b = $(bid);
      if (!open || !p.style || !b.getBoundingClientRect) continue;
      const r = b.getBoundingClientRect();
      if (typeof r.bottom !== 'number') continue;
      p.style.top = Math.round(r.bottom + 6) + 'px';
      p.style.right = Math.max(8, Math.round(window.innerWidth - r.right)) + 'px';
    }
  }
  window.addEventListener('resize', () => placeOpts());

  function draw() {
    chrome();
    document.documentElement.style.setProperty('--ph', -(Date.now() % 12000) + 'ms'); // keeps state loops in step across redraws
    const now = data.now + (Date.now() - receivedAt);
    // First data: what is idle now counts as seen (only later finishes are "new").
    if (gotData && !state.seenInit) {
      for (const s of data.sessions) if (seen[s.sessionId] === undefined) seen[s.sessionId] = s.statusSince || 0;
      state.seenInit = true;
    }
    const all = data.sessions.map((s, i) => [s, i]).sort((a, b) => rank(a[0]) - rank(b[0]) || a[1] - b[1]).map((x) => x[0]);
    const counts = { all: all.length };
    for (const s of all) counts[group(s)] = (counts[group(s)] || 0) + 1;
    if (gotData && filter !== 'all' && !counts[filter]) filter = 'all'; // the group emptied (not before the first data)
    setHtml($('filters'), all.length ? FILTERS().filter(([k]) => k === 'all' || counts[k]).map(([k, label]) =>
      '<button class="chip ' + k + '" data-filter="' + k + '" aria-pressed="' + (filter === k) + '">' + label + ' <span class="n">' + (counts[k] || 0) + '</span></button>').join('') : '');
    const list = filter === 'all' ? all : all.filter((s) => group(s) === filter);
    const lay = layout();
    const left = state.align === 'left';
    $('app').className = lay + (left ? ' btnleft' : '');
    $('al-left').setAttribute('aria-pressed', String(left));
    $('al-right').setAttribute('aria-pressed', String(!left));
    $('lay-list').setAttribute('aria-pressed', String(lay === 'list'));
    $('lay-split').setAttribute('aria-pressed', String(lay === 'split'));
    if (lay === 'split') applyWidth();

    const n = (st) => all.filter((s) => s.status === st).length;
    const tokDay = all.reduce((a, s) => a + (s.status !== 'dead' && s.tokensToday ? tokTotal(s.tokensToday) : 0), 0);
    setHtml($('summary'), list.length
      ? L().summary({ total: all.length, waiting: n('waiting'), busy: n('busy'), idle: n('idle'), dead: n('dead'), unknown: n('unknown'), tok: tokDay && !data.usage ? esc(num(tokDay)) : '' })
      : '');
    const u = data.usage;
    setHtml($('usage'), u && typeof u.month === 'number'
      ? '<span class="uh">' + L().usageHead + '</span>' + [u.today, u.week, u.month].map((v, i) => '<span class="ul">' + L().usageRows[i] + '</span><span class="uv">' + esc(num(v)) + '</span>').join('')
      : list.length ? '<span class="uh">' + L().usageWait + '</span>' : '');
    const sum = ($('summary').innerHTML + (u && typeof u.month === 'number' ? '\\n' + L().usageRows.map((r, i) => r + ': ' + num([u.today, u.week, u.month][i])).join(', ') : '')).replace(/<[^>]+>/g, '').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'");
    $('infobtn').setAttribute('title', sum || L().info); // hover shows the summary; a click pins it
    $('clock').textContent = clock(data.now); // small and faint; the words go in the tooltip
    $('clock').setAttribute('title', L().readAt(clock(data.now)));
    $('empty').hidden = all.length > 0;

    if (lay === 'split' && list.length && !list.some((s) => s.sessionId === state.selected)) state.selected = list[0].sessionId;
    // Forget toggles of sessions that are gone (only once real data has arrived).
    const ids = new Set(all.map((s) => s.sessionId));
    if (gotData)
      for (const set of [open, filesOpen, stepsOpen, histOpen, infoOpen]) for (const id of [...set]) if (!ids.has(id)) set.delete(id);
    // Which session moved to another group since the last draw: it flashes once.
    const tNow = Date.now();
    let moved = false;
    for (const x of all) {
      const g = GROUP_OF[group(x)] || 'dead';
      const before = lastGroup.get(x.sessionId);
      if (before && before !== g) { flashAt[x.sessionId] = tNow; moved = true; }
      lastGroup.set(x.sessionId, g);
    }
    if (moved) setTimeout(render, FLASH_MS + 50); // drop the flash once it has played
    const flashCls = (s) => (tNow - (flashAt[s.sessionId] || 0) < FLASH_MS ? ' flash' : '');
    const rowLi = (s) => {
      const id = esc(s.sessionId);
      if (lay === 'split') {
        const sel = s.sessionId === state.selected;
        return '<li class="' + cls(s) + (sel ? ' sel' : '') + flashCls(s) + '" data-id="' + id + '"' + menuCtx(s) + '>' + rowHtml(s, now, sel, true) + '</li>';
      }
      const isOpen = open.has(s.sessionId);
      return '<li class="' + cls(s) + flashCls(s) + '" data-id="' + id + '"' + menuCtx(s) + '>' + rowHtml(s, now, isOpen, false) +
        (isOpen ? '<div class="more detail">' + detailHtml(s, now, false) + '</div>' : quickHtml(s)) + '</li>';
    };
    // All sessions: grouped under headings, a folded group shows its names on one line. A filter shows one group: no headings.
    let html = list.length && state.chart ? axisHtml(now) : '';
    if (filter !== 'all') html += list.map(rowLi).join('');
    else {
      const byGroup = new Map();
      for (const s of list) {
        const g = GROUP_OF[group(s)] || 'dead';
        if (!byGroup.has(g)) byGroup.set(g, []);
        byGroup.get(g).push(s);
      }
      for (const [g, ss] of byGroup) {
        const shut = collapsed.has(g);
        html += '<li class="grp g-' + g + '"><button class="grph" data-grp="' + g + '" aria-expanded="' + !shut + '">' + GROUP_ICON[g] + L().groups[g] +
          ' <span class="n">' + ss.length + '</span></button></li>';
        html += shut
          ? '<li class="grpmini">' + ss.map((s) => '<b>' + esc(s.name) + '</b> ' + esc(stateText(s, now)[1])).join(', ') + '</li>'
          : ss.map(rowLi).join('');
      }
    }
    setHtml($('list'), html);

    const s = lay === 'split' ? list.find((x) => x.sessionId === state.selected) : null;
    setHtml($('detail'), s
      ? '<div class="detail ' + cls(s) + '" data-id="' + esc(s.sessionId) + '"' + menuCtx(s) + '>' + detailHtml(s, now, true) + '</div>'
      : lay === 'split' ? '<div class="nosel">' + L().nosel + '</div>' : '');
  }

  function toggleIn(set, id) {
    set.has(id) ? set.delete(id) : set.add(id);
    save();
    render();
  }

  document.addEventListener('click', (e) => {
    const gh = e.target.closest('[data-grp]');
    if (gh) {
      const g = gh.dataset.grp;
      collapsed.has(g) ? collapsed.delete(g) : collapsed.add(g);
      state.opts = state.sum = false; // a click outside the panels closes them
      save();
      render();
      return;
    }
    if (e.target.closest('#infobtn')) {
      state.sum = !state.sum;
      state.opts = false;
      render();
      return;
    }
    if (e.target.closest('#optsbtn')) {
      state.opts = !state.opts;
      state.sum = false;
      render();
      return;
    }
    if ((state.opts || state.sum) && !e.target.closest('#opts') && !e.target.closest('#infop')) { state.opts = state.sum = false; render(); } // a click outside closes the panels
    const lg = e.target.closest('[data-lang]');
    if (lg) {
      lang = lg.dataset.lang;
      vscode.postMessage({ type: 'lang', lang }); // the extension keeps it (status bar and notifications follow)
      render();
      return;
    }
    const fb = e.target.closest('[data-filter]');
    if (fb) {
      filter = fb.dataset.filter;
      save();
      render();
      return;
    }
    const ab = e.target.closest('[data-align]');
    if (ab) {
      state.align = ab.dataset.align === 'left' ? 'left' : 'right';
      save();
      render();
      return;
    }
    const lb = e.target.closest('[data-layout]');
    if (lb) {
      state.layout = lb.dataset.layout;
      save();
      render();
      return;
    }
    const btn = e.target.closest('[data-act]');
    if (!btn || btn.id === 'reload') return;
    const holder = btn.closest('[data-id]');
    const id = holder && holder.dataset.id;
    if (!id) return;
    const act = btn.dataset.act;
    if (act === 'row') { // two columns only: select
      state.selected = id;
      save();
      render();
      return;
    }
    if (act === 'toggleChat') return toggleIn(open, id);
    if (act === 'go') { // list layout: the row is the way in
      const go = btn.dataset.go;
      if (go === 'toggleChat') return toggleIn(open, id);
      if (['openSession', 'openFolder', 'openTranscript'].includes(go)) {
        // lag: from the press (the browser's input time) to here — a busy board shows up in the extension's log
        const lag = typeof e.timeStamp === 'number' && typeof performance !== 'undefined' ? Math.round(performance.now() - e.timeStamp) : undefined;
        vscode.postMessage({ type: go, sessionId: id, lag, held: pressStart ? Date.now() - pressStart : undefined });
        openingAt[id] = Date.now();
        render();
        setTimeout(render, OPENING_MS + 50);
      }
      return;
    }
    if (act === 'toggleFiles') return toggleIn(filesOpen, id);
    if (act === 'toggleSteps') return toggleIn(stepsOpen, id);
    if (act === 'toggleHist') return toggleIn(histOpen, id);
    if (act === 'toggleInfo') return toggleIn(infoOpen, id);
    if (act === 'markSeen') {
      const x = data.sessions.find((y) => y.sessionId === id);
      if (x) seen[id] = x.statusSince || Date.now();
      save();
      render();
      return;
    }
    vscode.postMessage({ type: act, sessionId: id, file: btn.dataset.file });
  });

  // Two columns: up / down move the selection.
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && (state.opts || state.sum)) { const b = state.opts ? 'optsbtn' : 'infobtn'; state.opts = state.sum = false; render(); $(b).focus && $(b).focus(); return; }
    if (layout() !== 'split' || (e.key !== 'ArrowDown' && e.key !== 'ArrowUp')) return;
    const row = e.target.closest && e.target.closest('.row');
    if (!row) return;
    const ids = data.sessions.map((s) => s.sessionId);
    const from = row.closest('[data-id]');
    const i = ids.indexOf(from ? from.dataset.id : state.selected) + (e.key === 'ArrowDown' ? 1 : -1);
    if (i < 0 || i >= ids.length) return;
    e.preventDefault();
    state.selected = ids[i];
    save();
    draw();
    const li = [...document.querySelectorAll('#list > li')].find((x) => x.dataset.id === ids[i]);
    if (li) li.querySelector('.row').focus({ preventScroll: false });
  });

  // Splitter: drag, arrows, double-click to reset.
  const sp = $('splitter');
  sp.addEventListener('pointerdown', (e) => {
    if (e.button !== 0) return;
    e.preventDefault();
    sp.setPointerCapture(e.pointerId);
    sp.classList.add('drag');
    document.body.classList.add('dragging');
    const left = $('app').getBoundingClientRect().left;
    const move = (ev) => { state.leftW = Math.min(Math.max(ev.clientX - left, MIN_W), maxW()); applyWidth(); };
    const end = () => {
      sp.classList.remove('drag');
      document.body.classList.remove('dragging');
      sp.removeEventListener('pointermove', move);
      for (const t of ['pointerup', 'pointercancel', 'lostpointercapture']) sp.removeEventListener(t, end);
      save();
    };
    sp.addEventListener('pointermove', move);
    for (const t of ['pointerup', 'pointercancel', 'lostpointercapture']) sp.addEventListener(t, end);
  });
  sp.addEventListener('keydown', (e) => {
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
    e.preventDefault();
    state.leftW = applyWidth() + (e.key === 'ArrowRight' ? 24 : -24);
    state.leftW = Math.min(Math.max(state.leftW, MIN_W), maxW());
    applyWidth();
    save();
  });
  sp.addEventListener('dblclick', () => { state.leftW = 460; applyWidth(); save(); });
  window.addEventListener('resize', () => render());

  $('reload').addEventListener('click', () => vscode.postMessage({ type: 'refresh' }));
  $('tgset').addEventListener('click', () => vscode.postMessage({ type: 'tgSetup' }));
  $('tgtest').addEventListener('click', () => vscode.postMessage({ type: 'tgTest' }));
  $('ntest').addEventListener('click', () => vscode.postMessage({ type: 'notifyTest' }));
  document.addEventListener('change', (e) => {
    const evm = e.target && /^ev-(done|waiting)-(popup|sound|telegram)$/.exec(e.target.id || '');
    if (evm) {
      events[evm[1]][evm[2]] = !!e.target.checked;
      vscode.postMessage({ type: 'event', kind: evm[1], ch: evm[2], on: !!e.target.checked }); // kept in the settings, every window follows
      render();
      return;
    }
    if (e.target && e.target.id === 'cute') { // the little characters: kept in the board's own state
      state.cute = !!e.target.checked;
      save();
      render();
      return;
    }
    if (e.target && e.target.id === 'chart') { // the activity chart: off by default, kept in the board's own state
      state.chart = !!e.target.checked;
      save();
      render();
      return;
    }
    if (e.target && e.target.id === 'replies') { // chat history without the steps: off by default, kept in the board's own state
      state.replies = !!e.target.checked;
      save();
      render();
      return;
    }
    if (!e.target || e.target.id !== 'vol') return;
    const v = Number(e.target.value);
    if (!okVol(v)) return;
    volume = v;
    vscode.postMessage({ type: 'volume', volume }); // on release: kept in the settings; the extension plays a sample
    render();
  });
  document.addEventListener('input', (e) => { // while dragging: the number follows the thumb
    if (e.target && e.target.id === 'vol') $('volv').textContent = Math.round(Number(e.target.value) * 100) + '%';
  });
  $('theme').addEventListener('change', (e) => {
    const v = e.target.value;
    if (!THEMES.includes(v)) return;
    theme = v;
    vscode.postMessage({ type: 'theme', theme }); // kept in the settings, every window follows
    render();
  });

  window.addEventListener('message', (e) => {
    const m = e.data;
    if (m.type === 'markUnread') {
      const x = data && data.sessions.find((y) => y.sessionId === m.sessionId);
      if (x && canMarkUnread(x)) {
        seen[x.sessionId] = 0;
        save();
        // A right-click on text selects the word under it (macOS): drop that, or the redraw would wait for it.
        const sel = document.getSelection && document.getSelection();
        if (sel && sel.anchorNode && $('app').contains(sel.anchorNode)) sel.removeAllRanges();
        pressedAt = 0;
        render();
      }
      return;
    }
    if (m.type === 'data') {
      data = m; receivedAt = Date.now(); gotData = true;
      if (m.lang === 'vi' || m.lang === 'en') lang = m.lang;
      if (THEMES.includes(m.theme)) theme = m.theme;
      if (m.events && EVS.every((ev) => m.events[ev] && ['popup', 'sound'].every((ch) => typeof m.events[ev][ch] === 'boolean') && [undefined, true, false].includes(m.events[ev].telegram)))
        events = { done: { telegram: false, ...m.events.done }, waiting: { telegram: false, ...m.events.waiting } }; // telegram: off when not sent
      if (okVol(m.volume)) volume = m.volume;
      tgReady = !!(m.telegram && m.telegram.ready);
      $('err').hidden = true;
      render();
    } else if (m.type === 'error') {
      $('err').textContent = L().readErr(m.message);
      $('err').hidden = false;
    }
  });
  setInterval(render, 15000);
  render();
</script>
</body>
</html>`;
}
