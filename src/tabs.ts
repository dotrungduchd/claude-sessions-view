// Which sessions are on screen. Each window (its own extension host) writes the Claude tabs it holds to a
// small file; the board reads every window's file and matches tabs to sessions by the tab's title (the
// Claude extension names a tab after its session, cut to 24 characters + "…") and the window's folders.
// No vscode import: the board side and the tests use it too.
import * as crypto from 'crypto';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';

export interface TabState {
  /** The tab's title as shown. */
  label: string;
  /** Shown in its editor group (the group's active tab). */
  visible: boolean;
}
export interface WindowTabs {
  pid: number;
  at: number;
  /** The window's folders, as the board compares them (real path, lower case). */
  folders: string[];
  tabs: TabState[];
  /** The Claude tab last focused in this window (window focused, that tab active), and when. */
  focusLabel?: string;
  focusAt?: number;
}
export type Screen = 'focus' | 'visible';
/** sessions/<pid>.json entrypoint of a session started from the Claude editor extension (the only ones with a tab). */
export const EDITOR_ENTRYPOINT = 'claude-vscode';

/** The folder only this user can open, shared with the token cache. */
export const privateDir = () => path.join(os.tmpdir(), 'claude-sessions-view-' + (process.getuid?.() ?? 'u'));
export const tabsDir = () => path.join(privateDir(), 'tabs');

/** Write a file that only this user can read, atomically, never through a planted file or link. */
export function writePrivate(file: string, text: string): void {
  const dir = path.dirname(file);
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  for (const d of [dir, path.dirname(dir)]) {
    if (!d.startsWith(privateDir())) continue;
    const st = fs.lstatSync(d);
    if (!st.isDirectory() || (process.getuid && st.uid !== process.getuid())) throw new Error('folder not ours: ' + d);
  }
  const tmp = file + '.' + process.pid + '.' + crypto.randomBytes(4).toString('hex') + '.tmp';
  fs.writeFileSync(tmp, text, { mode: 0o600, flag: 'wx' });
  fs.renameSync(tmp, file);
}

/** The Claude extension's tab title for a session name (its own rule: over 25 characters, 24 + "…"). */
export function tabTitle(name: string | undefined): string {
  if (!name) return 'Claude Code';
  return name.length > 25 ? name.substring(0, 24) + '…' : name;
}

/** A window rewrites its file at least this often; an older file belongs to a window that is gone (even if its pid was reused). */
export const HEARTBEAT_MS = 2 * 60e3;
const STALE_MS = 3 * HEARTBEAT_MS;

const alive = (pid: number) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch (e) {
    return (e as NodeJS.ErrnoException).code === 'EPERM';
  }
};

/** Every window's tabs; files of windows that are gone are removed. */
export function readWindows(dir = tabsDir(), isAlive = alive, now = Date.now()): WindowTabs[] {
  let names: string[];
  try {
    const st = fs.lstatSync(dir);
    if (!st.isDirectory() || (process.getuid && st.uid !== process.getuid())) return []; // not ours: read nothing from it
    names = fs.readdirSync(dir);
  } catch {
    return [];
  }
  const out: WindowTabs[] = [];
  for (const n of names) {
    const file = path.join(dir, n);
    try {
      const st = fs.lstatSync(file);
      if (n.endsWith('.tmp') || n.endsWith('.taken')) {
        if (now - st.mtimeMs > 3600e3) fs.rmSync(file, { force: true }); // left by a crash between write and rename
        continue;
      }
      if (/^(close|rename)-\d+-[0-9a-f]+\.json$/.test(n)) {
        if (now - st.mtimeMs > 2 * CLOSE_TTL_MS) fs.rmSync(file, { force: true }); // its window never took it
        continue;
      }
      if (!/^tabs-\d+\.json$/.test(n) || !st.isFile()) continue; // never a FIFO or a link
      const w = JSON.parse(fs.readFileSync(file, 'utf8')) as WindowTabs;
      if (!Number.isInteger(w.pid) || !Array.isArray(w.tabs) || !Array.isArray(w.folders)) continue;
      if (!isAlive(w.pid) || !(now - (w.at || 0) < STALE_MS)) {
        fs.rmSync(file, { force: true }); // a window closed or crashed without cleaning up
        continue;
      }
      out.push(w);
    } catch {
      /* being replaced, or broken: skip this read */
    }
  }
  return out;
}

type Tabbed = Array<{ sessionId: string; name: string; cwd: string; status?: string; entrypoint?: string }>;

/**
 * Which session a window's tab belongs to: the one session of that window's folders whose name gives the
 * tab's title. When two do, none (no guessing).
 */
export function tabMatcher(sessions: Tabbed, norm: (p: string) => string = (p) => p): (w: WindowTabs, label: string) => string | undefined {
  // Only live sessions of the editor extension have a Claude tab (not ended ones, jobs or terminal sessions).
  const tabbed = sessions.filter((s) => s.status !== 'dead' && (!s.entrypoint || s.entrypoint === EDITOR_ENTRYPOINT) && s.cwd);
  return (w, label) => {
    const l = label.trimEnd(); // the Claude extension pads duplicate titles with spaces
    const named = tabbed.filter((s) => tabTitle(s.name) === l).map((s) => ({ s, c: norm(s.cwd) }));
    const under = (f: string, c: string) => c === f || c.startsWith(f.endsWith(path.sep) ? f : f + path.sep);
    // The editor extension starts a session in the window's folder itself: an exact hit wins over one inside it.
    const exact = named.filter(({ c }) => w.folders.includes(c));
    const hits = exact.length ? exact : named.filter(({ c }) => w.folders.some((f) => under(f, c)));
    return hits.length === 1 ? hits[0].s.sessionId : undefined;
  };
}

/**
 * Sessions on screen. "focus": the Claude tab focused most recently across the windows, still shown;
 * "visible": a Claude tab shown in some window.
 */
export function placeSessions(sessions: Tabbed, wins: WindowTabs[], norm: (p: string) => string = (p) => p): Map<string, Screen> {
  const res = new Map<string, Screen>();
  const match = tabMatcher(sessions, norm);
  for (const w of wins) for (const t of w.tabs) if (t.visible) {
    const id = match(w, t.label);
    if (id) res.set(id, 'visible');
  }
  const last = wins.filter((w) => w.focusLabel && w.focusAt).sort((a, b) => b.focusAt! - a.focusAt!)[0];
  if (last && last.tabs.some((t) => t.visible && t.label.trimEnd() === last.focusLabel!.trimEnd())) {
    const id = match(last, last.focusLabel!);
    if (id) res.set(id, 'focus');
  }
  return res;
}

/**
 * The Claude tab of one session in each window that has it, shown or not: the window's pid and the tab's exact
 * title. A window with two tabs that both match (an ended session's tab left open under the same title, padded)
 * gives none: closing the wrong one is worse than closing none.
 */
export function tabsOf(sessionId: string, sessions: Tabbed, wins: WindowTabs[], norm: (p: string) => string = (p) => p): Array<{ pid: number; label: string }> {
  const match = tabMatcher(sessions, norm);
  const out: Array<{ pid: number; label: string }> = [];
  for (const w of wins) {
    const hits = w.tabs.filter((t) => match(w, t.label) === sessionId);
    if (hits.length === 1) out.push({ pid: w.pid, label: hits[0].label });
  }
  return out;
}

/** A close request older than this is ignored (the window was busy or gone; the person has moved on). */
export const CLOSE_TTL_MS = 30e3;

/** Ask the window with this pid to close its Claude tab with this exact title. */
export function requestClose(pid: number, label: string, dir = tabsDir(), now = Date.now()): void {
  writePrivate(path.join(dir, 'close-' + pid + '-' + crypto.randomBytes(4).toString('hex') + '.json'), JSON.stringify({ label, at: now }));
}

/** The tab titles other windows asked this window to close; each request is read once and removed. */
export function takeCloseRequests(pid = process.pid, dir = tabsDir(), now = Date.now()): string[] {
  return takeRequests('close', ['label'], pid, dir, now).map((r) => r.label);
}

/** Ask the window with this pid to rename its Claude tab of this session (that window shows Claude's own name box). */
export function requestRename(pid: number, sessionId: string, label: string, dir = tabsDir(), now = Date.now()): void {
  writePrivate(path.join(dir, 'rename-' + pid + '-' + crypto.randomBytes(4).toString('hex') + '.json'), JSON.stringify({ sessionId, label, at: now }));
}

/** The sessions other windows asked this window to rename; each request is read once and removed. */
export function takeRenameRequests(pid = process.pid, dir = tabsDir(), now = Date.now()): Array<{ sessionId: string; label: string }> {
  return takeRequests('rename', ['sessionId', 'label'], pid, dir, now).map((r) => ({ sessionId: r.sessionId, label: r.label }));
}

/** Requests `<kind>-<pid>-<hex>.json` for this window, fresh and with every field a string; each is read once and removed. */
function takeRequests(kind: 'close' | 'rename', fields: string[], pid: number, dir: string, now: number): Array<Record<string, string>> {
  const out: Array<Record<string, string>> = [];
  let names: string[];
  try {
    const st = fs.lstatSync(dir);
    if (!st.isDirectory() || (process.getuid && st.uid !== process.getuid())) return [];
    names = fs.readdirSync(dir);
  } catch {
    return [];
  }
  const mine = new RegExp('^' + kind + '-' + pid + '-[0-9a-f]+\\.json$');
  for (const n of names) {
    if (!mine.test(n)) continue;
    const file = path.join(dir, n);
    const taken = file + '.' + crypto.randomBytes(4).toString('hex') + '.taken';
    try {
      if (!fs.lstatSync(file).isFile()) continue; // never a FIFO or a link
      fs.renameSync(file, taken); // one taker only (old and new code run side by side during a reload)
    } catch {
      continue; // taken by the other copy of this window's code
    }
    try {
      const r = JSON.parse(fs.readFileSync(taken, 'utf8'));
      if (r && fields.every((f) => typeof r[f] === 'string') && typeof r.at === 'number' && Math.abs(now - r.at) < CLOSE_TTL_MS) out.push(r);
    } catch {
      /* broken: dropped */
    } finally {
      fs.rmSync(taken, { force: true });
    }
  }
  return out;
}

export type RenameRoute = 'ended' | 'stale' | 'here' | 'there' | 'terminal' | 'unclear';
/**
 * How a session is renamed. `running`: a process of it answers right now (checked at click time, not the last read).
 * Ended → the board writes its transcript. Running but shown as ended → stale (try again). Running with one Claude tab → that tab's window (this one or another).
 * Running from the editor with no tab told apart (two tabs with the same title) → unclear. Otherwise a terminal.
 */
export function renameRoute(running: boolean, entrypoint: string | undefined, tabs: Array<{ pid: number }>, me = process.pid, shownEnded = false): RenameRoute {
  if (!running) return 'ended';
  if (shownEnded) return 'stale'; // the last read called it ended (ps failed): its tabs were not matched
  if (tabs.some((t) => t.pid === me)) return 'here';
  if (tabs.length) return 'there';
  return entrypoint === undefined || entrypoint === EDITOR_ENTRYPOINT ? 'unclear' : 'terminal'; // no entrypoint: an older editor session, as tab matching takes it
}
