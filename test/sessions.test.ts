import { test } from 'node:test';
import * as assert from 'node:assert/strict';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import {
  sameProcess, processStarts, isAlive, parsePs,
  waitingHint, WAIT_HINT_MS, activeAgents, AGENT_ACTIVE_MS, callState, dayKey, tidy,
  actionText, actionInfo, appendCustomTitle, leftBehind, leftBehindAnywhere, applyEntry, cleanTitle, MAX_TITLE, buckets, BUCKET_MS, collect, projectSlug, promptText, TranscriptInfo, TranscriptReader,
} from '../src/sessions';

function tmpClaude() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'csv-'));
  fs.mkdirSync(path.join(dir, 'sessions'));
  fs.mkdirSync(path.join(dir, 'projects'));
  return dir;
}
const sid = (n: number) => `00000000-0000-0000-0000-${String(n).padStart(12, '0')}`;
const line = (o: object) => JSON.stringify(o) + '\n';
const user = (text: unknown, ts: string, extra: object = {}) => line({ type: 'user', timestamp: ts, message: { role: 'user', content: text }, ...extra });
const asst = (content: unknown[], ts: string, extra: object = {}) => line({ type: 'assistant', timestamp: ts, message: { role: 'assistant', content }, ...extra });

test('1. projectSlug replaces every non-alphanumeric with a dash', () => {
  assert.equal(projectSlug('/Users/a/code/my-app'), '-Users-a-code-my-app');
  assert.equal(projectSlug('/x/my_dir.v2'), '-x-my-dir-v2');
});

test('2. promptText drops harness blocks and tool results', () => {
  assert.equal(promptText('<system-reminder>a\nb</system-reminder>làm hết đi'), 'làm hết đi');
  assert.equal(promptText([{ type: 'text', text: '<ide_opened_file>x</ide_opened_file>' }, { type: 'text', text: 'deploy rồi' }]), 'deploy rồi');
  assert.equal(promptText([{ type: 'tool_result', content: 'x' }]), undefined);
  assert.equal(promptText('<system-reminder>only</system-reminder>'), undefined);
  assert.equal(promptText('a <b> c'), 'a <b> c', 'an unclosed tag is the user’s text');
});

test('3. actionText takes the last tool call or text, short', () => {
  assert.equal(actionText([{ type: 'tool_use', name: 'Bash', input: { command: 'ls', description: 'List files' } }]), 'Bash: List files');
  assert.equal(actionText([{ type: 'thinking', thinking: 'x' }]), undefined);
  assert.equal(actionText([{ type: 'text', text: 'Xong.\nchi tiết' }]), 'Xong.', 'a reply: first line, the page adds the word');
  assert.deepEqual(actionInfo([{ type: 'text', text: 'Xong.' }]), { text: 'Xong.', reply: true });
  assert.ok(actionText([{ type: 'tool_use', name: 'Read', input: { file_path: 'x'.repeat(400) } }])!.length <= 160);
});

test('4. applyEntry skips meta and sidechain lines, keeps titles', () => {
  const info: TranscriptInfo = { times: [] };
  applyEntry(info, JSON.parse(user('câu hỏi', '2026-12-02T01:00:00Z')));
  applyEntry(info, JSON.parse(user('meta', '2026-12-02T01:01:00Z', { isMeta: true })));
  applyEntry(info, JSON.parse(user('sub', '2026-12-02T01:02:00Z', { isSidechain: true })));
  applyEntry(info, { type: 'ai-title', aiTitle: 'AI' });
  applyEntry(info, { type: 'custom-title', customTitle: 'Mine' });
  assert.equal(info.lastPrompt, 'câu hỏi');
  assert.equal(info.title, 'Mine');
  assert.equal(info.times.length, 2, 'meta line counts as activity, sidechain does not');
});

test('5. buckets: 24 x 15 min ending now, out-of-window ignored', () => {
  const now = Date.parse('2026-12-02T12:00:00Z');
  const b = buckets([now - 1000, now - 1000, now - 5 * BUCKET_MS - 1, now - 7 * 3600e3, now + 1000], now);
  assert.equal(b.length, 24);
  assert.equal(b[23], 2);
  assert.equal(b[18], 1);
  assert.equal(b.reduce((a, c) => a + c, 0), 3);
});

test('6. TranscriptReader: first read from the tail, then only appended bytes; partial lines wait', () => {
  const dir = tmpClaude();
  const f = path.join(dir, 't.jsonl');
  const pad = asst([{ type: 'text', text: 'x'.repeat(200) }], '2026-12-02T00:00:00Z');
  fs.writeFileSync(f, user('old prompt', '2026-12-02T00:00:00Z') + pad.repeat(5) + user('new prompt', '2026-12-02T11:00:00Z'));
  const r = new TranscriptReader(600);
  const now = Date.parse('2026-12-02T12:00:00Z');
  let got = r.read(f, now)!;
  assert.equal(got.info.lastPrompt, 'new prompt');
  fs.appendFileSync(f, asst([{ type: 'tool_use', name: 'Bash', input: { description: 'Run tests' } }], '2026-12-02T11:30:00Z'));
  fs.appendFileSync(f, '{"type":"user","timest');
  got = r.read(f, now)!;
  assert.equal(got.info.lastAction, 'Bash: Run tests');
  fs.appendFileSync(f, 'amp":"2026-12-02T11:40:00Z","message":{"content":"tiếp đi"}}\n');
  got = r.read(f, now)!;
  assert.equal(got.info.lastPrompt, 'tiếp đi', 'the cut line is read once completed');
  fs.writeFileSync(f, user('rewritten', '2026-12-02T11:50:00Z'));
  assert.equal(r.read(f, now)!.info.lastPrompt, 'rewritten', 'a shrunk file is read again from the start');
});

test('7. collect: status from the file, dead when the pid is gone, busy first, transcript found by cwd slug', () => {
  const dir = tmpClaude();
  const now = Date.parse('2026-12-02T12:00:00Z');
  const mk = (pid: number, name: string, status: string, cwd: string, updatedAt: number) =>
    fs.writeFileSync(path.join(dir, 'sessions', pid + '.json'), JSON.stringify({ pid, sessionId: sid(pid), cwd, name, status, updatedAt, statusUpdatedAt: updatedAt }));
  mk(1, 'idle one', 'idle', '/w/a', now - 60e3);
  mk(2, 'busy one', 'busy', '/w/b', now - 120e3);
  mk(3, 'gone', 'busy', '/w/c', now);
  fs.writeFileSync(path.join(dir, 'sessions', '4.json'), '{half');
  fs.writeFileSync(path.join(dir, 'sessions', '5.key'), 'secret');
  fs.mkdirSync(path.join(dir, 'projects', projectSlug('/w/b')));
  fs.writeFileSync(path.join(dir, 'projects', projectSlug('/w/b'), sid(2) + '.jsonl'), user('hỏi gì đó', '2026-12-02T11:59:00Z'));
  const v = collect(dir, new TranscriptReader(), { now, live: (f) => new Set(f.map((x) => x.pid).filter((p) => p !== 3)) });
  assert.deepEqual(v.map((s) => [s.name, s.status]), [['busy one', 'busy'], ['idle one', 'idle'], ['gone', 'dead']]);
  assert.equal(v[0].lastPrompt, 'hỏi gì đó');
  assert.equal(v[0].activity[23], 1);
  assert.equal(v[0].project, 'b');
  assert.equal(v[1].transcriptPath, undefined);
});

test('8. last prompt is what the person typed: compact summaries, task and peer messages skipped', () => {
  const info: TranscriptInfo = { times: [] };
  applyEntry(info, JSON.parse(user('làm đi', '2026-12-02T01:00:00Z', { turnOrigin: 'human' })));
  applyEntry(info, JSON.parse(user('This session is being continued…', '2026-12-02T01:01:00Z', { turnOrigin: 'human', isCompactSummary: true })));
  applyEntry(info, JSON.parse(user('job done', '2026-12-02T01:02:00Z', { turnOrigin: 'task_notification' })));
  applyEntry(info, JSON.parse(user('hello from peer', '2026-12-02T01:03:00Z', { turnOrigin: 'peer' })));
  assert.equal(info.lastPrompt, 'làm đi');
});

test('9. harness interrupt lines are not prompts; non-string tool input ignored', () => {
  assert.equal(promptText('[Request interrupted by user]'), undefined);
  assert.equal(promptText('[Request interrupted by user for tool use]'), undefined);
  assert.equal(actionText([{ type: 'tool_use', name: 'X', input: { description: { a: 1 }, command: 'ls' } }]), 'X: ls');
});

test('10. pid reuse: the start time must match the session file (UTC), EPERM is not alive', () => {
  const start = Date.parse('2026-11-30T04:57:40Z');
  const f = { pid: 1, sessionId: sid(1), procStart: 'Mon Nov 30 04:57:40 2026' };
  assert.equal(sameProcess(f, start), true);
  assert.equal(sameProcess(f, start + 3600e3), false, 'another process on the same pid');
  assert.equal(sameProcess(f, undefined), false);
  assert.equal(sameProcess({ pid: 1, sessionId: sid(1) }, start), true, 'old file without procStart');
  assert.equal(isAlive(1), false, 'launchd (root): EPERM means not ours');
  assert.equal(processStarts([process.pid]).has(process.pid), true);
  assert.equal(processStarts([999999]).size, 0);
});

test('11. reader: bad session ids ignored; replaced file of equal size starts over; big gap jumps to the tail', () => {
  const dir = tmpClaude();
  fs.writeFileSync(path.join(dir, 'sessions', '7.json'), JSON.stringify({ pid: 7, sessionId: '../../etc/x' }));
  assert.equal(collect(dir, new TranscriptReader(), { live: () => new Set([7]) }).length, 0);

  const f = path.join(dir, 't.jsonl');
  const now = Date.parse('2026-12-02T12:00:00Z');
  const r = new TranscriptReader(400);
  fs.writeFileSync(f, user('aaaa', '2026-12-02T11:00:00Z'));
  assert.equal(r.read(f, now)!.info.lastPrompt, 'aaaa');
  fs.rmSync(f);
  fs.writeFileSync(f, user('bbbb', '2026-12-02T11:00:00Z'));
  assert.equal(r.read(f, now)!.info.lastPrompt, 'bbbb', 'new inode');
  fs.appendFileSync(f, asst([{ type: 'text', text: 'x'.repeat(300) }], '2026-12-02T11:10:00Z').repeat(10) + user('cccc', '2026-12-02T11:20:00Z'));
  assert.equal(r.read(f, now)!.info.lastPrompt, 'cccc', 'gap > one read: tail only, last prompt still found');
});

test('12. recent turns: last 12, oldest first, who typed / replied / called a tool', () => {
  const info: TranscriptInfo = { times: [] };
  applyEntry(info, JSON.parse(user('hỏi', '2026-12-02T01:00:00Z')));
  applyEntry(info, JSON.parse(asst([{ type: 'thinking', thinking: 'x' }, { type: 'text', text: 'Để xem' }, { type: 'tool_use', name: 'Bash', input: { description: 'List' } }], '2026-12-02T01:00:05Z')));
  assert.deepEqual(info.recent!.map((t) => [t.who, t.text]), [['you', 'hỏi'], ['claude', 'Để xem'], ['tool', 'Bash: List']]);
  for (let i = 0; i < 20; i++) applyEntry(info, JSON.parse(user('q' + i, '2026-12-02T02:00:00Z')));
  assert.deepEqual(info.recent!.map((t) => t.text), ['q19'], 'a new prompt starts the list over');
});

test('13. waiting hint: busy + a tool call without result for 20 s; cleared by the result; never when idle', () => {
  const info: TranscriptInfo = { times: [] };
  const at = Date.parse('2026-12-02T12:00:00Z');
  applyEntry(info, JSON.parse(asst([{ type: 'tool_use', id: 'tu1', name: 'Bash', input: {} }], '2026-12-02T12:00:00Z')));
  assert.equal(waitingHint('busy', info, at + WAIT_HINT_MS - 1), undefined, 'too soon');
  assert.deepEqual(waitingHint('busy', info, at + WAIT_HINT_MS), { tool: 'Bash', since: at });
  assert.equal(waitingHint('idle', info, at + 60e3), undefined);
  applyEntry(info, JSON.parse(user([{ type: 'tool_result', tool_use_id: 'tu1', content: 'ok' }], '2026-12-02T12:00:30Z')));
  assert.equal(waitingHint('busy', info, at + 60e3), undefined, 'result arrived');
});

test('14. ps snapshot: start times and Claude command shells by parent; a running shell turns the hint into "running"', () => {
  const ps = [
    '  100     1 Mon Nov 30 11:26:34 2026     /usr/bin/claude',
    '  200   100 Wed Dec  2 21:25:21 2026     /bin/zsh -c source /Users/x/.claude/shell-snapshots/snapshot-zsh-1.sh 2>/dev/null || true && eval sleep 600',
    '  300   100 Mon Nov 30 11:26:35 2026     node gitnexus mcp',
  ].join('\n');
  const snap = parsePs(ps);
  assert.equal(snap.starts.get(100), new Date(2026, 10, 30, 11, 26, 34).getTime());
  assert.deepEqual(snap.shells.get(100), [new Date(2026, 11, 2, 21, 25, 21).getTime()]);
  assert.equal(snap.shells.has(1), false);

  const dir = tmpClaude();
  const since = new Date(2026, 11, 2, 21, 25, 20).getTime();
  fs.writeFileSync(path.join(dir, 'sessions', '100.json'), JSON.stringify({ pid: 100, sessionId: sid(100), cwd: '/w/a', status: 'busy' }));
  fs.mkdirSync(path.join(dir, 'projects', projectSlug('/w/a')));
  fs.writeFileSync(path.join(dir, 'projects', projectSlug('/w/a'), sid(100) + '.jsonl'),
    asst([{ type: 'tool_use', id: 't', name: 'Bash', input: {} }], new Date(since).toISOString()));
  const now = since + 5 * 60e3;
  const run = collect(dir, new TranscriptReader(), { now, live: () => new Set([100]), procs: snap })[0];
  assert.deepEqual([run.running?.tool, run.maybeWaiting], ['Bash', undefined]);
  const wait = collect(dir, new TranscriptReader(), { now, live: () => new Set([100]), procs: { starts: new Map(), shells: new Map() } })[0];
  assert.deepEqual([wait.running, wait.maybeWaiting], [undefined, undefined], 'waiting only from the session file status, never guessed');
  fs.writeFileSync(path.join(dir, 'sessions', '100.json'), JSON.stringify({ pid: 100, sessionId: sid(100), cwd: '/w/a', status: 'waiting', waitingFor: 'permission prompt', statusUpdatedAt: since }));
  const real = collect(dir, new TranscriptReader(), { now, live: () => new Set([100]), procs: snap })[0];
  assert.deepEqual([real.status, real.waitingFor, real.maybeWaiting?.since, real.running], ['waiting', 'permission prompt', since, undefined]);
});

test('15. background work: an idle session with running shells or a writing agent shows it and sorts before plain idle', () => {
  const dir = tmpClaude();
  const now = Date.now();
  for (const [pid, name] of [[1, 'plain idle'], [2, 'idle with bg']] as const)
    fs.writeFileSync(path.join(dir, 'sessions', pid + '.json'), JSON.stringify({ pid, sessionId: sid(pid), cwd: '/w/a', name, status: 'idle', updatedAt: now - (pid === 1 ? 1 : 9e6) }));
  const proj = path.join(dir, 'projects', projectSlug('/w/a'));
  fs.mkdirSync(path.join(proj, sid(2), 'subagents'), { recursive: true });
  for (const p of [1, 2]) fs.writeFileSync(path.join(proj, sid(p) + '.jsonl'), user('q', new Date(now - 60e3).toISOString()));
  fs.writeFileSync(path.join(proj, sid(2), 'subagents', 'agent-a.jsonl'), '');
  fs.writeFileSync(path.join(proj, sid(2), 'subagents', 'agent-a.meta.json'), JSON.stringify({ description: 'Analyst: pocket', finished: false }));
  fs.writeFileSync(path.join(proj, sid(2), 'subagents', 'agent-done.jsonl'), '');
  fs.writeFileSync(path.join(proj, sid(2), 'subagents', 'agent-done.meta.json'), JSON.stringify({ description: 'Finished one', finished: true }));
  fs.writeFileSync(path.join(proj, sid(2), 'subagents', 'agent-old.jsonl'), '');
  const old = (now - AGENT_ACTIVE_MS - 5000) / 1000;
  fs.utimesSync(path.join(proj, sid(2), 'subagents', 'agent-old.jsonl'), old, old);
  assert.deepEqual(activeAgents(path.join(proj, sid(2) + '.jsonl'), sid(2), now), ['Analyst: pocket']);
  const procs = { starts: new Map(), shells: new Map([[2, [now - 3600e3, now - 60e3]]]) };
  const v = collect(dir, new TranscriptReader(), { now, live: () => new Set([1, 2]), procs });
  assert.deepEqual(v.map((x) => x.name), ['idle with bg', 'plain idle']);
  assert.deepEqual(v[0].background, { shells: 2, agents: ['Analyst: pocket'] });
  assert.equal(v[1].background, undefined);
});

test('16. hints: an agent call whose agent is writing is running; slow tools wait 3 min; a new prompt drops orphan calls', () => {
  const t0 = Date.parse('2026-12-02T12:00:00Z');
  const info: TranscriptInfo = { times: [] };
  applyEntry(info, JSON.parse(asst([{ type: 'tool_use', id: 'ag', name: 'Agent', input: { description: 'x' } }], new Date(t0).toISOString())));
  const early = callState('busy', info, t0 + 60e3);
  assert.deepEqual([early.running, early.waiting], [undefined, undefined], 'Agent under 3 min: nothing');
  assert.equal(callState('busy', info, t0 + 200e3).waiting?.tool, 'Agent');
  assert.equal(callState('busy', info, t0 + 200e3, (id) => id === 'ag').running?.tool, 'Agent');
  applyEntry(info, JSON.parse(asst([{ type: 'tool_use', id: 'ed', name: 'Edit', input: { file_path: '/x' } }], new Date(t0 + 1000).toISOString())));
  const both = callState('busy', info, t0 + 30e3, (id) => id === 'ag');
  assert.deepEqual([both.running?.tool, both.waiting?.tool], ['Agent', 'Edit'], 'parallel calls: one running, one waiting');
  applyEntry(info, JSON.parse(user('câu mới', new Date(t0 + 300e3).toISOString())));
  assert.equal(info.pending!.size, 0);
});

test('17. recent turns always start with the latest prompt, even after many tool calls', () => {
  const info: TranscriptInfo = { times: [] };
  applyEntry(info, JSON.parse(user('câu cũ', '2026-12-02T01:00:00Z')));
  applyEntry(info, JSON.parse(user('câu mới nhất', '2026-12-02T02:00:00Z')));
  for (let i = 0; i < 30; i++) applyEntry(info, JSON.parse(asst([{ type: 'tool_use', id: 't' + i, name: 'Bash', input: { description: 'step ' + i } }], '2026-12-02T02:01:00Z')));
  assert.equal(info.recent![0].text, 'câu mới nhất');
  assert.equal(info.recent!.length, 12);
  assert.equal(info.recent![11].text, 'Bash: step 29');
  assert.ok(!info.recent!.some((t) => t.text === 'câu cũ'));
});

test('18. tokens: a message whose usage grows across its lines counts the largest value once', () => {
  const info: TranscriptInfo = { times: [] };
  const t = '2026-12-02T03:00:00Z';
  applyEntry(info, { type: 'assistant', timestamp: t, message: { id: 'm', usage: { output_tokens: 3 }, content: [] } });
  applyEntry(info, { type: 'assistant', timestamp: t, message: { id: 'm', usage: { output_tokens: 50 }, content: [] } });
  applyEntry(info, { type: 'assistant', timestamp: t, message: { id: 'm', usage: { output_tokens: 50 }, content: [] } });
  assert.equal(info.tokens!.get(dayKey(Date.parse(t)))!.output, 50);
});

test('19. mid-turn prompts (queued_command from the person) count; task and peer messages do not; open calls stay', () => {
  const info: TranscriptInfo = { times: [] };
  const att = (origin: object | undefined, commandMode: string, text: string) =>
    ({ type: 'attachment', timestamp: '2026-12-02T05:00:00Z', attachment: { type: 'queued_command', commandMode, origin, prompt: [{ type: 'text', text }] } });
  applyEntry(info, JSON.parse(asst([{ type: 'tool_use', id: 'run', name: 'Bash', input: {} }], '2026-12-02T04:59:00Z')));
  applyEntry(info, att({ kind: 'human' }, 'prompt', 'thêm hai cột\nnhé'));
  assert.equal(info.lastPrompt, 'thêm hai cột\nnhé');
  assert.equal(info.recent![0].text, 'thêm hai cột\nnhé');
  assert.equal(info.pending!.has('run'), true, 'a mid-turn message does not end the running call');
  for (const [o, m] of [[{ kind: 'task-notification' }, 'task-notification'], [{ kind: 'peer', from: 'x' }, 'prompt'], [undefined, 'prompt'], [{ kind: 'human' }, 'bash']] as const)
    applyEntry(info, att(o as any, m, 'not the person'));
  assert.equal(info.lastPrompt, 'thêm hai cột\nnhé');
});

test('20. tidy keeps line breaks, trims line ends and long blank runs', () => {
  assert.equal(tidy('a  \r\nb\n\n\n\nc\t'), 'a\nb\n\nc');
});

test('21. history: each new prompt files the previous exchange (prompt, last reply, steps); at most 30', () => {
  const info: TranscriptInfo = { times: [] };
  for (let i = 0; i < 33; i++) {
    applyEntry(info, JSON.parse(user('hỏi ' + i, '2026-12-02T06:00:00Z')));
    applyEntry(info, JSON.parse(asst([{ type: 'tool_use', id: 'x' + i, name: 'Bash', input: {} }], '2026-12-02T06:00:01Z')));
    applyEntry(info, JSON.parse(asst([{ type: 'text', text: 'đáp ' + i }], '2026-12-02T06:00:02Z')));
  }
  assert.equal(info.history!.length, 30);
  assert.deepEqual(info.history![29], { prompt: { who: 'you', text: 'hỏi 31', at: Date.parse('2026-12-02T06:00:00Z') }, reply: { who: 'claude', text: 'đáp 31', at: Date.parse('2026-12-02T06:00:02Z') }, steps: 2 });
  assert.equal(info.history![0].prompt.text, 'hỏi 2');
  assert.equal(info.recent![0].text, 'hỏi 32', 'the current exchange is not in the history');
});

test('22. rename: cleanTitle makes one safe line; appendCustomTitle writes a /rename line; an ended session shows it', () => {
  assert.equal(cleanTitle('  báo cáo\n quý 4\t '), 'báo cáo quý 4');
  assert.equal(cleanTitle('a\u0000b\u2028c'), 'a b c');
  assert.equal(cleanTitle('   '), undefined);
  assert.equal(cleanTitle(42), undefined);
  assert.equal([...cleanTitle('ố'.repeat(300))!].length, MAX_TITLE);
  const dir = tmpClaude();
  const now = Date.parse('2026-12-02T12:00:00Z');
  const proj = path.join(dir, 'projects', projectSlug('/w/r'));
  fs.mkdirSync(proj);
  const mk = (pid: number, name: string) =>
    fs.writeFileSync(path.join(dir, 'sessions', pid + '.json'), JSON.stringify({ pid, sessionId: sid(pid), cwd: '/w/r', name, status: 'idle', updatedAt: now - 60e3 }));
  mk(1, 'old live'); mk(2, 'old dead');
  for (const p of [1, 2]) fs.writeFileSync(path.join(proj, sid(p) + '.jsonl'), user('hi', '2026-12-02T11:59:00Z').trimEnd()); // last line cut: no newline
  const tp = (p: number) => path.join(proj, sid(p) + '.jsonl');
  appendCustomTitle(path.join(dir, 'projects'), tp(1), sid(1), ' new\nlive ');
  appendCustomTitle(path.join(dir, 'projects'), tp(2), sid(2), 'new dead');
  const lines = fs.readFileSync(tp(2), 'utf8').split('\n');
  assert.equal(lines.length, 3, 'a newline is added before the line, and after it');
  assert.deepEqual(JSON.parse(lines[1]), { type: 'custom-title', customTitle: 'new dead', sessionId: sid(2) });
  const v = collect(dir, new TranscriptReader(), { now, live: () => new Set([1]) });
  assert.equal(v.find((x) => x.pid === 1)!.name, 'old live', 'a running session keeps the name its process reports');
  assert.equal(v.find((x) => x.pid === 2)!.name, 'new dead', 'an ended session shows the name written after it ended');
  assert.throws(() => appendCustomTitle(path.join(dir, 'projects'), tp(1), sid(2), 'x'), /not this session/);
  assert.throws(() => appendCustomTitle(path.join(dir, 'projects'), tp(1), sid(1), ' '), /empty/);
  const outside = path.join(dir, sid(3) + '.jsonl');
  fs.writeFileSync(outside, '');
  assert.throws(() => appendCustomTitle(path.join(dir, 'projects'), outside, sid(3), 'x'), /outside/);
  fs.symlinkSync(outside, path.join(proj, sid(4) + '.jsonl'));
  assert.throws(() => appendCustomTitle(path.join(dir, 'projects'), path.join(proj, sid(4) + '.jsonl'), sid(4), 'x'), /outside/, 'a link out is refused');
  fs.rmSync(dir, { recursive: true, force: true });
});

test('23. a name made from the folder ("ass-api-02") gives way to the transcript title the Claude tab shows; a user or auto name stays', () => {
  const dir = tmpClaude();
  const now = Date.parse('2026-12-14T09:00:00Z');
  const proj = path.join(dir, 'projects', projectSlug('/w/d'));
  fs.mkdirSync(proj);
  const mk = (pid: number, name: string, nameSource: string) => {
    fs.writeFileSync(path.join(dir, 'sessions', pid + '.json'), JSON.stringify({ pid, sessionId: sid(pid), cwd: '/w/d', name, nameSource, status: 'idle', updatedAt: now - 60e3 }));
    fs.writeFileSync(path.join(proj, sid(pid) + '.jsonl'), user('hi', '2026-12-14T08:59:00Z') + line({ type: 'ai-title', aiTitle: 'OAM bưu cục Thuận Giao, Bình Dương', sessionId: sid(pid) }));
  };
  mk(1, 'ass-api-02', 'derived');
  mk(2, 'my name', 'user');
  mk(3, 'report quarter 04', 'auto');
  mk(4, 'ass-api-03', 'derived');
  fs.appendFileSync(path.join(proj, sid(4) + '.jsonl'), line({ type: 'custom-title', customTitle: 'đặt tay', sessionId: sid(4) }));
  mk(5, 'ass-api-04', 'derived');
  fs.writeFileSync(path.join(proj, sid(5) + '.jsonl'), user('mới hỏi', '2026-12-14T08:59:00Z')); // no title yet
  const v = collect(dir, new TranscriptReader(), { now, live: () => new Set([1, 2, 3, 4, 5]) });
  const by = (p: number) => v.find((x) => x.pid === p)!.name;
  assert.equal(by(1), 'OAM bưu cục Thuận Giao, Bình Dương');
  assert.equal(by(2), 'my name');
  assert.equal(by(3), 'report quarter 04');
  assert.equal(by(4), 'đặt tay', 'a rename wins over the generated title');
  assert.equal(by(5), 'ass-api-04', 'no title yet: the folder name stays');
  fs.rmSync(dir, { recursive: true, force: true });
});

test('24. background: a shell left by a plain Bash call that returned is not background work; a background call or Monitor, an open call or an unknown shell still is; calls made by a subagent count too', () => {
  const T0 = Date.parse('2026-12-13T04:51:01.815Z');
  const info: TranscriptInfo = { times: [] };
  const call = (id: string, name: string, at: number, input: object = {}) =>
    applyEntry(info, { type: 'assistant', timestamp: new Date(at).toISOString(), message: { content: [{ type: 'tool_use', id, name, input }] } });
  const result = (id: string, at: number) =>
    applyEntry(info, { type: 'user', timestamp: new Date(at).toISOString(), message: { content: [{ type: 'tool_result', tool_use_id: id, content: 'ok' }] } });
  call('fg', 'Bash', T0, { command: 'python3 - <<E' });
  const shell = Math.floor((T0 + 300) / 1000) * 1000 + 1000; // ps start: whole seconds, just after the call
  assert.equal(leftBehind(shell, info), false, 'call still open: it is the running command');
  result('fg', T0 + 120e3);
  assert.equal(leftBehind(shell, info), true, 'returned, shell still alive: left behind');
  assert.equal(leftBehind(shell + 60e3, info), false, 'a shell from another moment: unknown, still counted');
  call('bg', 'Bash', T0 + 3600e3, { command: 'job', run_in_background: true });
  result('bg', T0 + 3601e3);
  assert.equal(leftBehind(T0 + 3601e3, info), false, 'run_in_background: meant to keep going');
  call('mon', 'Monitor', T0 + 7200e3, { command: 'tail -F x' });
  result('mon', T0 + 7200.5e3);
  assert.equal(leftBehind(T0 + 7201e3, info), false, 'Monitor: meant to keep going');

  // A shell started by a subagent: only its own transcript has the call. Times near now, since a file's birth
  // time cannot be set and only files being written when the shell started are read.
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'csv-left-'));
  const tp = path.join(dir, sid(9) + '.jsonl');
  fs.writeFileSync(tp, '');
  const sub = path.join(dir, sid(9), 'subagents');
  fs.mkdirSync(sub, { recursive: true });
  const now = Date.now();
  const at = now - 1000;
  const sStart = Math.floor(now / 1000) * 1000;
  const ts = (x: number) => new Date(x).toISOString();
  const agentCall = (id: string, input: object, done: boolean) =>
    line({ type: 'assistant', isSidechain: true, timestamp: ts(at), message: { content: [{ type: 'tool_use', id, name: 'Bash', input }] } }) +
    (done ? line({ type: 'user', isSidechain: true, timestamp: ts(now), message: { content: [{ type: 'tool_result', tool_use_id: id, content: 'done' }] } }) : '');
  const empty: TranscriptInfo = { times: [] };
  fs.writeFileSync(path.join(sub, 'agent-a1.jsonl'), agentCall('s1', { command: 'x' }, false));
  assert.equal(leftBehindAnywhere(sStart, 77, empty, tp, sid(9), now), false, 'the subagent call is still open: counted');
  fs.appendFileSync(path.join(sub, 'agent-a1.jsonl'), line({ type: 'user', isSidechain: true, timestamp: ts(now), message: { content: [{ type: 'tool_result', tool_use_id: 's1', content: 'done' }] } }));
  assert.equal(leftBehindAnywhere(sStart, 77, empty, tp, sid(9), now + 1000), false, 'a not-found verdict is kept a minute');
  assert.equal(leftBehindAnywhere(sStart, 77, empty, tp, sid(9), now + 61e3), true, 'then looked at again: returned, left behind');
  fs.writeFileSync(path.join(sub, 'agent-a2.jsonl'), agentCall('s2', { command: 'job', run_in_background: true }, true));
  assert.equal(leftBehindAnywhere(sStart, 78, empty, tp, sid(9), now), false, 'a subagent background call: counted');
  assert.equal(leftBehindAnywhere(sStart - 3600e3, 79, empty, tp, sid(9), now), false, 'no file written then: counted');
  fs.rmSync(dir, { recursive: true, force: true });
});

test('25. background, the edge cases: a call sent to the background keeps its shell; an open call of the same moment or a background call awaiting approval keeps it; collect() drops a left-behind shell only for an idle session', () => {
  const T0 = Date.parse('2026-12-14T09:00:00Z');
  const sh = (at: number) => Math.floor(at / 1000) * 1000 + 1000;
  const mk = () => ({ times: [] } as TranscriptInfo);
  const call = (info: TranscriptInfo, id: string, at: number, input: object = {}, name = 'Bash') =>
    applyEntry(info, { type: 'assistant', timestamp: new Date(at).toISOString(), message: { content: [{ type: 'tool_use', id, name, input }] } });
  const result = (info: TranscriptInfo, id: string, at: number, extra: object = {}, content = 'ok') =>
    applyEntry(info, { type: 'user', timestamp: new Date(at).toISOString(), message: { content: [{ type: 'tool_result', tool_use_id: id, content }] }, ...extra });

  const a = mk(); call(a, 'x', T0); result(a, 'x', T0 + 30e3, { toolUseResult: { backgroundTaskId: 'b123' } });
  assert.equal(leftBehind(sh(T0), a), false, 'sent to the background (Ctrl+B): its shell keeps working');
  const b = mk(); call(b, 'x', T0); result(b, 'x', T0 + 1e3, {}, 'Command running in background with ID: b9');
  assert.equal(leftBehind(sh(T0), b), false, 'the same, told by the result text');
  const c = mk(); call(c, 'x', T0); result(c, 'x', T0 + 2e3); call(c, 'y', T0 + 500);
  assert.equal(leftBehind(sh(T0), c), false, 'another call of that moment is still open: the shell may be its own');
  const d = mk(); call(d, 'mon', T0 - 120e3, { command: 'tail -F' }, 'Monitor'); call(d, 'x', T0); result(d, 'x', T0 + 2e3);
  assert.equal(leftBehind(sh(T0), d), false, 'a Monitor that waited 2 minutes for approval may own the shell');
  const e = mk(); call(e, 'x', T0, { command: 'job', run_in_background: 'true' });
  assert.equal(leftBehind(sh(T0), e), false, 'a string flag still means background');

  // Through collect(): an idle session whose only shell was left behind shows no background work.
  const dir = tmpClaude();
  const now = T0 + 3600e3;
  const proj = path.join(dir, 'projects', projectSlug('/w/e'));
  fs.mkdirSync(proj);
  for (const [pid, status] of [[11, 'idle'], [12, 'busy']] as const) {
    fs.writeFileSync(path.join(dir, 'sessions', pid + '.json'), JSON.stringify({ pid, sessionId: sid(pid), cwd: '/w/e', name: 'n' + pid, status, updatedAt: now - 60e3 }));
    fs.writeFileSync(path.join(proj, sid(pid) + '.jsonl'),
      user('chạy', new Date(T0 - 1000).toISOString()) +
      asst([{ type: 'tool_use', id: 'q' + pid, name: 'Bash', input: { command: 'python3 - <<E' } }], new Date(T0).toISOString()) +
      user([{ type: 'tool_result', tool_use_id: 'q' + pid, content: 'out' }], new Date(T0 + 120e3).toISOString()) +
      asst([{ type: 'text', text: 'Xong.' }], new Date(T0 + 121e3).toISOString()));
  }
  const procs = { starts: new Map([[11, 0], [12, 0]]), shells: new Map([[11, [sh(T0)]], [12, [sh(T0)]]]) };
  const v = collect(dir, new TranscriptReader(), { now, live: () => new Set([11, 12]), procs });
  assert.equal(v.find((x) => x.pid === 11)!.background, undefined, 'idle: the left-behind shell is no background work');
  const procs2 = { starts: new Map([[11, 0]]), shells: new Map([[11, [sh(T0) + 1800e3]]]) };
  const v2 = collect(dir, new TranscriptReader(), { now, live: () => new Set([11]), procs: procs2 });
  assert.deepEqual(v2.find((x) => x.pid === 11)!.background, { shells: 1, agents: [] }, 'a shell no call explains still counts');
  fs.rmSync(dir, { recursive: true, force: true });
});
