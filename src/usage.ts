// Tokens used over the last days, from every transcript under <claudeDir>/projects (ended sessions and
// subagents included), not only the sessions on the board. Files are read incrementally: only the bytes
// added since the last scan. Per-day totals are kept in a small cache file shared by all windows, so the
// first full read (it can be gigabytes) happens once per machine, not once per window or reload.
import * as crypto from 'crypto';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { dayKey } from './sessions';

/** Days kept (and the longest window shown). */
export const KEEP_DAYS = 30;
const CHUNK = 8 * 1024 * 1024;
/** Message ids remembered per file: a message's lines can straddle two scans. */
const KEEP_IDS = 16;

export interface FileUsage {
  /** Bytes read so far (always at a line end). */
  off: number;
  /** The file's inode: a different file under the same name is read again from the start. */
  ino?: number;
  /** Tokens per day (input + output + cache read + cache write). */
  days: Record<string, number>;
  /** The last message ids counted, with the day and total counted for each. */
  ids: Array<[string, string, number]>;
}
export interface UsageCache { v: 1; files: Record<string, FileUsage> }
export interface UsageTotals { today: number; week: number; month: number; at: number }

/** One cache per Claude directory (windows set to another directory keep their own), in a folder only this user can open. */
export const cachePath = (claudeDir: string) =>
  path.join(os.tmpdir(), 'claude-sessions-view-' + (process.getuid?.() ?? 'u'), 'usage-v1-' + crypto.createHash('sha1').update(path.resolve(claudeDir)).digest('hex').slice(0, 12) + '.json');

const okEntry = (f: any): f is FileUsage =>
  f && typeof f === 'object' && Number.isFinite(f.off) && f.off >= 0 && f.days && typeof f.days === 'object' && !Array.isArray(f.days) &&
  Object.values(f.days).every((n) => Number.isFinite(n)) && Array.isArray(f.ids) && f.ids.every((x: any) => Array.isArray(x) && x.length === 3);

export function loadCache(file: string): UsageCache {
  const c: UsageCache = { v: 1, files: {} };
  try {
    const raw = JSON.parse(fs.readFileSync(file, 'utf8'));
    if (raw && raw.v === 1 && raw.files && typeof raw.files === 'object') {
      for (const [k, f] of Object.entries(raw.files)) if (okEntry(f)) c.files[k] = f; // a broken entry is read again, not trusted
    }
  } catch {
    /* none yet, or unreadable: start over */
  }
  return c;
}

export function saveCache(c: UsageCache, file: string): void {
  const dir = path.dirname(file);
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  const st = fs.lstatSync(dir);
  if (!st.isDirectory() || (process.getuid && st.uid !== process.getuid())) throw new Error('cache folder not ours: ' + dir);
  const tmp = file + '.' + process.pid + '.' + crypto.randomBytes(4).toString('hex') + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(c), { mode: 0o600, flag: 'wx' }); // wx: never through a planted file or link
  fs.renameSync(tmp, file); // atomic: another window never reads half a file
}

/** Count the usage lines of one piece of a transcript into f (same rule as the board: each message once, at its largest). */
export function countLines(text: string, f: FileUsage, oldest: string): void {
  const ids = new Map(f.ids.map(([id, day, n]) => [id, { day, n }]));
  for (const line of text.split('\n')) {
    if (!line.includes('"usage"')) continue;
    let d: any;
    try {
      d = JSON.parse(line);
    } catch {
      continue;
    }
    const u = d?.type === 'assistant' ? d.message?.usage : undefined;
    const t = Date.parse(d?.timestamp);
    if (!u || Number.isNaN(t)) continue;
    const num = (x: unknown) => (typeof x === 'number' && Number.isFinite(x) ? x : 0);
    const total = num(u.input_tokens) + num(u.output_tokens) + num(u.cache_read_input_tokens) + num(u.cache_creation_input_tokens);
    const id = typeof d.message?.id === 'string' ? d.message.id : undefined;
    const before = id ? ids.get(id) : undefined;
    const day = before?.day ?? dayKey(t);
    const add = before ? Math.max(0, total - before.n) : total;
    if (id) {
      ids.delete(id); // re-insert: most recent last
      ids.set(id, { day, n: Math.max(total, before?.n ?? 0) });
    }
    if (add && day >= oldest) f.days[day] = (f.days[day] ?? 0) + add;
  }
  f.ids = [...ids].slice(-KEEP_IDS).map(([id, v]) => [id, v.day, v.n]);
}

/** Transcript files changed in the last KEEP_DAYS days: projects/<p>/<s>.jsonl and the subagent ones below them. */
export async function transcriptFiles(claudeDir: string, now: number): Promise<Array<{ file: string; size: number; ino: number }>> {
  const since = now - (KEEP_DAYS + 1) * 86400e3;
  const out: Array<{ file: string; size: number; ino: number }> = [];
  const walk = async (dir: string, depth: number): Promise<void> => {
    let ents: fs.Dirent[];
    try {
      ents = await fs.promises.readdir(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const e of ents) {
      const p = path.join(dir, e.name);
      if (e.isDirectory()) {
        if (depth < 3) await walk(p, depth + 1);
      } else if (e.isFile() && e.name.endsWith('.jsonl')) {
        try {
          const st = await fs.promises.stat(p);
          if (st.mtimeMs >= since) out.push({ file: p, size: st.size, ino: st.ino });
        } catch {
          /* gone meanwhile */
        }
      }
    }
  };
  await walk(path.join(claudeDir, 'projects'), 0);
  return out;
}

const pause = () => new Promise<void>((r) => setImmediate(r));

/**
 * Bring the cache up to date: read what each file gained, drop days and files out of the window.
 * Returns whether anything changed. Stopped part-way, the cache is still consistent (offsets match the days counted).
 * A message is deduplicated within its file only: measured 04/12 on 560 files / 30 days, no message id appeared in two files.
 */
export async function scan(cache: UsageCache, claudeDir: string, now: number, stop: () => boolean = () => false): Promise<boolean> {
  let changed = false;
  const oldest = dayKey(now - (KEEP_DAYS - 1) * 86400e3);
  const files = await transcriptFiles(claudeDir, now);
  const seen = new Set<string>();
  for (const { file, size, ino } of files) {
    if (stop()) return changed;
    seen.add(file);
    let f = cache.files[file];
    if (!f || size < f.off || (f.ino !== undefined && f.ino !== ino)) { // new, rewritten shorter, or another file under this name
      f = cache.files[file] = { off: 0, ino, days: {}, ids: [] };
      changed = true;
    }
    f.ino = ino;
    if (size === f.off) continue;
    changed = true;
    let fh: fs.promises.FileHandle | undefined;
    try {
      fh = await fs.promises.open(file, 'r');
      let rest = Buffer.alloc(0); // bytes after the last line end (a line still being written, or cut by the chunk)
      while (f.off + rest.length < size) {
        const at = f.off + rest.length;
        const buf = Buffer.allocUnsafe(Math.min(CHUNK, size - at));
        const { bytesRead } = await fh.read(buf, 0, buf.length, at);
        if (!bytesRead) break;
        const all = Buffer.concat([rest, buf.subarray(0, bytesRead)]);
        const end = all.lastIndexOf(0x0a); // split on bytes: a chunk may end inside a multi-byte character
        if (end < 0) {
          rest = all; // one long line: keep reading
          continue;
        }
        countLines(all.subarray(0, end).toString('utf8'), f, oldest);
        f.off += end + 1;
        rest = all.subarray(end + 1);
        await pause(); // the extension host keeps serving the editor
        if (stop()) return changed;
      }
    } catch {
      /* unreadable now: try again next scan */
    } finally {
      await fh?.close();
    }
  }
  for (const k of Object.keys(cache.files)) {
    if (!seen.has(k)) {
      delete cache.files[k]; // older than the window, or deleted
      changed = true;
    } else {
      for (const d of Object.keys(cache.files[k].days)) if (d < oldest) { delete cache.files[k].days[d]; changed = true; }
    }
  }
  return changed;
}

export function totals(cache: UsageCache, now: number): UsageTotals {
  const today = dayKey(now);
  const week = dayKey(now - 6 * 86400e3);
  const month = dayKey(now - (KEEP_DAYS - 1) * 86400e3);
  const r: UsageTotals = { today: 0, week: 0, month: 0, at: now };
  for (const f of Object.values(cache.files)) {
    for (const [d, n] of Object.entries(f.days)) {
      if (d >= month) r.month += n;
      if (d >= week) r.week += n;
      if (d === today) r.today += n;
    }
  }
  return r;
}
