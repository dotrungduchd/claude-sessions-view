import { test } from 'node:test';
import * as assert from 'node:assert/strict';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { applyEntry, gitRoot, reposOf, markConflicts, SessionView, TranscriptInfo, TranscriptReader, dayKey, startOfDay, CONFLICT_MS } from '../src/sessions';
import { claimOnce, diffEvents, MIN_BUSY_MS, snap, speechText } from '../src/notify';

const ts = (ms: number) => new Date(ms).toISOString();
const tu = (id: string, name: string, input: object, at: number) => ({ type: 'assistant', timestamp: ts(at), message: { content: [{ type: 'tool_use', id, name, input }] } });
const tr = (id: string, at: number, isError = false) => ({ type: 'user', timestamp: ts(at), message: { content: [{ type: 'tool_result', tool_use_id: id, is_error: isError, content: 'x' }] } });

test('1. edited files: only Edit/Write calls that succeeded, latest time kept', () => {
  const info: TranscriptInfo = { times: [] };
  const t0 = Date.parse('2026-12-02T10:00:00Z');
  applyEntry(info, tu('a', 'Edit', { file_path: '/r/x.go' }, t0));
  applyEntry(info, tr('a', t0 + 1000));
  applyEntry(info, tu('b', 'Write', { file_path: '/r/denied.go' }, t0 + 2000));
  applyEntry(info, tr('b', t0 + 3000, true));
  applyEntry(info, tu('c', 'Read', { file_path: '/r/read.go' }, t0 + 4000));
  applyEntry(info, tr('c', t0 + 5000));
  applyEntry(info, tu('d', 'Edit', { file_path: '/r/x.go' }, t0 + 6000));
  applyEntry(info, tr('d', t0 + 7000));
  applyEntry(info, tu('e', 'Edit', { file_path: '/r/pending.go' }, t0 + 8000));
  assert.deepEqual([...info.edits!.entries()], [['/r/x.go', t0 + 7000]]);
});

test('2. tokens: one count per assistant message id, per local day', () => {
  const info: TranscriptInfo = { times: [] };
  const t0 = Date.parse('2026-12-02T10:00:00Z');
  const usage = { input_tokens: 10, output_tokens: 5, cache_read_input_tokens: 100, cache_creation_input_tokens: 20 };
  for (const part of ['thinking', 'text', 'tool_use'])
    applyEntry(info, { type: 'assistant', timestamp: ts(t0), message: { id: 'm1', usage, content: [{ type: part, text: 'x', thinking: 'x', id: 'q', name: 'Bash', input: {} }] } });
  applyEntry(info, { type: 'assistant', timestamp: ts(t0 + 1000), message: { id: 'm2', usage, content: [] } });
  assert.deepEqual(info.tokens!.get(dayKey(t0)), { input: 20, output: 10, cacheRead: 200, cacheWrite: 40 });
});

test('3. first read goes back to midnight (bounded), so today is counted in full', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'csv-'));
  const f = path.join(dir, 't.jsonl');
  const now = Date.parse('2026-12-02T15:00:00Z');
  const midnight = startOfDay(now);
  const line = (at: number, id: string) => JSON.stringify({ type: 'assistant', timestamp: ts(at), message: { id, usage: { output_tokens: 1 }, content: [{ type: 'text', text: 'y'.repeat(300) }] } }) + '\n';
  let body = line(midnight - 3600e3, 'yesterday');
  for (let i = 0; i < 40; i++) body += line(midnight + 60e3 * (i + 1), 'm' + i);
  fs.writeFileSync(f, body);
  const r = new TranscriptReader(2000, 1 << 20);
  const info = r.read(f, now)!.info;
  assert.equal(info.tokens!.get(dayKey(now))!.output, 40, 'all of today, despite a 2 KB first read');
  const small = new TranscriptReader(2000, 4000).read(f, now)!.info;
  assert.ok(small.tokens!.get(dayKey(now))!.output < 40, 'capped by maxBackBytes');
  assert.ok(small.coveredFrom! > midnight);
});

const view = (name: string, edited: { file: string; at: number }[], status: SessionView['status'] = 'idle'): SessionView =>
  ({ pid: 1, sessionId: name, name, cwd: '/r', project: 'r', status, activity: [], recent: [], steps: 0, history: [], edited }) as SessionView;

test('4. conflicts: two live sessions changing one file within 6 h; dead or older edits ignored', () => {
  const now = Date.now();
  const a = view('a', [{ file: '/r/x.go', at: now - 60e3 }, { file: '/r/old.go', at: now - CONFLICT_MS - 1 }]);
  const b = view('b', [{ file: '/r/x.go', at: now - 120e3 }, { file: '/r/old.go', at: now - 60e3 }]);
  const c = view('c', [{ file: '/r/x.go', at: now }], 'dead');
  markConflicts([a, b, c], now);
  assert.deepEqual(a.conflicts, [{ file: '/r/x.go', with: ['b'] }]);
  assert.deepEqual(b.conflicts, [{ file: '/r/x.go', with: ['a'] }]);
  assert.equal(c.conflicts, undefined);
});

test('5. notifications: done after a long turn (or when background work ends), waiting once, nothing on first read', () => {
  const now = Date.now();
  const busy = { ...view('s', []), status: 'busy' as const, statusSince: now - 5 * 60e3 };
  const idle = { ...busy, status: 'idle' as const, statusSince: now };
  assert.deepEqual(diffEvents(new Map(), [idle], now), [], 'first read');
  assert.deepEqual(diffEvents(new Map([['s', snap(busy)]]), [idle], now).map((e) => e.kind), ['done']);
  const quick = { ...busy, statusSince: now - MIN_BUSY_MS + 1000 };
  assert.deepEqual(diffEvents(new Map([['s', snap(quick)]]), [idle], now), [], 'quick reply');
  const idleBg = { ...idle, background: { shells: 1, agents: [] } };
  assert.deepEqual(diffEvents(new Map([['s', snap(busy)]]), [idleBg], now), [], 'background still running');
  assert.deepEqual(diffEvents(new Map([['s', snap(idleBg)]]), [idle], now).map((e) => e.kind), ['done'], 'background ended');
  const waiting = { ...busy, maybeWaiting: { tool: 'Edit', since: now - 30e3 } };
  const ev = diffEvents(new Map([['s', snap(busy)]]), [waiting], now);
  assert.deepEqual(ev.map((e) => e.kind), ['waiting']);
  assert.deepEqual(diffEvents(new Map([['s', snap(waiting)]]), [waiting], now), [], 'not repeated');
});

test('6. claimOnce: one window per event', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'claim-'));
  assert.equal(claimOnce('k1', dir), true);
  assert.equal(claimOnce('k1', dir), false);
  assert.equal(claimOnce('k2', dir), true);
});

test('7. notifications around a permission prompt: one turn from busy through waiting; answering is not "done"; a new prompt notifies again', () => {
  const now = Date.now();
  const v = (status: SessionView['status'], since: number, waitingSince?: number) =>
    ({ ...view('s', []), status, statusSince: since, maybeWaiting: waitingSince ? { tool: 'permission prompt', since: waitingSince } : undefined }) as SessionView;
  // busy at T0 (5 min ago) -> waiting -> busy (10 s) -> idle: still a long turn
  const s1 = snap(v('busy', now - 300e3));
  const s2 = snap(v('waiting', now - 200e3, now - 200e3), s1);
  const s3 = snap(v('busy', now - 10e3), s2);
  assert.equal(s3.turnStart, now - 300e3, 'turn start kept through waiting');
  assert.deepEqual(diffEvents(new Map([['s', s3]]), [v('idle', now)], now).map((e) => e.kind), ['done']);
  // waiting -> idle: the person answered (or refused): no "done"
  assert.deepEqual(diffEvents(new Map([['s', s2]]), [v('idle', now)], now), []);
  // waiting -> waiting with a new prompt (the busy step in between was missed): notify again
  assert.deepEqual(diffEvents(new Map([['s', s2]]), [v('waiting', now - 5e3, now - 5e3)], now).map((e) => e.kind), ['waiting']);
  assert.deepEqual(diffEvents(new Map([['s', s2]]), [v('waiting', now - 200e3, now - 200e3)], now), [], 'same prompt: once');
});

test('8. speech text: two or three English words per event', () => {
  assert.equal(speechText('done'), 'Work done.');
  assert.equal(speechText('waiting'), 'Work needs you.');
});

test('9. repository badges: the git root of each edited file, latest first, files outside a repository left out', () => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'csv-repo-'));
  fs.mkdirSync(path.join(d, 'ass-api', '.git'), { recursive: true });
  fs.mkdirSync(path.join(d, 'ass-api', 'pkg', 'svc'), { recursive: true });
  fs.mkdirSync(path.join(d, 'wt'), { recursive: true });
  fs.writeFileSync(path.join(d, 'wt', '.git'), 'gitdir: elsewhere'); // a worktree: .git is a file
  fs.mkdirSync(path.join(d, 'notes'), { recursive: true });
  const cache = new Map<string, string | null>();
  assert.equal(gitRoot(path.join(d, 'ass-api', 'pkg', 'svc', 'a.go'), cache), path.join(d, 'ass-api'));
  assert.equal(gitRoot(path.join(d, 'ass-api', 'pkg', 'b.go'), cache), path.join(d, 'ass-api'), 'from the cache');
  const files = [path.join(d, 'wt', 'x.ts'), path.join(d, 'notes', 'n.md'), path.join(d, 'ass-api', 'pkg', 'svc', 'a.go'), path.join(d, 'wt', 'y.ts')];
  assert.deepEqual(reposOf(files, cache), ['wt', 'ass-api']);
  fs.rmSync(d, { recursive: true, force: true });
});
