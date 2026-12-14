// Reads the state Claude Code keeps on disk for every running session:
//
//   <claudeDir>/sessions/<pid>.json          name, status (busy/idle), cwd, times
//   <claudeDir>/projects/<cwd slug>/<id>.jsonl the conversation, appended to as it runs
//
// Read-only. Never reads the *.key files next to the session files.

import { execFileSync } from 'child_process';
import * as fs from 'fs';
import * as path from 'path';

/** 'waiting' = Claude Code shows the person a prompt (permission, question): session file status, with waitingFor. */
export type Status = 'busy' | 'waiting' | 'idle' | 'dead' | 'unknown';

export interface SessionFile {
  pid: number;
  sessionId: string;
  cwd?: string;
  startedAt?: number;
  name?: string;
  /** Where `name` came from: 'derived' = made from the folder (e.g. "ass-api-02"); 'user' / 'auto' = a title (a rename from the tab shows as 'auto'). */
  nameSource?: string;
  status?: string;
  kind?: string;
  entrypoint?: string;
  updatedAt?: number;
  statusUpdatedAt?: number;
  /** Why a 'waiting' session waits, e.g. "permission prompt". */
  waitingFor?: string;
  /** Process start as `ps -o lstart` prints it, in UTC (e.g. "Mon Nov 30 04:57:40 2026"). */
  procStart?: string;
}

export interface Turn {
  /** 'you' = typed by the person, 'claude' = reply text, 'tool' = a tool call. */
  who: 'you' | 'claude' | 'tool';
  text: string;
  at?: number;
}

export const RECENT_TURNS = 12;
/** Earlier exchanges kept per session (within the part of the transcript read). */
export const HISTORY = 30;

export interface Exchange {
  prompt: Turn;
  reply?: Turn;
  steps: number;
}

export interface TranscriptInfo {
  lastPrompt?: string;
  lastPromptAt?: number;
  lastAction?: string;
  /** lastAction is a reply's first line (not a tool call). */
  lastActionReply?: boolean;
  lastActionAt?: number;
  title?: string;
  /** The last name set by /rename or the board (a `custom-title` line). */
  customTitle?: string;
  /** Times (ms) of the user/assistant entries seen in the activity window. */
  times: number[];
  /** The latest prompt, then the last RECENT_TURNS steps since it, oldest first. */
  recent?: Turn[];
  /** Claude's last reply text since the latest prompt. */
  lastReply?: Turn;
  /** Steps (replies and tool calls) since the latest prompt, all of them. */
  steps?: number;
  /** Earlier exchanges, oldest first, at most HISTORY. */
  history?: Exchange[];
  /** Tool calls with no result yet: tool_use id -> { name, at }. */
  pending?: Map<string, { name: string; at: number }>;
  /** Edit/Write calls waiting for their result: tool_use id -> file. */
  pendingEdits?: Map<string, { file: string; at: number }>;
  /** Plain (not background) Bash calls by id: when they were made, and whether their result came back. */
  fgBash?: Map<string, { at: number; done: boolean }>;
  /** When Bash run_in_background and Monitor calls were made (they start shells meant to outlive the turn). */
  bgCalls?: number[];
  /** Files changed by a successful Edit/Write: path -> time of the last change. */
  edits?: Map<string, number>;
  /** Tokens per local day (YYYY-MM-DD), each assistant message counted once. */
  tokens?: Map<string, Tokens>;
  /** Assistant message ids already counted, with the usage counted for them. */
  counted?: Map<string, { day: string; u: Tokens }>;
  /** Earliest entry time read: tokens before it are not known. */
  coveredFrom?: number;
}

export interface Tokens {
  input: number;
  output: number;
  cacheRead: number;
  cacheWrite: number;
}

const EDIT_TOOLS = new Set(['Edit', 'Write', 'MultiEdit', 'NotebookEdit']);
/** Two live sessions changing one file within this window are flagged. */
export const CONFLICT_MS = 6 * 3600e3;
/** How far back the first read of a transcript may go to cover today. */
export const MAX_BACK_BYTES = 32 * 1024 * 1024;

export function dayKey(ms: number): string {
  const d = new Date(ms);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export function startOfDay(ms: number): number {
  const d = new Date(ms);
  d.setHours(0, 0, 0, 0);
  return d.getTime();
}

export function tokenTotal(t: Tokens): number {
  return t.input + t.output + t.cacheRead + t.cacheWrite;
}

/** A tool call without a result for this long, while busy, may be waiting for the person's approval. */
export const WAIT_HINT_MS = 20_000;

export interface SessionView {
  pid: number;
  sessionId: string;
  name: string;
  cwd: string;
  project: string;
  status: Status;
  statusSince?: number;
  startedAt?: number;
  updatedAt?: number;
  entrypoint?: string;
  kind?: string;
  lastPrompt?: string;
  lastPromptAt?: number;
  lastAction?: string;
  /** lastAction is a reply's first line (not a tool call). */
  lastActionReply?: boolean;
  lastActionAt?: number;
  recent: Turn[];
  lastReply?: Turn;
  steps: number;
  history: Exchange[];
  waitingFor?: string;
  /** Busy with a tool call that has had no result for WAIT_HINT_MS and no command running for it: maybe waiting for approval. */
  maybeWaiting?: { tool: string; since: number };
  /** A Bash command of this session is running (its shell started after the call). */
  running?: { tool: string; since: number };
  /** Work that goes on after the main turn ended: background commands and agents. */
  background?: { shells: number; agents: string[] };
  /** Files changed by this session, latest first. */
  edited: { file: string; at: number }[];
  /** The repositories of the edited files (git root folder names), latest edit first, at most 3. */
  repos?: string[];
  /** Files another live session also changed within CONFLICT_MS. */
  conflicts?: { file: string; with: string[] }[];
  /** Tokens used today (local day). */
  tokensToday?: Tokens;
  /** Set when the read does not reach back to midnight: today's tokens count from this time. */
  tokensFrom?: number;
  /** Entries per bucket, oldest first, ending at `now`. */
  activity: number[];
  transcriptPath?: string;
  transcriptBytes?: number;
}

export const ACTIVITY_BUCKETS = 24;
export const BUCKET_MS = 15 * 60 * 1000; // 24 x 15 min = the last 6 hours
const WINDOW_MS = ACTIVITY_BUCKETS * BUCKET_MS;
/** Bytes read from the end of a transcript the first time it is seen, and at most per refresh. */
export const FIRST_READ_BYTES = 4 * 1024 * 1024;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** A process with this pid exists and belongs to this user (EPERM = someone else's, so not our Claude). */
export function isAlive(pid: number): boolean {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

export interface ProcSnapshot {
  /** Start time (ms) of every process. */
  starts: Map<number, number>;
  /** Start times of the shells Claude Code runs commands in, by parent pid. */
  shells: Map<number, number[]>;
}

/** Calls kept per transcript for matching shells to them. */
const KEEP_CALLS = 300;
/** A shell starts this soon after its Bash call (ps start times are whole seconds). */
const SHELL_AFTER_CALL_MS = 10_000;

/** A background call this long before a shell may still be its own (it waited for the person's approval). */
const BG_CALL_BEFORE_MS = 5 * 60_000;

/**
 * Whether a shell (by its start time) was left behind: a plain Bash call made just before it has returned, no
 * plain call made then is still open, and no background call (Bash run_in_background, Monitor, or a call sent
 * to the background) was made in the minutes before it. Anything else keeps the shell counted.
 */
export function leftBehind(start: number, info: Pick<TranscriptInfo, 'fgBash' | 'bgCalls'>): boolean {
  return shellVerdict(start, info) === 'left';
}
type Verdict = 'left' | 'bg' | 'unknown';
function shellVerdict(start: number, info: Pick<TranscriptInfo, 'fgBash' | 'bgCalls'>): Verdict {
  if ((info.bgCalls ?? []).some((at) => start >= at - 2000 && start <= at + BG_CALL_BEFORE_MS)) return 'bg';
  let returned = false;
  for (const c of info.fgBash?.values() ?? []) {
    if (start < c.at - 2000 || start > c.at + SHELL_AFTER_CALL_MS) continue;
    if (!c.done) return 'unknown'; // a call of that moment is still running: the shell may be its own
    returned = true;
  }
  return returned ? 'left' : 'unknown';
}

/** Verdicts on shells (session pid + start) found in a subagent transcript: a left-behind shell stays one. */
const leftCache = new Map<string, { verdict: Verdict; at: number }>();
/** Calls of a subagent transcript, by file: read again only when the file changed. */
const agentCalls = new Map<string, { size: number; mtime: number; calls: Pick<TranscriptInfo, 'fgBash' | 'bgCalls'> }>();
/** A "not found" verdict is looked at again after this (the call's result may come later). */
const RECHECK_MS = 60_000;

/**
 * leftBehind, also for shells started by a subagent: its own transcript (`<session>/subagents/*.jsonl`) holds
 * the Bash call. Only files written around the shell's start are read, and a found verdict is kept.
 */
export function leftBehindAnywhere(start: number, pid: number, info: Pick<TranscriptInfo, 'fgBash' | 'bgCalls'>, transcriptPath: string, sessionId: string, now: number): boolean {
  const key = pid + ':' + start;
  const c = leftCache.get(key);
  if (c && (c.verdict !== 'unknown' || now - c.at < RECHECK_MS)) return c.verdict === 'left';
  // Every call made around that moment, in the session and its subagents, judged together: a background call
  // anywhere then keeps the shell counted (two shells of the same second cannot be told apart). A shell found
  // left behind, or next to a background call, keeps that verdict; "unknown" is looked at again later.
  const all: Pick<TranscriptInfo, 'fgBash' | 'bgCalls'> = { fgBash: new Map(info.fgBash ?? []), bgCalls: [...(info.bgCalls ?? [])] };
  const dir = path.join(path.dirname(transcriptPath), sessionId, 'subagents');
  let names: string[] = [];
  try {
    names = fs.readdirSync(dir).filter((n) => n.endsWith('.jsonl'));
  } catch {
    /* no subagents */
  }
  for (const n of names) {
    const file = path.join(dir, n);
    try {
      const st = fs.lstatSync(file);
      // A file the subagent was writing when the shell started: born before it, written after it.
      if (!st.isFile() || st.mtimeMs < start - 2000 || st.birthtimeMs > start + SHELL_AFTER_CALL_MS || st.size > MAX_AGENT_READ) continue;
      let got = agentCalls.get(file);
      if (!got || got.size !== st.size || got.mtime !== st.mtimeMs) {
        const sub: TranscriptInfo = { times: [] };
        for (const line of fs.readFileSync(file, 'utf8').split('\n')) {
          if (!line.includes('"tool_')) continue; // only calls and results matter here
          try {
            applyEntry(sub, { ...JSON.parse(line), isSidechain: false });
          } catch {
            /* a line being written */
          }
        }
        got = { size: st.size, mtime: st.mtimeMs, calls: { fgBash: sub.fgBash, bgCalls: sub.bgCalls } };
        if (agentCalls.size > 200) agentCalls.clear();
        agentCalls.set(file, got);
      }
      const sub = got.calls;
      for (const [id, v] of sub.fgBash ?? []) all.fgBash!.set(n + ':' + id, v);
      all.bgCalls!.push(...(sub.bgCalls ?? []));
    } catch {
      /* removed meanwhile */
    }
  }
  const verdict = shellVerdict(start, all);
  if (leftCache.size > 500) leftCache.clear();
  leftCache.set(key, { verdict, at: now });
  return verdict === 'left';
}
/** A subagent transcript larger than this is not read for it (the shell then counts, as before). */
const MAX_AGENT_READ = 32 * 1024 * 1024;

/** Parses `ps -o pid=,ppid=,lstart=,command= -A` (lstart is local time, 5 words). */
export function parsePs(text: string): ProcSnapshot {
  const starts = new Map<number, number>();
  const shells = new Map<number, number[]>();
  for (const line of text.split('\n')) {
    const m = line.trim().match(/^(\d+)\s+(\d+)\s+(\S+\s+\S+\s+\d+\s+[\d:]+\s+\d{4})\s*(.*)$/);
    if (!m) continue;
    const t = Date.parse(m[3]);
    if (Number.isNaN(t)) continue;
    starts.set(Number(m[1]), t);
    // Bash tool commands run as `<shell> -c source ~/.claude/shell-snapshots/... && <command>`
    if (m[4].includes('/.claude/shell-snapshots/')) {
      const ppid = Number(m[2]);
      shells.set(ppid, [...(shells.get(ppid) ?? []), t]);
    }
  }
  return { starts, shells };
}

let lastGood: ProcSnapshot | undefined;

/** One `ps` of every process. On failure, the last good snapshot (so sessions do not flash "dead"). */
export function psSnapshot(): ProcSnapshot {
  try {
    const out = execFileSync('ps', ['-ww', '-o', 'pid=,ppid=,lstart=,command=', '-A'], {
      encoding: 'utf8',
      timeout: 2000,
      maxBuffer: 32 * 1024 * 1024,
      env: { ...process.env, LC_ALL: 'C' }, // lstart in English
    });
    const snap = parsePs(out);
    if (snap.starts.size) lastGood = snap;
    return snap.starts.size ? snap : lastGood ?? snap;
  } catch {
    return lastGood ?? { starts: new Map(), shells: new Map() };
  }
}

/** Start time (ms) of each running pid. Missing pids are absent. */
export function processStarts(pids: number[], snap = psSnapshot()): Map<number, number> {
  const out = new Map<number, number>();
  for (const p of pids) {
    const t = snap.starts.get(p);
    if (t !== undefined) out.set(p, t);
  }
  return out;
}

/**
 * The pid still runs the process that wrote the session file. The file keeps
 * the start time in UTC; a pid reused by another process after a crash or a
 * reboot starts at a different time.
 */
export function sameProcess(s: SessionFile, startMs: number | undefined): boolean {
  if (startMs === undefined) return false;
  if (!s.procStart) return true; // older file: nothing to compare with
  const utc = Date.parse(s.procStart + ' UTC');
  const local = Date.parse(s.procStart);
  return [utc, local].some((t) => !Number.isNaN(t) && Math.abs(t - startMs) <= 3000);
}

/**
 * Before a signal: the pid still runs the very process that wrote this file, checked by a fresh `ps` of that
 * pid. Stricter than livePids: no cached snapshot when `ps` fails, and a file without a start time is refused.
 */
export function stillSameProcess(f: SessionFile, run: (pid: number) => string = psStartOf): boolean {
  if (!f.procStart || !isAlive(f.pid)) return false;
  try {
    const t = Date.parse(run(f.pid).trim());
    return !Number.isNaN(t) && sameProcess(f, t);
  } catch {
    return false;
  }
}
const psStartOf = (pid: number) =>
  execFileSync('ps', ['-o', 'lstart=', '-p', String(pid)], { encoding: 'utf8', timeout: 2000, env: { ...process.env, LC_ALL: 'C' } });

export function livePids(sessions: SessionFile[], snap = psSnapshot()): Set<number> {
  const starts = processStarts(sessions.map((s) => s.pid), snap);
  return new Set(sessions.filter((s) => isAlive(s.pid) && sameProcess(s, starts.get(s.pid))).map((s) => s.pid));
}

export function readSessionFiles(sessionsDir: string): SessionFile[] {
  let names: string[];
  try {
    names = fs.readdirSync(sessionsDir);
  } catch {
    return [];
  }
  const out: SessionFile[] = [];
  for (const n of names) {
    if (!/^\d+\.json$/.test(n)) continue;
    try {
      const d = JSON.parse(fs.readFileSync(path.join(sessionsDir, n), 'utf8'));
      if (typeof d?.sessionId === 'string' && UUID.test(d.sessionId) && Number.isInteger(d?.pid)) out.push(d);
    } catch {
      // half-written file: next refresh picks it up
    }
  }
  return out;
}

/** Claude Code names a project folder after its cwd, every non-alphanumeric as '-'. */
export function projectSlug(cwd: string): string {
  return cwd.replace(/[^a-zA-Z0-9]/g, '-');
}

const misses = new Map<string, number>();
const MISS_TTL_MS = 60_000;

export function findTranscript(projectsDir: string, cwd: string | undefined, sessionId: string, now = Date.now()): string | undefined {
  if (!UUID.test(sessionId)) return undefined;
  if (cwd) {
    const p = path.join(projectsDir, projectSlug(cwd), sessionId + '.jsonl');
    if (fs.existsSync(p)) return p;
  }
  // Not at its cwd path: scan every project folder, at most once a minute per session.
  const key = projectsDir + '|' + sessionId;
  const miss = misses.get(key);
  if (miss !== undefined && now - miss < MISS_TTL_MS) return undefined;
  misses.set(key, now);
  try {
    for (const d of fs.readdirSync(projectsDir)) {
      const p = path.join(projectsDir, d, sessionId + '.jsonl');
      if (fs.existsSync(p)) {
        misses.delete(key);
        return p;
      }
    }
  } catch {
    // no projects dir
  }
  return undefined;
}

const TAG_BLOCK = /<([a-zA-Z][\w-]*)(\s[^>]*)?>[\s\S]*?<\/\1>/g;
/** Lines the harness writes as user text. */
const HARNESS_TEXT = /^\[Request interrupted by user[^\]]*\]$/;

/** The words the user typed: harness blocks (<system-reminder>, <ide_…>, …) removed. */
export function promptText(content: unknown): string | undefined {
  let parts: string[] = [];
  if (typeof content === 'string') parts = [content];
  else if (Array.isArray(content)) {
    for (const c of content) {
      if (c && typeof c === 'object') {
        if ((c as any).type === 'tool_result') return undefined;
        if ((c as any).type === 'text' && typeof (c as any).text === 'string') parts.push((c as any).text);
      }
    }
  }
  const text = tidy(parts.map((p) => p.replace(TAG_BLOCK, ' ')).join('\n'));
  return text && !HARNESS_TEXT.test(text) ? text : undefined;
}

/**
 * recent = the person's latest prompt, then what happened since: a new prompt
 * starts it over; past RECENT_TURNS the middle goes, the prompt always stays.
 */
function pushTurn(info: TranscriptInfo, t: Turn): void {
  if (t.who === 'you') {
    // The exchange that just ended goes to the history (texts clipped: it is sent to the board every refresh).
    const prev = info.recent?.[0];
    if (prev?.who === 'you') {
      const h = (info.history ??= []);
      h.push({
        prompt: { ...prev, text: clip(prev.text, 3000) },
        reply: info.lastReply ? { ...info.lastReply, text: clip(info.lastReply.text, 6000) } : undefined,
        steps: info.steps ?? 0,
      });
      if (h.length > HISTORY) h.splice(0, h.length - HISTORY);
    }
    info.recent = [t];
    info.lastReply = undefined;
    info.steps = 0;
    return;
  }
  info.steps = (info.steps ?? 0) + 1;
  if (t.who === 'claude') info.lastReply = t;
  const r = (info.recent ??= []);
  r.push(t);
  if (r.length > RECENT_TURNS) {
    const keepFirst = r[0].who === 'you' ? 1 : 0;
    r.splice(keepFirst, r.length - RECENT_TURNS);
  }
}

/** Keeps line breaks (lists, tables, code read as written); trims line ends and runs of blank lines. */
export function tidy(s: string): string {
  return s
    .replace(/\r\n?/g, '\n')
    .replace(/[ \t]+$/gm, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/** Cut to n characters, line breaks kept. */
function clip(s: string, n: number): string {
  s = tidy(s);
  return s.length > n ? s.slice(0, n - 1) + '…' : s;
}

function short(s: string, n: number): string {
  s = s.replace(/\s+/g, ' ').trim();
  return s.length > n ? s.slice(0, n - 1) + '…' : s;
}

/** The last thing an assistant message did: a tool call ("Bash: Run tests") or a reply (its first line; reply = true, the page adds the word). */
export function actionInfo(content: unknown): { text: string; reply: boolean } | undefined {
  if (!Array.isArray(content)) return undefined;
  let out: { text: string; reply: boolean } | undefined;
  for (const c of content as any[]) {
    if (c?.type === 'tool_use') {
      const i = c.input ?? {};
      const pick = [i.description, i.file_path, i.pattern, i.query, i.skill, i.command, i.url].find((x) => typeof x === 'string' && x);
      const what = (pick as string | undefined) ?? '';
      out = { text: short(`${c.name}${what ? ': ' + what : ''}`, 160), reply: false };
    } else if (c?.type === 'text' && typeof c.text === 'string' && c.text.trim()) {
      out = { text: short(c.text.trim().split('\n')[0], 160), reply: true };
    }
  }
  return out;
}

export function actionText(content: unknown): string | undefined {
  return actionInfo(content)?.text;
}

/** Folds one transcript line into `info`. Subagent (sidechain) lines are skipped. */
export function applyEntry(info: TranscriptInfo, d: any): void {
  if (!d || typeof d !== 'object' || d.isSidechain) return;
  const t = typeof d.timestamp === 'string' ? Date.parse(d.timestamp) : NaN;
  if (d.type === 'custom-title' && typeof d.customTitle === 'string' && d.customTitle) info.title = info.customTitle = d.customTitle;
  else if (d.type === 'ai-title' && d.aiTitle && !info.title) info.title = d.aiTitle;
  // A message the person sent while Claude was working ("absorbed mid-turn").
  const a = d.type === 'attachment' ? d.attachment : undefined;
  if (a?.type === 'queued_command' && a.origin?.kind === 'human' && a.commandMode === 'prompt') {
    const p = promptText(a.prompt);
    if (p) {
      info.lastPrompt = clip(p, 600);
      if (!Number.isNaN(t)) info.lastPromptAt = t;
      pushTurn(info, { who: 'you', text: clip(p, 4000), at: Number.isNaN(t) ? undefined : t });
    }
    return;
  }
  if (d.type !== 'user' && d.type !== 'assistant') return;
  if (!Number.isNaN(t)) info.times.push(t);
  const content = d.message?.content;
  if (!Number.isNaN(t) && (info.coveredFrom === undefined || t < info.coveredFrom)) info.coveredFrom = t;
  if (Array.isArray(content)) {
    const pending = (info.pending ??= new Map());
    const pendingEdits = (info.pendingEdits ??= new Map());
    for (const c of content as any[]) {
      if (d.type === 'assistant' && c?.type === 'tool_use' && typeof c.id === 'string') {
        pending.set(c.id, { name: String(c.name ?? ''), at: Number.isNaN(t) ? 0 : t });
        if (!Number.isNaN(t) && (c.name === 'Monitor' || (c.name === 'Bash' && !!c.input?.run_in_background && c.input.run_in_background !== 'false'))) {
          (info.bgCalls ??= []).push(t);
          if (info.bgCalls.length > KEEP_CALLS) info.bgCalls.shift();
        } else if (!Number.isNaN(t) && c.name === 'Bash') {
          const fg = (info.fgBash ??= new Map());
          fg.set(c.id, { at: t, done: false });
          if (fg.size > KEEP_CALLS) fg.delete(fg.keys().next().value!);
        }
        const file = c.input?.file_path ?? c.input?.notebook_path;
        if (EDIT_TOOLS.has(c.name) && typeof file === 'string' && file) pendingEdits.set(c.id, { file, at: Number.isNaN(t) ? 0 : t });
      } else if (d.type === 'user' && c?.type === 'tool_result' && typeof c.tool_use_id === 'string') {
        pending.delete(c.tool_use_id);
        const fg = info.fgBash?.get(c.tool_use_id);
        if (fg) {
          // A plain call sent to the background while it ran (Ctrl+B, or by Claude Code): its result carries a
          // background task id, and its shell keeps working.
          const bgId = d.toolUseResult?.backgroundTaskId;
          if ((typeof bgId === 'string' && bgId) || /running in background with ID/.test(typeof c.content === 'string' ? c.content : JSON.stringify(c.content ?? ''))) {
            info.fgBash!.delete(c.tool_use_id);
            (info.bgCalls ??= []).push(fg.at);
            if (info.bgCalls.length > KEEP_CALLS) info.bgCalls.shift();
          } else fg.done = true;
        }
        const ed = pendingEdits.get(c.tool_use_id);
        if (ed) {
          pendingEdits.delete(c.tool_use_id);
          // Only a change that happened: a denied or failed call comes back with is_error.
          if (!c.is_error) (info.edits ??= new Map()).set(ed.file, Number.isNaN(t) ? ed.at : t);
        }
      }
    }
  }
  const usage = d.type === 'assistant' ? d.message?.usage : undefined;
  if (usage && !Number.isNaN(t)) {
    // One message spans several lines that repeat its usage (possibly growing):
    // count each message once, at the largest values seen.
    const id = typeof d.message?.id === 'string' ? d.message.id : undefined;
    const n = (x: unknown) => (typeof x === 'number' && Number.isFinite(x) ? x : 0);
    const u: Tokens = {
      input: n(usage.input_tokens),
      output: n(usage.output_tokens),
      cacheRead: n(usage.cache_read_input_tokens),
      cacheWrite: n(usage.cache_creation_input_tokens),
    };
    const counted = (info.counted ??= new Map());
    const before = id ? counted.get(id) : undefined;
    const k = before?.day ?? dayKey(t);
    const tok = (info.tokens ??= new Map());
    const cur = tok.get(k) ?? { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 };
    const add: Tokens = before
      ? {
          input: Math.max(0, u.input - before.u.input),
          output: Math.max(0, u.output - before.u.output),
          cacheRead: Math.max(0, u.cacheRead - before.u.cacheRead),
          cacheWrite: Math.max(0, u.cacheWrite - before.u.cacheWrite),
        }
      : u;
    cur.input += add.input;
    cur.output += add.output;
    cur.cacheRead += add.cacheRead;
    cur.cacheWrite += add.cacheWrite;
    tok.set(k, cur);
    if (tok.size > 3) tok.delete(tok.keys().next().value as string);
    if (id) {
      const prev = before?.u ?? { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 };
      counted.set(id, {
        day: k,
        u: {
          input: Math.max(prev.input, u.input),
          output: Math.max(prev.output, u.output),
          cacheRead: Math.max(prev.cacheRead, u.cacheRead),
          cacheWrite: Math.max(prev.cacheWrite, u.cacheWrite),
        },
      });
      if (counted.size > 5000) counted.delete(counted.keys().next().value as string);
    }
  }
  // Typed by the person: not a harness note (isMeta), not the summary written
  // when the conversation was compacted, not a task / peer-session message.
  const typed = !d.isMeta && !d.isCompactSummary && (d.turnOrigin === undefined || d.turnOrigin === 'human');
  if (d.type === 'user' && typed) {
    const p = promptText(content);
    if (p) {
      // A new prompt: calls still open from earlier turns will never get a result.
      info.pending?.clear();
      info.pendingEdits?.clear();
      info.lastPrompt = clip(p, 600);
      if (!Number.isNaN(t)) info.lastPromptAt = t;
      pushTurn(info, { who: 'you', text: clip(p, 4000), at: Number.isNaN(t) ? undefined : t });
    }
  } else if (d.type === 'assistant') {
    const a = actionInfo(content);
    if (a) {
      info.lastAction = a.text;
      info.lastActionReply = a.reply;
      if (!Number.isNaN(t)) info.lastActionAt = t;
    }
    if (Array.isArray(content)) {
      for (const c of content as any[]) {
        const at = Number.isNaN(t) ? undefined : t;
        if (c?.type === 'text' && typeof c.text === 'string' && c.text.trim()) {
          pushTurn(info, { who: 'claude', text: clip(c.text, 8000), at });
        } else if (c?.type === 'tool_use') {
          const one = actionText([c]);
          if (one) pushTurn(info, { who: 'tool', text: one, at });
        }
      }
    }
  }
}

export function buckets(times: number[], now: number): number[] {
  const out = new Array(ACTIVITY_BUCKETS).fill(0);
  const start = now - WINDOW_MS;
  for (const t of times) {
    if (t < start || t > now) continue;
    const i = Math.min(ACTIVITY_BUCKETS - 1, Math.floor((t - start) / BUCKET_MS));
    out[i]++;
  }
  return out;
}

interface CacheEntry {
  offset: number;
  /** File identity: a replaced file starts over. */
  ino: number;
  birth: number;
  info: TranscriptInfo;
  /** The first read starts mid-file: drop its first, partial line. */
  skipFirst: boolean;
}

/**
 * Follows transcripts incrementally: the first read takes the last
 * FIRST_READ_BYTES, later reads only the bytes appended since.
 */
export class TranscriptReader {
  private cache = new Map<string, CacheEntry>();

  constructor(
    private firstReadBytes = FIRST_READ_BYTES,
    private maxBackBytes = MAX_BACK_BYTES,
  ) {}

  /** Time of the first complete entry at or after `pos`, from a small read. */
  private static firstTime(fd: number, pos: number): number | undefined {
    const buf = Buffer.alloc(256 * 1024);
    const got = fs.readSync(fd, buf, 0, buf.length, pos);
    const text = buf.subarray(0, got).toString('utf8');
    const from = pos > 0 ? text.indexOf('\n') + 1 : 0;
    const m = /"timestamp":"([^"]+)"/.exec(text.slice(from));
    const t = m ? Date.parse(m[1]) : NaN;
    return Number.isNaN(t) ? undefined : t;
  }

  /** Where the first read starts: the last firstReadBytes, extended back to midnight (at most maxBackBytes). */
  private firstOffset(file: string, size: number, now: number): number {
    let start = Math.max(0, size - this.firstReadBytes);
    if (start === 0) return 0;
    const dayStart = startOfDay(now);
    const fd = fs.openSync(file, 'r');
    try {
      while (start > 0 && size - start < this.maxBackBytes) {
        const t = TranscriptReader.firstTime(fd, start);
        if (t !== undefined && t <= dayStart) break;
        start = Math.max(0, size - this.maxBackBytes, start - this.firstReadBytes);
      }
    } finally {
      fs.closeSync(fd);
    }
    return start;
  }

  read(file: string, now = Date.now()): { info: TranscriptInfo; bytes: number } | undefined {
    let st: fs.Stats;
    try {
      st = fs.statSync(file);
    } catch {
      this.cache.delete(file);
      return undefined;
    }
    const size = st.size;
    let e = this.cache.get(file);
    if (!e || size < e.offset || e.ino !== st.ino || e.birth !== st.birthtimeMs) {
      const offset = this.firstOffset(file, size, now);
      e = { offset, ino: st.ino, birth: st.birthtimeMs, info: { times: [] }, skipFirst: offset > 0 };
      this.cache.set(file, e);
    } else if (size - e.offset > this.firstReadBytes) {
      // More appended than one read takes (tab hidden for a long time): jump to the tail.
      e.offset = size - this.firstReadBytes;
      e.skipFirst = true;
    }
    if (size > e.offset) {
      const fd = fs.openSync(file, 'r');
      try {
        const buf = Buffer.alloc(size - e.offset);
        const got = fs.readSync(fd, buf, 0, buf.length, e.offset);
        const lastNl = buf.subarray(0, got).lastIndexOf(0x0a);
        if (lastNl >= 0) {
          let text = buf.subarray(0, lastNl).toString('utf8');
          if (e.skipFirst) {
            const nl = text.indexOf('\n');
            text = nl >= 0 ? text.slice(nl + 1) : '';
            e.skipFirst = false;
          }
          for (const line of text.split('\n')) {
            if (!line) continue;
            try {
              applyEntry(e.info, JSON.parse(line));
            } catch {
              // not JSON (cut line): ignore
            }
          }
          e.offset += lastNl + 1;
        } else if (got >= this.firstReadBytes) {
          // One line longer than a whole read (e.g. an image still being written): skip past it.
          e.offset += got;
          e.skipFirst = true;
        }
      } finally {
        fs.closeSync(fd);
      }
    }
    const start = now - ACTIVITY_BUCKETS * BUCKET_MS;
    e.info.times = e.info.times.filter((t) => t >= start);
    return { info: e.info, bytes: size };
  }

  forget(keep: Set<string>): void {
    for (const k of this.cache.keys()) if (!keep.has(k)) this.cache.delete(k);
  }
}

/** Tools that are slow on their own (agents, MCP servers, the web): hinted only after SLOW_TOOL_HINT_MS. */
export const SLOW_TOOL_HINT_MS = 180_000;
const SLOW_TOOL = /^(Agent|Task|WebFetch|WebSearch|mcp__)/;

export function hintAfterMs(tool: string): number {
  return SLOW_TOOL.test(tool) ? SLOW_TOOL_HINT_MS : WAIT_HINT_MS;
}

/**
 * Pending calls of a busy session, sorted into "running" (something shows it
 * is working: its shell, its agent) and "maybe waiting" (no sign of work for
 * longer than its tool's threshold — likely an approval prompt).
 */
export function callState(
  status: Status,
  info: TranscriptInfo,
  now: number,
  isRunning: (id: string, call: { name: string; at: number }) => boolean = () => false,
): { running?: { tool: string; since: number }; waiting?: { tool: string; since: number } } {
  if (status !== 'busy' || !info.pending?.size) return {};
  let running: { tool: string; since: number } | undefined;
  let waiting: { tool: string; since: number } | undefined;
  for (const [id, p] of info.pending) {
    if (!p.at || now - p.at > 24 * 3600e3) continue; // no time / a call left open long ago
    if (isRunning(id, p)) {
      if (!running || p.at < running.since) running = { tool: p.name, since: p.at };
    } else if (now - p.at >= hintAfterMs(p.name)) {
      if (!waiting || p.at < waiting.since) waiting = { tool: p.name, since: p.at };
    }
  }
  return { running, waiting };
}

export function waitingHint(status: Status, info: TranscriptInfo, now: number): SessionView['maybeWaiting'] {
  return callState(status, info, now).waiting;
}

/** An agent whose transcript was written this recently counts as working. */
export const AGENT_ACTIVE_MS = 120_000;

export interface AgentFile {
  desc: string;
  /** The tool call that started it (meta.toolUseId). */
  toolUseId?: string;
  /** meta.finished: the agent ended its own work (any background commands it left are counted as shells). */
  finished: boolean;
  mtime: number;
}

/** Agents of the session (subagents/<id>.jsonl + .meta.json) written within AGENT_ACTIVE_MS. */
export function recentAgents(transcriptPath: string, sessionId: string, now: number): AgentFile[] {
  const dir = path.join(path.dirname(transcriptPath), sessionId, 'subagents');
  let names: string[];
  try {
    names = fs.readdirSync(dir);
  } catch {
    return [];
  }
  const out: AgentFile[] = [];
  for (const n of names) {
    if (!n.endsWith('.jsonl')) continue;
    try {
      const st = fs.statSync(path.join(dir, n));
      if (now - st.mtimeMs > AGENT_ACTIVE_MS) continue;
      const a: AgentFile = { desc: n.replace(/\.jsonl$/, ''), finished: false, mtime: st.mtimeMs };
      try {
        const meta = JSON.parse(fs.readFileSync(path.join(dir, a.desc + '.meta.json'), 'utf8'));
        if (typeof meta?.description === 'string' && meta.description) a.desc = meta.description;
        if (typeof meta?.toolUseId === 'string') a.toolUseId = meta.toolUseId;
        a.finished = meta?.finished === true;
      } catch {
        // no meta: keep the file name
      }
      out.push(a);
    } catch {
      // removed meanwhile
    }
  }
  return out;
}

/** Background agents: still working (not finished) and not the call the session is waiting on. */
export function activeAgents(transcriptPath: string, sessionId: string, now: number, pending?: Map<string, unknown>): string[] {
  return recentAgents(transcriptPath, sessionId, now)
    .filter((a) => !a.finished && !(a.toolUseId && pending?.has(a.toolUseId)))
    .map((a) => a.desc);
}

/** Flags files that two or more live sessions changed within CONFLICT_MS. */
export function markConflicts(views: SessionView[], now: number): void {
  const byFile = new Map<string, SessionView[]>();
  for (const v of views) {
    if (v.status === 'dead') continue;
    for (const e of v.edited) {
      if (now - e.at > CONFLICT_MS) continue;
      byFile.set(e.file, [...(byFile.get(e.file) ?? []), v]);
    }
  }
  for (const [file, vs] of byFile) {
    if (vs.length < 2) continue;
    for (const v of vs) {
      (v.conflicts ??= []).push({ file, with: vs.filter((x) => x !== v).map((x) => x.name) });
    }
  }
}

const ORDER: Record<Status, number> = { waiting: 0, busy: 1, idle: 2, unknown: 3, dead: 4 };

export function collect(
  claudeDir: string,
  reader: TranscriptReader,
  opts: { now?: number; live?: (sessions: SessionFile[]) => Set<number>; procs?: ProcSnapshot; withTranscripts?: boolean } = {},
): SessionView[] {
  const now = opts.now ?? Date.now();
  const projectsDir = path.join(claudeDir, 'projects');
  const seen = new Set<string>();
  const views: SessionView[] = [];
  const files = readSessionFiles(path.join(claudeDir, 'sessions'));
  const procs = opts.procs ?? (opts.live ? { starts: new Map(), shells: new Map() } : psSnapshot());
  const live = opts.live ? opts.live(files) : livePids(files, procs);
  for (const s of files) {
    const status: Status = !live.has(s.pid)
      ? 'dead'
      : s.status === 'busy' || s.status === 'idle' || s.status === 'waiting'
        ? s.status
        : 'unknown';
    const cwd = s.cwd ?? '';
    const v: SessionView = {
      pid: s.pid,
      sessionId: s.sessionId,
      name: s.name || s.sessionId.slice(0, 8),
      cwd,
      project: cwd ? path.basename(cwd) : '',
      status,
      statusSince: s.statusUpdatedAt ?? s.updatedAt,
      startedAt: s.startedAt,
      updatedAt: s.updatedAt,
      entrypoint: s.entrypoint,
      kind: s.kind,
      activity: new Array(ACTIVITY_BUCKETS).fill(0),
      recent: [],
      steps: 0,
      history: [],
      edited: [],
    };
    if (status === 'waiting') {
      v.waitingFor = typeof s.waitingFor === 'string' ? s.waitingFor : undefined;
      v.maybeWaiting = { tool: v.waitingFor ?? '', since: s.statusUpdatedAt ?? s.updatedAt ?? 0 }; // same in every window
    }
    if (opts.withTranscripts !== false) {
      const tp = findTranscript(projectsDir, s.cwd, s.sessionId, now);
      if (tp) {
        seen.add(tp);
        const r = reader.read(tp, now);
        if (r) {
          v.transcriptPath = tp;
          v.transcriptBytes = r.bytes;
          v.lastPrompt = r.info.lastPrompt;
          v.lastPromptAt = r.info.lastPromptAt;
          v.lastAction = r.info.lastAction;
          v.lastActionReply = r.info.lastActionReply;
          v.lastActionAt = r.info.lastActionAt;
          v.activity = buckets(r.info.times, now);
          v.recent = r.info.recent ?? [];
          v.lastReply = r.info.lastReply;
          v.steps = r.info.steps ?? 0;
          v.history = r.info.history ?? [];
          v.edited = [...(r.info.edits ?? new Map()).entries()]
            .map(([file, at]) => ({ file, at }))
            .sort((a, b) => b.at - a.at)
            .slice(0, 50);
          v.repos = reposOf(v.edited.map((e) => e.file));
          v.tokensToday = r.info.tokens?.get(dayKey(now));
          if (r.info.coveredFrom !== undefined && r.info.coveredFrom > startOfDay(now)) v.tokensFrom = r.info.coveredFrom;
          // A shell left behind by a plain Bash call that already returned (it timed out and Claude did not stop
          // it, e.g. a command stuck reading its input) is no work: it never counts as background.
          const shells = (procs.shells.get(s.pid) ?? []).filter((t: number) => status !== 'idle' || !leftBehindAnywhere(t, s.pid, r.info, tp, s.sessionId, now));
          const agentFiles = status === 'dead' ? [] : recentAgents(tp, s.sessionId, now);
          // Signs a pending call is working: a shell of this session started at or
          // after it (Bash), or its own agent wrote within the last 30 s (Agent/Task).
          const cs = callState(status, r.info, now, (id, call) =>
            shells.some((t: number) => t >= call.at - 2000) ||
            agentFiles.some((a) => a.toolUseId === id && now - a.mtime < 30_000),
          );
          // "Waiting" comes from the session file only (status 'waiting'): Claude
          // Code writes it while it shows the person a prompt. No guessing.
          v.running = cs.running;
          // Background work is what keeps going after the turn: only for an idle session.
          if (status === 'idle') {
            const agents = agentFiles.filter((a) => !a.finished && !(a.toolUseId && r.info.pending?.has(a.toolUseId))).map((a) => a.desc);
            if (agents.length || shells.length) v.background = { shells: shells.length, agents };
          }
          // No name, or one made from the folder ("ass-api-02"): the Claude tab shows the transcript's title, and
          // tabs are matched by name, so the board uses that title too (also for terminal and job sessions:
          // the title says more than the folder). Before the first title exists the folder name stays.
          if ((!s.name || s.nameSource === 'derived') && r.info.title) v.name = r.info.title;
          // An ended session renamed after it ended (the board writes the name into its transcript; the
          // session file of the gone process still has the old one).
          if (status === 'dead' && r.info.customTitle) v.name = r.info.customTitle;
        }
      }
    }
    views.push(v);
  }
  if (opts.withTranscripts !== false) reader.forget(seen);
  markConflicts(views, now);
  const rank = (v: SessionView) => (v.status === 'idle' && v.background ? 1.5 : ORDER[v.status]);
  views.sort(
    (a, b) =>
      rank(a) - rank(b) ||
      (b.lastActionAt ?? b.updatedAt ?? 0) - (a.lastActionAt ?? a.updatedAt ?? 0),
  );
  return views;
}

const repoRoots = new Map<string, string | null>(); // folder → its git root (null: none)

/** The git root of a path: the nearest folder holding .git (a folder, or a file in a worktree). Cached per folder. */
export function gitRoot(file: string, cache: Map<string, string | null> = repoRoots): string | null {
  const seen: string[] = [];
  let dir = path.dirname(file);
  let root: string | null = null;
  for (;;) {
    const hit = cache.get(dir);
    if (hit !== undefined) { root = hit; break; }
    seen.push(dir);
    if (fs.existsSync(path.join(dir, '.git'))) { root = dir; break; }
    const up = path.dirname(dir);
    if (up === dir) break;
    dir = up;
  }
  for (const d of seen) cache.set(d, root);
  return root;
}

/** The repositories a session changed code in: git root names of its edited files, latest first, at most 3. */
export function reposOf(files: string[], cache?: Map<string, string | null>): string[] {
  const out: string[] = [];
  for (const f of files) {
    const r = gitRoot(f, cache);
    if (!r) continue; // a file outside any repository (notes, temp files) says nothing about the code
    const name = path.basename(r);
    if (!out.includes(name)) out.push(name);
    if (out.length === 3) break;
  }
  return out;
}

/** Longest session name the board writes. */
export const MAX_TITLE = 120;

/** A name typed by the person, made safe to store: one line, no control characters, at most MAX_TITLE. Empty: undefined. */
export function cleanTitle(raw: unknown): string | undefined {
  if (typeof raw !== 'string') return undefined;
  const t = raw.replace(/[\u0000-\u001f\u007f-\u009f\u2028\u2029]+/g, ' ').replace(/\s+/g, ' ').trim();
  return t ? [...t].slice(0, MAX_TITLE).join('').trim() : undefined;
}

/**
 * Rename an ended session the way Claude Code's /rename does: append a `custom-title` line to its transcript.
 * Only a regular file `<sessionId>.jsonl` inside `projectsDir` (no link); throws otherwise.
 */
export function appendCustomTitle(projectsDir: string, file: string, sessionId: string, title: string): void {
  const name = cleanTitle(title);
  if (!name) throw new Error('empty name');
  if (!/^[0-9a-f-]{36}$/i.test(sessionId) || path.basename(file) !== sessionId + '.jsonl') throw new Error('not this session\'s transcript');
  const root = fs.realpathSync(projectsDir);
  const real = fs.realpathSync(file);
  if (!real.startsWith(root + path.sep) || !fs.lstatSync(file).isFile()) throw new Error('transcript outside the projects folder');
  // The transcript ends with a newline when Claude Code wrote it last; add one if a write was cut.
  const fd = fs.openSync(real, 'a+');
  try {
    const size = fs.fstatSync(fd).size;
    let lead = '';
    if (size > 0) {
      const b = Buffer.alloc(1);
      fs.readSync(fd, b, 0, 1, size - 1);
      if (b[0] !== 0x0a) lead = '\n';
    }
    fs.writeSync(fd, lead + JSON.stringify({ type: 'custom-title', customTitle: name, sessionId }) + '\n');
  } finally {
    fs.closeSync(fd);
  }
}
