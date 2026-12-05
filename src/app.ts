import { execFile } from 'child_process';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import * as vscode from 'vscode';
import { collect, readSessionFiles, SessionView, stillSameProcess, TranscriptReader } from './sessions';
import { boardHtml } from './webview';
import { cachePath, loadCache, saveCache, scan, totals, UsageTotals } from './usage';
import { EDITOR_ENTRYPOINT, HEARTBEAT_MS, placeSessions, readWindows, requestClose, tabsDir, tabsOf, takeCloseRequests, WindowTabs, writePrivate } from './tabs';
import { claimOnce, diffEvents, NotifyEvent, pruneClaims, Snap, snap, speechText } from './notify';

const VIEW_TYPE = 'claudeSessions.board';
/** Bundled pictures (cute mode): app.js runs from out/src, so the extension root is two folders up. */
const MEDIA = vscode.Uri.file(path.join(__dirname, '..', '..', 'media'));
const CLAUDE_OPEN_SESSION = 'claude-vscode.editor.open';
/** Sessions started from the Claude editor extension; only those can be shown in a Claude tab. */
const JOB_ENTRYPOINT = 'sdk-cli';      // claude -p from a script or a scheduled job

function claudeDir(): string {
  const c = vscode.workspace.getConfiguration('claudeSessions').get<string>('claudeDir');
  return c && c.trim() ? c.trim().replace(/^~(?=$|\/)/, os.homedir()) : path.join(os.homedir(), '.claude');
}

type Lang = 'vi' | 'en';

/** claudeSessions.language: 'vi', 'en', or 'auto' (Cursor's display language). */
function lang(): Lang {
  const v = vscode.workspace.getConfiguration('claudeSessions').get<string>('language', 'auto');
  if (v === 'vi' || v === 'en') return v;
  return vscode.env.language.toLowerCase().startsWith('vi') ? 'vi' : 'en';
}

const THEMES = ['auto', 'fog', 'daylight', 'midnight', 'forest', 'dusk', 'graphite', 'ocean', 'ember', 'plum', 'contrast'];
function theme(): string {
  const v = vscode.workspace.getConfiguration('claudeSessions').get<string>('theme', 'auto');
  return THEMES.includes(v) ? v : 'auto';
}

const TEXT = {
  vi: {
    errTab: 'Không mở được tab Claude', errFolder: 'Không mở được thư mục', errTranscript: 'Không mở được file hội thoại', errFile: 'Không mở được file',
    copied: 'Đã sao chép session id', reply: 'Trả lời: ',
    errClose: 'Không đóng được session', closed: (name: string) => `Đã đóng session "${name}"`, closeYes: 'Đóng session',
    closeAsk: (name: string) => `Đóng tab và dừng Claude "${name}"? Session này có thể đang làm dở (hoặc là job / session terminal). Hội thoại vẫn còn, có thể mở lại sau.`,
    barWaiting: (n: number) => `$(bell) Claude ${n} chờ bạn duyệt`, barBusy: (n: number) => `$(pulse) Claude ${n} đang làm`, barIdle: (n: number) => `$(circle-outline) Claude ${n} rảnh`,
    none: 'Không có session nào', noteWaiting: ' — chờ bạn duyệt', noteBg: ' — việc nền đang chạy', clickToOpen: 'Bấm để mở bảng',
    openTab: 'Mở tab Claude', openBoard: 'Mở bảng', mute: 'Tắt báo session này',
    waiting: (name: string, project: string, why?: string) =>
      `Claude "${name}" (${project}) đang chờ bạn duyệt${why === 'permission prompt' ? ' quyền chạy lệnh' : why ? ': ' + why : ''}.`,
    done: (name: string, project: string, last?: string) => `Claude "${name}" (${project}) xong việc.${last ? ' ' + last : ''}`,
  },
  en: {
    errTab: 'Could not open the Claude tab', errFolder: 'Could not open the folder', errTranscript: 'Could not open the transcript', errFile: 'Could not open the file',
    copied: 'Session id copied', reply: 'Reply: ',
    errClose: 'Could not close the session', closed: (name: string) => `Closed session "${name}"`, closeYes: 'Close session',
    closeAsk: (name: string) => `Close the tab and stop Claude "${name}"? It may be in the middle of work (or is a job / terminal session). The conversation is kept and can be resumed.`,
    barWaiting: (n: number) => `$(bell) Claude ${n} waiting for you`, barBusy: (n: number) => `$(pulse) Claude ${n} working`, barIdle: (n: number) => `$(circle-outline) Claude ${n} idle`,
    none: 'No sessions', noteWaiting: ' — waiting for you', noteBg: ' — background work running', clickToOpen: 'Click to open the board',
    openTab: 'Open Claude tab', openBoard: 'Open board', mute: 'Mute this session',
    waiting: (name: string, project: string, why?: string) =>
      `Claude "${name}" (${project}) is waiting for you${why === 'permission prompt' ? ' to allow a tool' : why ? ': ' + why : ''}.`,
    done: (name: string, project: string, last?: string) => `Claude "${name}" (${project}) has finished.${last ? ' ' + last : ''}`,
  },
};
const T = () => TEXT[lang()];

function refreshMs(): number {
  const s = vscode.workspace.getConfiguration('claudeSessions').get<number>('refreshSeconds') ?? 5;
  return Math.max(2, s) * 1000;
}

function realLower(p: string): string {
  let r = path.resolve(p);
  try {
    r = fs.realpathSync(r);
  } catch {
    // gone: compare as written
  }
  return process.platform === 'darwin' || process.platform === 'win32' ? r.toLowerCase() : r;
}

function windowFolders(): string[] {
  return (vscode.workspace.workspaceFolders ?? []).map((f) => realLower(f.uri.fsPath));
}

/** True when `cwd` is (inside) a folder open in this window. */
function inThisWindow(cwd: string): boolean {
  if (!cwd) return false;
  const c = realLower(cwd);
  return windowFolders().some((w) => c === w || c.startsWith(w + path.sep));
}

/**
 * The session's Claude tab lives in this window: an editor session whose cwd is
 * exactly a folder of this window (the Claude extension starts sessions in the
 * workspace folder). A window that only holds a parent folder does not count —
 * opening the session there could attach a second process to it.
 */
function canOpenTab(s: SessionView): boolean {
  if (s.status === 'dead' || s.entrypoint !== EDITOR_ENTRYPOINT || !s.cwd) return false;
  const c = realLower(s.cwd);
  return windowFolders().includes(c);
}

/** "Claude Sessions" in the Output panel (and the window's log folder): what each open did and how long it took. */
let log: vscode.LogOutputChannel | undefined;

async function attempt(what: string, f: () => Thenable<unknown>): Promise<void> {
  try {
    await f();
  } catch (e) {
    log?.error(`[open] ${what}: ${e instanceof Error ? e.message : e}`);
    void vscode.window.showErrorMessage(`${what}: ${e instanceof Error ? e.message : e}`);
  }
}

/** One read loop per window, shared by the status bar, the notifications and the board. */
class Collector {
  latest: SessionView[] = [];
  /** False until the first read finished (latest is then real, not the empty start value). */
  hasRead = false;
  private reader = new TranscriptReader();
  private listeners = new Set<(v: SessionView[]) => void>();
  private timer: NodeJS.Timeout | undefined;
  private debounce: NodeJS.Timeout | undefined;
  private watcher: fs.FSWatcher | undefined;
  private stopped = false;

  start(): void {
    this.tick();
  }

  on(f: (v: SessionView[]) => void): vscode.Disposable {
    this.listeners.add(f);
    f(this.latest);
    return { dispose: () => this.listeners.delete(f) };
  }

  private lastTick = 0;

  /** Re-read now (and restart the period); at most once a second. */
  tick(): void {
    if (this.stopped) return;
    if (this.timer) clearTimeout(this.timer);
    const wait = 1000 - (Date.now() - this.lastTick);
    if (wait > 0) {
      this.timer = setTimeout(() => this.tick(), wait);
      return;
    }
    this.lastTick = Date.now();
    this.watch();
    try {
      this.latest = collect(claudeDir(), this.reader);
      this.hasRead = true;
      for (const f of this.listeners) {
        try {
          f(this.latest);
        } catch (e) {
          console.error('[claude-sessions] listener failed', e);
        }
      }
    } catch (e) {
      console.error('[claude-sessions] read failed', e);
    } finally {
      this.timer = setTimeout(() => this.tick(), refreshMs()); // re-reads the setting each time
    }
  }

  /** A session file changed: re-read shortly. */
  soon(): void {
    if (this.debounce) clearTimeout(this.debounce);
    this.debounce = setTimeout(() => this.tick(), 300);
  }

  /** Watch the sessions dir; re-created after an error or once the dir appears. */
  private watch(): void {
    if (this.watcher) return;
    try {
      const w = fs.watch(path.join(claudeDir(), 'sessions'), () => this.soon());
      w.on('error', () => {
        w.close();
        if (this.watcher === w) this.watcher = undefined;
      });
      this.watcher = w;
    } catch {
      // no sessions dir yet: the timer still polls and tries again
    }
  }

  dispose(): void {
    this.stopped = true;
    if (this.timer) clearTimeout(this.timer);
    if (this.debounce) clearTimeout(this.debounce);
    this.watcher?.close();
    this.listeners.clear();
  }
}

class Board {
  private static current: Board | undefined;
  private last: SessionView[] = [];
  private disposables: vscode.Disposable[] = [];
  /** Sessions the page shows open: only these carry their history (it is large). */
  private visible = new Set<string>();

  static show(collector: Collector): void {
    if (Board.current) {
      Board.current.panel.reveal();
      return;
    }
    const panel = vscode.window.createWebviewPanel(VIEW_TYPE, 'Claude Sessions', vscode.ViewColumn.Active, {
      enableScripts: true,
      retainContextWhenHidden: true,
      localResourceRoots: [MEDIA],
    });
    Board.current = new Board(panel, collector);
  }

  static revive(panel: vscode.WebviewPanel, collector: Collector): void {
    if (Board.current) {
      panel.dispose(); // one board per window
      Board.current.panel.reveal();
      return;
    }
    panel.webview.options = { enableScripts: true, localResourceRoots: [MEDIA] };
    Board.current = new Board(panel, collector);
  }

  /** New code loaded: let go of the open tab (still open) so the new code can take it over. */
  static detach(): vscode.WebviewPanel | undefined {
    const b = Board.current;
    if (!b) return undefined;
    b.dispose();
    return b.panel;
  }

  private constructor(
    private readonly panel: vscode.WebviewPanel,
    private readonly collector: Collector,
  ) {
    panel.iconPath = new vscode.ThemeIcon('pulse');
    panel.webview.html = boardHtml(panel.webview.cspSource, lang(), theme(), panel.webview.asWebviewUri(MEDIA).toString());
    this.disposables.push(
      panel.webview.onDidReceiveMessage((m) => attempt('Claude Sessions', () => this.onMessage(m))),
      panel.onDidChangeViewState(() => panel.visible && this.post(collector.latest)),
      panel.onDidDispose(() => this.dispose()),
      collector.on((v) => this.post(v)),
    );
    this.disposables.push({ dispose: () => this.unwatchTabs() });
    this.watchTabs();
  }

  /** Tokens over 1 / 7 / 30 days from every transcript; read again at most once a minute while the board is shown. */
  private usage: UsageTotals | undefined;
  private scanning = false;
  private closed = false;
  /** Last attempt, success or not: a failing scan is retried once a minute, not on every refresh. */
  private triedAt = 0;
  private refreshUsage(): void {
    if (this.scanning || this.closed || Date.now() - this.triedAt < 60e3) return;
    this.scanning = true;
    this.triedAt = Date.now();
    void (async () => {
      const t = Date.now();
      try {
        const dir = claudeDir();
        const file = cachePath(dir);
        const cache = loadCache(file); // shared by the windows: what another one read is not read again
        const changed = await scan(cache, dir, Date.now(), () => this.closed);
        if (changed) saveCache(cache, file); // also when the board closed part-way: the next open goes on from there
        if (this.closed) return;
        this.usage = totals(cache, Date.now());
        if (Date.now() - t > 2000) log?.info(`[usage] read ${Object.keys(cache.files).length} transcripts in ${Date.now() - t} ms`);
        this.post(this.last);
      } catch (e) {
        log?.warn(`[usage] ${e instanceof Error ? e.message : e}`);
      } finally {
        this.scanning = false;
      }
    })();
  }

  /** Another window's tab or focus changed: show it now, not at the next read. Re-armed on the next post if it fails. */
  private tabWatch: fs.FSWatcher | undefined;
  private tabTimer: NodeJS.Timeout | undefined;
  private watchTabs(): void {
    if (this.tabWatch || this.closed) return;
    try {
      fs.mkdirSync(tabsDir(), { recursive: true, mode: 0o700 });
      const w = fs.watch(tabsDir(), () => {
        if (!this.tabTimer) this.tabTimer = setTimeout(() => { this.tabTimer = undefined; this.post(this.last); }, 200);
      });
      w.on('error', () => this.unwatchTabs()); // folder removed: no crash, a fresh watch on the next post
      this.tabWatch = w;
    } catch (e) {
      log?.warn(`[tabs] ${e instanceof Error ? e.message : e}`);
    }
  }
  private unwatchTabs(): void {
    this.tabWatch?.close();
    this.tabWatch = undefined;
    if (this.tabTimer) clearTimeout(this.tabTimer);
    this.tabTimer = undefined;
  }

  private post(views: SessionView[]): void {
    this.last = views;
    if (!this.panel.visible) return;
    this.refreshUsage();
    if (!this.tabWatch || !fs.existsSync(tabsDir())) { this.unwatchTabs(); this.watchTabs(); } // a watch on a removed folder goes silent
    const screen = placeSessions(views, readWindows(), realLower);
    void this.panel.webview.postMessage({
      type: 'data',
      now: Date.now(),
      lang: lang(),
      theme: theme(),
      events: eventChoices(),
      volume: soundVolume(),
      usage: this.usage,
      sessions: views.map((s) => ({
        ...s,
        screen: screen.get(s.sessionId),
        history: this.visible.has(s.sessionId) ? s.history : [],
        historyCount: s.history.length,
        here: inThisWindow(s.cwd),
        canOpenTab: canOpenTab(s),
        job: s.entrypoint === JOB_ENTRYPOINT,
      })),
    });
  }

  private async onMessage(m: any): Promise<void> {
    if (m?.type === 'refresh') return this.collector.tick();
    if (m?.type === 'perf' && typeof m.ms === 'number') {
      log?.warn(`[board] slow redraw: ${m.ms} ms for ${m.rows} sessions`);
      return;
    }
    if (m?.type === 'theme' && THEMES.includes(m.theme)) {
      await vscode.workspace.getConfiguration('claudeSessions').update('theme', m.theme, vscode.ConfigurationTarget.Global);
      return;
    }
    if (m?.type === 'event' && EV_KINDS.includes(m.kind) && CHANS.includes(m.ch) && typeof m.on === 'boolean') {
      await setChan(m.kind, m.ch, m.on);
      return this.post(this.last); // redraw with the value in force (also when only kept in memory)
    }
    if (m?.type === 'volume' && typeof m.volume === 'number' && m.volume > 0 && m.volume <= 2) {
      await setVolume(m.volume);
      playSound('done'); // a spoken sample at the new level, in this window only
      return this.post(this.last);
    }
    if (m?.type === 'lang' && (m.lang === 'vi' || m.lang === 'en')) {
      await vscode.workspace.getConfiguration('claudeSessions').update('language', m.lang, vscode.ConfigurationTarget.Global);
      return; // the configuration listener re-reads and redraws
    }
    if (m?.type === 'visible') {
      const next = new Set<string>((Array.isArray(m.ids) ? m.ids : []).filter((x: unknown) => typeof x === 'string').slice(0, 50));
      const added = [...next].some((x) => !this.visible.has(x));
      this.visible = next;
      if (added) this.post(this.last); // send the newly opened session's history now
      return;
    }
    const s = this.last.find((x) => x.sessionId === m?.sessionId);
    const opening = m?.type === 'openSession' || m?.type === 'openFolder' || m?.type === 'openTranscript';
    if (!s) {
      if (opening) log?.warn(`[open] ${m.type} ${m.sessionId}: not in the last read, nothing opened`);
      return;
    }
    switch (m.type) {
      case 'openSession':
        if (!canOpenTab(s)) {
          log?.warn(`[open] openSession "${s.name}" ${s.sessionId}: no Claude tab can open in this window (status ${s.status}, entrypoint ${s.entrypoint}, cwd ${s.cwd})`);
          return;
        }
        if (typeof m.lag === 'number') log?.info(`[open] board: click handled ${m.lag} ms after the click event, button held ${m.held ?? '?'} ms`);
        return timed('openSession', s, () => attempt(T().errTab, () => vscode.commands.executeCommand(CLAUDE_OPEN_SESSION, s.sessionId)));
      case 'openFolder':
        if (s.cwd)
          return timed('openFolder', s, () => attempt(T().errFolder, () =>
            vscode.commands.executeCommand('vscode.openFolder', vscode.Uri.file(s.cwd), { forceNewWindow: true }),
          ));
        return;
      case 'openTranscript':
        if (s.transcriptPath)
          return timed('openTranscript', s, () => attempt(T().errTranscript, () =>
            vscode.window.showTextDocument(vscode.Uri.file(s.transcriptPath!), { preview: true }),
          ));
        return;
      case 'openFile': {
        // Only a file from this session's own list.
        const e = s.edited.find((x) => x.file === m.file);
        if (e) return attempt(T().errFile, () => vscode.window.showTextDocument(vscode.Uri.file(e.file), { preview: true }));
        return;
      }
      case 'closeSession':
        return attempt(T().errClose, () => this.closeSession(s));
      case 'copyId':
        await vscode.env.clipboard.writeText(s.sessionId);
        void vscode.window.setStatusBarMessage(T().copied, 2000);
        return;
    }
  }

  private closing = new Set<string>();
  /** Close the session's Claude tabs (in whichever window holds them), then stop its process. */
  private async closeSession(s: SessionView): Promise<void> {
    if (s.status === 'dead' || this.closing.has(s.sessionId)) return; // a second click while the first is under way: ignored
    this.closing.add(s.sessionId);
    try {
      const file = () => readSessionFiles(path.join(claudeDir(), 'sessions')).find((x) => x.sessionId === s.sessionId && x.pid === s.pid);
      const now = file(); // the status right now, not the one of the last read
      const idle = now?.status === 'idle' && !s.background && !s.maybeWaiting && s.entrypoint === EDITOR_ENTRYPOINT;
      if (!idle) { // work under way, a job, or a terminal session: ask first
        const yes = await vscode.window.showWarningMessage(T().closeAsk(s.name), { modal: true }, T().closeYes);
        if (yes !== T().closeYes) return;
      }
      const tabs = tabsOf(s.sessionId, this.last, readWindows(), realLower);
      log?.info(`[close] "${s.name}" ${s.sessionId} pid ${s.pid}: ${tabs.length} tab(s)`);
      for (const t of tabs) {
        try {
          if (t.pid === process.pid) await closeClaudeTabs([t.label]);
          else requestClose(t.pid, t.label);
        } catch (e) {
          log?.warn(`[close] tab "${t.label}" in window ${t.pid}: ${e instanceof Error ? e.message : e}`); // the process is still stopped
        }
      }
      // Then the process: after its tab had time to close (closing the tab may already end it).
      await new Promise((r) => setTimeout(r, tabs.length ? 1500 : 0));
      const f = file();
      if (f && stillSameProcess(f)) { // a reused pid, or no way to tell, is never signalled
        try {
          process.kill(f.pid, 'SIGTERM');
          log?.info(`[close] "${s.name}": stopped pid ${f.pid}`);
        } catch (e) {
          if ((e as NodeJS.ErrnoException).code !== 'ESRCH') throw e; // ended on its own meanwhile: done
        }
      } else log?.info(`[close] "${s.name}": process already gone or not ours to signal`);
      void vscode.window.setStatusBarMessage(T().closed(s.name), 3000);
      this.collector.tick();
    } finally {
      this.closing.delete(s.sessionId);
    }
  }

  private dispose(): void {
    this.closed = true; // a scan under way stops at its next chunk
    this.disposables.forEach((d) => d.dispose());
    this.disposables = [];
    if (Board.current === this) Board.current = undefined;
  }
}

/**
 * The running app of one window. The extension shell (extension.ts) owns the
 * command and the tab serializer and forwards them here, so this module can be
 * replaced by newly installed code without reloading the window.
 */
export interface App {
  open(): void;
  revive(panel: vscode.WebviewPanel): void;
  /** Release the open board tab without closing it (handed to the next App). */
  detachPanel(): vscode.WebviewPanel | undefined;
  /** What the next App needs to carry on: the last state of each session, so a change during the swap still notifies. */
  carry(): Carry;
  dispose(): void;
}

export interface Carry {
  prev?: Map<string, Snap>;
}

export function start(carried?: Carry): App {
  const subs: vscode.Disposable[] = [];
  try {
    return startIn(subs, carried);
  } catch (e) {
    subs.forEach((d) => d.dispose()); // failed part-way: leave nothing behind
    throw e;
  }
}

/** Log how long an open took: a slow or silent open shows up in "Claude Sessions" in the Output panel. */
async function timed(what: string, s: SessionView, f: () => Promise<void>): Promise<void> {
  const t = Date.now();
  log?.info(`[open] ${what} "${s.name}" ${s.sessionId}`);
  await f();
  const ms = Date.now() - t;
  (ms > 1500 ? log?.warn : log?.info)?.call(log, `[open] ${what} "${s.name}" took ${ms} ms`);
}

const CLAUDE_TAB = /claudeVSCodePanel$/;

/** Close this window's Claude tabs with these exact titles. */
async function closeClaudeTabs(labels: string[]): Promise<void> {
  const tabs = vscode.window.tabGroups.all.flatMap((g) => g.tabs).filter((t) =>
    t.input instanceof vscode.TabInputWebview && CLAUDE_TAB.test(t.input.viewType) && labels.includes(t.label));
  if (tabs.length) await vscode.window.tabGroups.close(tabs);
}

/**
 * Tell the board (in whichever window it is) which Claude tabs this window shows, and which one was focused
 * last. Written on every tab or window-focus change.
 */
function publishTabs(subs: vscode.Disposable[]): void {
  const file = path.join(tabsDir(), 'tabs-' + process.pid + '.json');
  let focusLabel: string | undefined;
  let focusAt: number | undefined;
  try { // new code after a reinstall: keep this window's last focus from the file the old code wrote
    const prev = JSON.parse(fs.readFileSync(file, 'utf8')) as WindowTabs;
    if (prev.pid === process.pid) ({ focusLabel, focusAt } = prev);
  } catch {
    /* none yet */
  }
  let timer: NodeJS.Timeout | undefined;
  const write = () => {
    timer = undefined;
    const tabs: WindowTabs['tabs'] = [];
    for (const g of vscode.window.tabGroups.all) {
      for (const t of g.tabs) {
        if (!(t.input instanceof vscode.TabInputWebview) || !CLAUDE_TAB.test(t.input.viewType)) continue;
        tabs.push({ label: t.label, visible: t.isActive });
        if (t.isActive && g.isActive && vscode.window.state.focused) {
          focusLabel = t.label;
          focusAt = Date.now();
        }
      }
    }
    const w: WindowTabs = { pid: process.pid, at: Date.now(), folders: windowFolders(), tabs, focusLabel, focusAt };
    try {
      writePrivate(file, JSON.stringify(w));
    } catch (e) {
      log?.warn(`[tabs] ${e instanceof Error ? e.message : e}`);
    }
    if (watch && !fs.existsSync(tabsDir())) { watch.close(); watch = undefined; } // a watch on a removed folder goes silent
    arm();
    take(); // also on the heartbeat, should a watch event be missed
  };
  const soon = () => {
    if (!timer) timer = setTimeout(write, 150); // a burst of tab events: one write
  };
  // Tabs the board (in another window) asked this window to close.
  let watch: fs.FSWatcher | undefined;
  const take = () => {
    const labels = takeCloseRequests();
    if (labels.length) {
      log?.info(`[close] closing ${labels.length} tab(s) asked by the board`);
      void closeClaudeTabs(labels).then(undefined, (e) => log?.warn(`[close] ${e instanceof Error ? e.message : e}`));
    }
  };
  const arm = () => {
    if (watch) return;
    try {
      watch = fs.watch(tabsDir(), take);
      watch.on('error', () => { watch?.close(); watch = undefined; }); // folder removed: armed again at the next write
      take();
    } catch {
      watch = undefined;
    }
  };
  subs.push(
    vscode.window.tabGroups.onDidChangeTabs(soon),
    vscode.window.tabGroups.onDidChangeTabGroups(soon),
    vscode.window.onDidChangeWindowState(soon),
    vscode.workspace.onDidChangeWorkspaceFolders(soon),
    (() => { const h = setInterval(soon, HEARTBEAT_MS); return { dispose: () => clearInterval(h) }; })(), // a heartbeat: the board drops files that stop being rewritten
    // Not removed here: new code starts before the old one stops and has already written the same file.
    // A closed window's file goes when the board sees its process is gone.
    { dispose: () => { if (timer) clearTimeout(timer); watch?.close(); watch = undefined; } },
  );
  write();
}

function startIn(subs: vscode.Disposable[], carried?: Carry): App {
  const ctx = { subscriptions: subs };
  log = vscode.window.createOutputChannel('Claude Sessions', { log: true });
  subs.push(log);
  publishTabs(subs);
  const collector = new Collector();
  ctx.subscriptions.push(collector);

  // Status bar + notifications.
  const item = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Left, 50);
  item.command = 'claudeSessions.open';
  ctx.subscriptions.push(item);
  let prev: Map<string, Snap> | undefined = carried?.prev;
  let lastPrune = 0;
  ctx.subscriptions.push(
    collector.on((all) => {
      if (!collector.hasRead || (!all.length && !prev)) return; // before the first read
      const now = Date.now();
      if (now - lastPrune > 3600e3) {
        pruneClaims(now);
        lastPrune = now;
      }
      if (prev) for (const ev of diffEvents(prev, all, now)) notify(ev, collector);
      const next = new Map(prev ?? []);
      for (const v of all) {
        // An unreadable status for one read keeps the last known state, so its transition is not lost.
        if (v.status === 'unknown' && next.has(v.sessionId)) continue;
        next.set(v.sessionId, snap(v, prev?.get(v.sessionId)));
      }
      // Sessions whose file is gone for good: drop after a day.
      for (const [id, sn] of next) if (!all.some((v) => v.sessionId === id) && now - (sn.statusSince ?? 0) > 24 * 3600e3) next.delete(id);
      prev = next;
      const live = all.filter((s) => s.status !== 'dead');
      const busy = live.filter((s) => s.status === 'busy');
      const wait = live.filter((s) => s.maybeWaiting);
      item.text = wait.length
        ? T().barWaiting(wait.length)
        : busy.length
          ? T().barBusy(busy.length)
          : T().barIdle(live.length);
      item.backgroundColor = wait.length ? new vscode.ThemeColor('statusBarItem.warningBackground') : undefined;
      const md = new vscode.MarkdownString();
      if (!live.length) md.appendText(T().none);
      for (const s of live) {
        const mark = s.maybeWaiting ? '⚠ ' : s.status === 'busy' ? '● ' : s.background ? '◐ ' : '○ ';
        const note = s.maybeWaiting ? T().noteWaiting : s.status === 'idle' && s.background ? T().noteBg : '';
        md.appendText(`${mark}${s.name}  (${s.project})${note}`);
        md.appendMarkdown('\n\n');
      }
      md.appendText(T().clickToOpen);
      item.tooltip = md;
      item.show();
    }),
  );
  // A language (or any) setting change: redraw now.
  ctx.subscriptions.push(
    vscode.workspace.onDidChangeConfiguration((e) => {
      if (e.affectsConfiguration('claudeSessions')) collector.tick();
    }),
  );
  collector.start();
  return {
    open: () => Board.show(collector),
    revive: (panel) => Board.revive(panel, collector),
    detachPanel: () => Board.detach(),
    carry: () => ({ prev }),
    dispose: () => {
      Board.detach(); // the tab itself stays: it is restored with the window, or taken over by new code
      subs.forEach((d) => d.dispose());
      subs.length = 0;
      stopNotifications();
    },
  };
}

type EvKind = 'done' | 'waiting';
type Chan = 'popup' | 'sound';
const EV_KINDS: EvKind[] = ['done', 'waiting'];
const CHANS: Chan[] = ['popup', 'sound'];

/**
 * What tells the person about each event: claudeSessions.notifyEvents, keys "done.popup", "done.sound",
 * "waiting.popup", "waiting.sound". Until it is set, the older claudeSessions.notify / .sound switches decide.
 * The code reloads itself on install, but a setting new in package.json is only registered at the next
 * window reload; until then a write fails ("not a registered configuration"), so the map is kept here.
 */
let pendingEvents: Record<string, boolean> | undefined;

function chanOn(kind: EvKind, ch: Chan): boolean {
  const cfg = vscode.workspace.getConfiguration('claudeSessions');
  const m = pendingEvents ?? cfg.inspect<Record<string, boolean>>('notifyEvents')?.globalValue;
  const v = m?.[`${kind}.${ch}`];
  if (typeof v === 'boolean') return v;
  return cfg.get<boolean>(ch === 'popup' ? 'notify' : 'sound', true);
}

function eventChoices(): Record<EvKind, Record<Chan, boolean>> {
  return { done: { popup: chanOn('done', 'popup'), sound: chanOn('done', 'sound') }, waiting: { popup: chanOn('waiting', 'popup'), sound: chanOn('waiting', 'sound') } };
}

async function setChan(kind: EvKind, ch: Chan, on: boolean): Promise<void> {
  const all: Record<string, boolean> = {};
  for (const k of EV_KINDS) for (const c of CHANS) all[`${k}.${c}`] = chanOn(k, c);
  all[`${kind}.${ch}`] = on;
  try {
    await vscode.workspace.getConfiguration('claudeSessions').update('notifyEvents', all, vscode.ConfigurationTarget.Global);
    pendingEvents = undefined;
  } catch {
    pendingEvents = all;
  }
}

let pendingVolume: number | undefined; // same reason as pendingEvents

/** afplay's -v: 1 plays the system sound as is; the board offers 0.1 to 2. */
function soundVolume(): number {
  const v = pendingVolume ?? vscode.workspace.getConfiguration('claudeSessions').get<number>('soundVolume', 1);
  return typeof v === 'number' && v > 0 ? Math.min(v, 2) : 1;
}

async function setVolume(v: number): Promise<void> {
  try {
    await vscode.workspace.getConfiguration('claudeSessions').update('soundVolume', v, vscode.ConfigurationTarget.Global);
    pendingVolume = undefined;
  } catch {
    pendingVolume = v;
  }
}

/**
 * Reads the notification aloud (macOS `say`, the system voice). Spoken into a temp file and played with afplay so the volume slider applies. One at a
 * time: events that arrive together are read one after the other. If `say` fails, the old chime plays instead.
 */
let speechQueue: Promise<void> = Promise.resolve();
function run(cmd: string, args: string[]): Promise<boolean> {
  return new Promise((res) => execFile(cmd, args, { timeout: 30_000 }, (err) => res(!err)));
}

function speak(text: string, kind: NotifyEvent['kind']): void {
  speechQueue = speechQueue.then(async () => {
    const vol = String(soundVolume());
    const file = path.join(os.tmpdir(), `claude-sessions-say-${process.pid}-${Date.now()}.aiff`);
    const ok = (await run('/usr/bin/say', ['-o', file, text])) && (await run('/usr/bin/afplay', ['-v', vol, file]));
    fs.rm(file, { force: true }, () => {});
    if (!ok) await run('/usr/bin/afplay', ['-v', vol, `/System/Library/Sounds/${kind === 'waiting' ? 'Ping' : 'Glass'}.aiff`]); // errors (no audio device) are not worth a message
  });
}

function playSound(kind: NotifyEvent['kind'], s?: SessionView): void {
  if (process.platform !== 'darwin') return;
  if (!s) return speak(speechText('done'), kind); // the volume sample
  if (!chanOn(kind, 'sound')) return;
  speak(speechText(kind), kind);
}

function notifyEnabled(s: SessionView, kind: EvKind): boolean {
  const cfg = vscode.workspace.getConfiguration('claudeSessions');
  if (!chanOn(kind, 'popup') && !chanOn(kind, 'sound')) return false; // nothing chosen for this event
  const muted = cfg.get<string[]>('notifyMuted', []);
  return !muted.includes(s.sessionId) && !muted.includes(s.name);
}

/**
 * One window tells the person: the window holding the session's Claude tab
 * claims at once, the others a refresh period later (in case none holds it).
 */
const pendingFires = new Set<NodeJS.Timeout>();

/** The event still describes the session as it is now (a delayed notification must not arrive stale). */
function stillTrue(ev: NotifyEvent, collector: Collector): boolean {
  const now = collector.latest.find((v) => v.sessionId === ev.session.sessionId);
  if (!now) return false;
  if (ev.kind === 'waiting') return now.status === 'waiting' && now.maybeWaiting?.since === ev.session.maybeWaiting?.since;
  return now.status === 'idle' && !now.background && now.statusSince === ev.session.statusSince;
}

function notify(ev: NotifyEvent, collector: Collector): void {
  const s = ev.session;
  if (!notifyEnabled(s, ev.kind)) return;
  const here = canOpenTab(s);
  const fire = () => {
    if (!stillTrue(ev, collector) || !claimOnce(ev.key)) return;
    playSound(ev.kind, s); // after the claim: one window speaks, not every open window
    if (!chanOn(ev.kind, 'popup')) return; // sound only
    const open = here ? T().openTab : T().openBoard;
    const mute = T().mute;
    const text =
      ev.kind === 'waiting'
        ? T().waiting(s.name, s.project, s.waitingFor)
        : T().done(s.name, s.project, s.lastAction && (s.lastActionReply ? T().reply : '') + s.lastAction);
    const show = ev.kind === 'waiting' ? vscode.window.showWarningMessage : vscode.window.showInformationMessage;
    void show(text, open, mute).then(async (pick) => {
      if (pick === open) {
        if (here) await attempt(T().errTab, () => vscode.commands.executeCommand(CLAUDE_OPEN_SESSION, s.sessionId));
        else await vscode.commands.executeCommand('claudeSessions.open');
      } else if (pick === mute) {
        const cfg = vscode.workspace.getConfiguration('claudeSessions');
        const muted = cfg.get<string[]>('notifyMuted', []);
        await cfg.update('notifyMuted', [...new Set([...muted, s.sessionId])], vscode.ConfigurationTarget.Global);
      }
    });
  };
  if (here) fire();
  else {
    const t = setTimeout(() => {
      pendingFires.delete(t);
      fire();
    }, refreshMs() + 1000);
    pendingFires.add(t);
  }
}

function stopNotifications(): void {
  for (const t of pendingFires) clearTimeout(t);
  pendingFires.clear();
}
