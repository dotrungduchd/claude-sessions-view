import { test } from 'node:test';
import * as assert from 'node:assert/strict';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { cachePath, loadCache, saveCache, scan, totals } from '../src/usage';
import { dayKey } from '../src/sessions';

const line = (id: string, at: number, out: number, extra: object = {}) =>
  JSON.stringify({ type: 'assistant', timestamp: new Date(at).toISOString(), message: { id, usage: { input_tokens: 10, output_tokens: out, cache_read_input_tokens: 100, cache_creation_input_tokens: 0 } }, ...extra }) + '\n';

test('1. usage: each message once at its largest, per day; only new bytes read; windows of 1 / 7 / 30 days', async () => {
  const now = Date.now();
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'csv-usage-'));
  const p = path.join(dir, 'projects', 'a');
  fs.mkdirSync(path.join(p, 's1', 'subagents'), { recursive: true });
  const f = path.join(p, 's1.jsonl');
  // m1 today over two lines (usage grows: count 10+20+100 once), m2 three days ago, m3 twenty days ago, m4 forty days ago (out of window)
  fs.writeFileSync(f, line('m1', now, 5) + line('m1', now, 20) + '{"type":"user"}\n' + line('m2', now - 3 * 86400e3, 0) + line('m3', now - 20 * 86400e3, 0) + line('m4', now - 40 * 86400e3, 0));
  fs.writeFileSync(path.join(p, 's1', 'subagents', 'agent-x.jsonl'), line('x1', now, 0)); // subagents count too
  const cache = loadCache(path.join(dir, 'none.json'));
  await scan(cache, dir, now);
  let t = totals(cache, now);
  assert.deepEqual([t.today, t.week, t.month], [130 + 110, 130 + 110 + 110, 130 + 110 + 110 + 110]);
  // the message's line goes on growing in a later write, and half a line is being written: count the growth only, wait for the rest
  fs.appendFileSync(f, line('m1', now, 30) + '{"type":"assistant","timestamp":"' + new Date(now).toISOString() + '","message":{"id":"m5","usage":{"output_tokens":1');
  await scan(cache, dir, now);
  t = totals(cache, now);
  assert.equal(t.today, 250, 'm1 grew by 10; the half line is not counted yet');
  fs.appendFileSync(f, '}}}\n');
  await scan(cache, dir, now);
  assert.equal(totals(cache, now).today, 251, 'the finished line counts');
  // the cache round-trips through its file (shared by the windows)
  const cf = path.join(dir, 'c.json');
  saveCache(cache, cf);
  assert.equal(totals(loadCache(cf), now).month, totals(cache, now).month);
  // a day that slid out of the window, and a file no longer there, leave the cache
  cache.files[f].days[dayKey(now - 35 * 86400e3)] = 999;
  cache.files[path.join(p, 'gone.jsonl')] = { off: 1, days: { [dayKey(now)]: 5 }, ids: [] };
  assert.equal(await scan(cache, dir, now), true, 'changed');
  assert.ok(Object.keys(cache.files[f].days).every((d) => d >= dayKey(now - 29 * 86400e3)), 'days out of the window dropped');
  assert.equal(cache.files[path.join(p, 'gone.jsonl')], undefined, 'files gone dropped');
  assert.equal(await scan(cache, dir, now), false, 'nothing new: nothing to save');
  fs.rmSync(dir, { recursive: true, force: true });
});

test('2. usage cache: broken entries are read again, another file under the same name starts over, one cache per Claude folder', async () => {
  const now = Date.now();
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'csv-usage-'));
  const p = path.join(dir, 'projects', 'a');
  fs.mkdirSync(p, { recursive: true });
  const f = path.join(p, 's.jsonl');
  fs.writeFileSync(f, line('m1', now, 0));
  const cf = path.join(dir, 'c.json');
  fs.writeFileSync(cf, JSON.stringify({ v: 1, files: { [f]: { off: 5 }, x: { off: 'a', days: {}, ids: [] } } }));
  const cache = loadCache(cf);
  assert.deepEqual(cache.files, {}, 'entries without days/ids or with a bad offset are dropped');
  await scan(cache, dir, now);
  assert.equal(totals(cache, now).today, 110);
  // replaced by a longer, different file (new inode): counted from the start, not on top
  fs.rmSync(f);
  fs.writeFileSync(f, line('n1', now, 0) + line('n2', now, 0));
  await scan(cache, dir, now);
  assert.equal(totals(cache, now).today, 220);
  saveCache(cache, cf);
  assert.equal(fs.statSync(cf).mode & 0o077, 0, 'only this user can read it');
  assert.notEqual(cachePath('/a/.claude'), cachePath('/b/.claude'));
  assert.equal(cachePath('/a/.claude'), cachePath('/a/.claude/'));
  fs.rmSync(dir, { recursive: true, force: true });
});
