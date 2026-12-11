// Runs the board page's own script in a VM with a minimal DOM, so a script
// that breaks at runtime (e.g. an escape lost inside the template string) fails here.
import { test } from 'node:test';
import * as assert from 'node:assert/strict';
import * as vm from 'vm';
import { boardHtml } from '../src/webview';

function runBoard(sessions: unknown[], st: object, width = 1400, opt: { media?: string; still?: boolean } = {}) {
  let saved: any; // what the page last kept with setState
  const html = boardHtml('vscode-resource:', 'vi', 'auto', opt.media ?? '');
  const script = html.match(/<script nonce="[^"]+">([\s\S]*?)<\/script>/)![1];
  const els: Record<string, any> = {};
  const el = (id: string) =>
    (els[id] ??= {
      id, innerHTML: '', textContent: '', hidden: false, className: '', clientWidth: width, attrs: {} as Record<string, string>,
      addEventListener(t: string, f: any) { ((this as any).on ??= {})[t] = f; }, setAttribute(k: string, v: string) { this.attrs[k] = v; },
      getBoundingClientRect: () => ({ left: 0 }), classList: { add() {}, remove() {} },
    });
  let onMessage: ((e: { data: unknown }) => void) | undefined;
  const vars: Record<string, string> = {};
  const errors: unknown[] = [];
  const docListeners: Record<string, Array<(e?: unknown) => void>> = {};
  const posted: any[] = [];
  const ctx = {
    acquireVsCodeApi: () => ({ getState: () => st, setState: (x: any) => { saved = x; }, postMessage: (m: any) => posted.push(m) }),
    document: {
      getElementById: el, addEventListener: (t: string, f: any) => { (docListeners[t] ??= []).push(f); }, activeElement: null, querySelectorAll: () => [],
      documentElement: { attrs: vars, setAttribute(k: string, v: string) { vars['@' + k] = v; }, style: { setProperty: (k: string, v: string) => { vars[k] = v; } } },
    },
    window: { innerWidth: width, matchMedia: (q: string) => ({ matches: !!opt.still && q.includes('reduce') }), addEventListener: (t: string, f: any) => { if (t === 'message') onMessage = f; } },
    setInterval: () => 0,
    setTimeout: (f: () => void) => { f(); return 0; },
    Date, Math, JSON, String, Set, Object, console,
  };
  try {
    vm.runInNewContext(script, ctx);
    onMessage!({ data: { type: 'data', now: Date.now(), sessions } });
  } catch (e) {
    errors.push(e);
  }
  const fire = (t: string) => (docListeners[t] ?? []).forEach((f) => f({ target: { closest: () => null } }));
  const send = (next: unknown[]) => onMessage!({ data: { type: 'data', now: Date.now(), sessions: next } });
  const raw = (m: object) => onMessage!({ data: { type: 'data', now: Date.now(), sessions, ...m } });
  const msg = (m: object) => onMessage!({ data: m }); // a message other than data
  const click = (sel: string) => (docListeners.click ?? []).forEach((f) => f({ target: { closest: (q: string) => (q === sel ? {} : null) } }));
  const change = (id: string, value: string, checked?: boolean) => (docListeners.change ?? []).forEach((f) => f({ target: { id, value, checked } }));
  const clickAct = (id: string, dataset: Record<string, string>) => {
    const btn = { id: '', dataset, closest: (q: string) => (q === '[data-id]' ? { dataset: { id } } : null) };
    (docListeners.click ?? []).forEach((f) => f({ target: { closest: (q: string) => (q === '[data-act]' ? btn : null) } }));
  };
  const clickGroup = (grp: string) => (docListeners.click ?? []).forEach((f) => f({ target: { closest: (q: string) => (q === '[data-grp]' ? { dataset: { grp } } : null) } }));
  return { els, errors, html, vars, fire, send, raw, msg, click, change, clickAct, clickGroup, posted, saved: () => saved };
}

const sid = (n: number) => '00000000-0000-0000-0000-00000000000' + n;
const base = {
  pid: 1, sessionId: sid(1), name: 'a <b>&', cwd: '/w/a', project: 'a',
  status: 'busy', statusSince: Date.now() - 60e3, startedAt: Date.now() - 3600e3, activity: Array(24).fill(0).map((_, i) => i % 5),
  recent: [{ who: 'you', text: 'hỏi **đậm**' }, { who: 'claude', text: 'giữa chừng' }, { who: 'tool', text: 'Bash: ls' }, { who: 'claude', text: 'trả lời **x** <script>' }],
  lastReply: { who: 'claude', text: 'trả lời **x** <script>' }, steps: 3,
  lastPrompt: 'p', lastAction: 'Bash: ls', transcriptBytes: 2e6, transcriptPath: '/x.jsonl', here: true, canOpenTab: true,
  edited: [{ file: '/w/a/x.go', at: Date.now() - 60e3 }], conflicts: [{ file: '/w/a/x.go', with: ['other <s>'] }],
  tokensToday: { input: 1200, output: 34000, cacheRead: 5600000, cacheWrite: 0 }, tokensFrom: Date.now() - 3600e3,
};
const all = [
  base,
  { ...base, sessionId: sid(2), status: 'idle', background: { shells: 4, agents: ['Analyst'] } },
  { ...base, sessionId: sid(3), status: 'waiting', waitingFor: 'permission prompt' },
  { ...base, sessionId: sid(4), running: { tool: 'Bash', since: Date.now() - 300e3 } },
  { ...base, sessionId: sid(5), status: 'dead', recent: [], steps: 0, lastReply: undefined, activity: Array(24).fill(0) },
];

test('1. list layout: one row per session, every state, rows open in place, no runtime error', () => {
  const { els, errors } = runBoard(all, { open: all.map((s) => s.sessionId), chart: true });
  assert.deepEqual(errors, []);
  const list: string = els.list.innerHTML;
  assert.equal(els.app.className, 'list');
  assert.equal((list.match(/<li [^>]*data-id=/g) ?? []).length, 5);
  for (const t of ['Rảnh, việc nền đang chạy', '1 agent, 4 lệnh nền', 'Chờ bạn duyệt', 'xin quyền chạy lệnh', 'Đang chạy lệnh', 'Đã tắt'])
    assert.ok(list.includes(t), t);
  assert.match(list, /Cùng sửa với other &lt;s&gt;: x\.go/);
  assert.match(list, /5,6 tr token hôm nay/);
  assert.match(list, /<b>đậm<\/b>/, '**x** becomes bold');
  assert.doesNotMatch(list, /<script>|a <b>&/, 'session text is escaped');
  assert.match(list, /<i class="h\d+" title=/, 'the column chart: busier slots taller');
  assert.doesNotMatch(list, /style="/, 'no inline style attribute (blocked by the CSP)');
  assert.match(els.summary.innerHTML, /1 chờ bạn duyệt/);
  assert.match(els.summary.innerHTML, /Hôm nay 22,5 tr token/, 'dead sessions left out');
});

test('2. conversation: latest prompt + last reply; steps and files hidden until asked', () => {
  const closed = runBoard([base], { open: [base.sessionId] }).els.list.innerHTML as string;
  assert.match(closed, /class="msg you current"><div class="who">Bạn<\/div><div class="txt"><p>hỏi <b>đậm<\/b>/);
  assert.match(closed, /class="msg claude current"><div class="who">Claude<\/div><div class="txt"><p>trả lời <b>x<\/b>/);
  assert.ok(closed.indexOf('msg you current') < closed.indexOf('msg claude current'), 'question above the reply');
  assert.doesNotMatch(closed, /class="info"/, 'session info folded by default');
  assert.match(closed, /Hiện 2 bước Claude đã làm/, 'the last reply is shown above, not counted as a step');
  assert.doesNotMatch(closed, /giữa chừng|class="tool"/, 'steps hidden');
  assert.doesNotMatch(closed, /data-act="openFile"|toggleFiles/, 'files inside the folded session info');
  const info = runBoard([base], { open: [base.sessionId], info: [base.sessionId] }).els.list.innerHTML as string;
  assert.match(info, /Hiện 1 file đã sửa \(1 file trùng với session khác\)/);
  assert.doesNotMatch(info, /data-act="openFile"/, 'file list hidden until asked');
  const opened = runBoard([base], { open: [base.sessionId], steps: [base.sessionId], files: [base.sessionId], info: [base.sessionId] }).els.list.innerHTML as string;
  assert.match(opened, /giữa chừng/);
  assert.match(opened, /class="tool"><span class="tn">Bash<\/span>: ls/);
  assert.match(opened, /data-act="openFile" data-file="\/w\/a\/x\.go"/);
});

test('3. two columns: list left, selected session detail right, width from state (clamped)', () => {
  const { els, errors, vars } = runBoard(all, { layout: 'split', selected: sid(3), leftW: 9999 }, 1400);
  assert.deepEqual(errors, []);
  assert.equal(els.app.className, 'split');
  assert.match(els.list.innerHTML, new RegExp(`class="waiting conf sel" data-id="${sid(3)}"`));
  assert.doesNotMatch(els.list.innerHTML, /class="more/, 'no inline detail in two columns');
  assert.match(els.detail.innerHTML, /<h2>a &lt;b&gt;&amp;<\/h2><span class="s">Chờ bạn duyệt/);
  assert.equal(vars['--left'], '1080px', 'clamped to width - 320');
  const narrow = runBoard(all, { layout: 'split' }, 600);
  assert.equal(narrow.els.app.className, 'list', 'narrow window falls back to the list');
  const unsel = runBoard(all, { layout: 'split', selected: 'gone' });
  assert.match(unsel.els.detail.innerHTML, new RegExp(`data-id="${sid(3)}"`), 'first session in priority order (waiting) when the selected one is gone');
});

test('4. CSP: nonce on every script and style, nothing inline-allowed', () => {
  const { html } = runBoard([], {});
  const nonce = html.match(/nonce-([^']+)'/)![1];
  assert.ok(!/unsafe-inline/.test(html));
  for (const tag of html.match(/<(script|style)[^>]*>/g)!) assert.ok(tag.includes(`nonce="${nonce}"`), tag);
});

test('5. replies keep their layout: paragraphs, lists, tables, code, headings; text still escaped', () => {
  const reply = [
    'Kết quả **tốt**:',
    '',
    '| Mục | Số |',
    '|---|---|',
    '| đơn `A` | 12 |',
    '',
    '- một',
    '  - con',
    '1. bước một',
    '',
    '## Tiêu đề',
    '```',
    'go test <x>',
    '```',
    '> trích',
    'dòng 1',
    'dòng 2',
  ].join('\n');
  const s = { ...base, lastReply: { who: 'claude', text: reply }, recent: [{ who: 'you', text: 'câu 1\ncâu 2' }, { who: 'claude', text: reply }], steps: 1 };
  const { els, errors } = runBoard([s], { open: [s.sessionId] });
  assert.deepEqual(errors, []);
  const h: string = els.list.innerHTML;
  assert.match(h, /<p>Kết quả <b>tốt<\/b>:<\/p>/);
  assert.match(h, /<table><tr><th>Mục<\/th><th>Số<\/th><\/tr><tr><td>đơn <code>A<\/code><\/td><td>12<\/td><\/tr><\/table>/);
  assert.match(h, /<ul><li>một<\/li><li class="i1">con<\/li><\/ul><ol><li>bước một<\/li><\/ol>/);
  assert.match(h, /<h4>Tiêu đề<\/h4>/);
  assert.match(h, /<pre><code>go test &lt;x&gt;<\/code><\/pre>/);
  assert.match(h, /<blockquote>trích<\/blockquote>/);
  assert.match(h, /<p>dòng 1<br>dòng 2<\/p>/);
  assert.match(h, /<p>câu 1<br>câu 2<\/p>/, 'the prompt keeps its line breaks');
  assert.doesNotMatch(h, /Hiện \d+ bước/, 'the only step is the reply already shown');
});

test('6. chat: earlier exchanges above the current one, oldest first; a note while they load', () => {
  const history = [
    { prompt: { who: 'you', text: 'cũ 1' }, reply: { who: 'claude', text: 'đáp 1' }, steps: 3 },
    { prompt: { who: 'you', text: 'cũ 2' }, steps: 0 },
  ];
  const s = { ...base, history };
  const h = runBoard([s], { open: [s.sessionId] }).els.list.innerHTML as string;
  assert.ok(h.indexOf('cũ 1') < h.indexOf('cũ 2'), 'oldest first');
  assert.ok(h.indexOf('cũ 2') < h.indexOf('msg you current'), 'history above the current exchange');
  assert.match(h, /đáp 1/);
  assert.match(h, /Không có câu trả lời bằng chữ/);
  assert.match(h, /3 bước/);
  assert.match(h, /data-chat="/);
  const loading = runBoard([{ ...base, history: [], historyCount: 4 }], { open: [base.sessionId] }).els.list.innerHTML as string;
  assert.match(loading, /Đang tải 4 lượt trước/);
});

test('7. text with $ patterns is shown as written (no replacement-string surprises)', () => {
  const reply = "- mục\n  tiếp $' và $& và $1";
  const s = { ...base, lastReply: { who: 'claude', text: reply }, recent: [{ who: 'you', text: 'q' }, { who: 'claude', text: reply }], steps: 1 };
  const h = runBoard([s], { open: [s.sessionId] }).els.list.innerHTML as string;
  assert.match(h, /<li>mục<br>tiếp \$&#39; và \$&amp; và \$1<\/li>/);
});

test('8. needs-you first: waiting, then just finished (not yet seen), then busy; filters with counts; buttons under the chat', () => {
  const t = Date.now();
  const sessions = [
    { ...base, sessionId: sid(1), name: 'idle-old', status: 'idle', statusSince: t - 3600e3, conflicts: [] },
    { ...base, sessionId: sid(2), name: 'busy-one', status: 'busy', conflicts: [] },
    { ...base, sessionId: sid(3), name: 'just-done', status: 'idle', statusSince: t - 60e3, conflicts: [] },
    { ...base, sessionId: sid(4), name: 'asks-you', status: 'waiting', waitingFor: 'permission prompt', conflicts: [] },
  ];
  // seen: idle-old was looked at after it went idle; just-done finished after the last look
  const st = { seenInit: true, seen: { [sid(1)]: t - 3600e3, [sid(3)]: t - 600e3 } };
  const { els, errors } = runBoard(sessions, st);
  assert.deepEqual(errors, []);
  const order = [...(els.list.innerHTML as string).matchAll(/<span class="name">([^<]+)</g)].map((m) => m[1]);
  assert.deepEqual(order, ['asks-you', 'just-done', 'busy-one', 'idle-old']);
  assert.match(els.list.innerHTML, /class="idle done" data-id/);
  assert.match(els.list.innerHTML, /Mới xong/);
  const chips: string = els.filters.innerHTML;
  assert.match(chips, /data-filter="waiting" aria-pressed="false">Chờ duyệt <span class="n">1/);
  assert.match(chips, /data-filter="done" aria-pressed="false">Mới xong <span class="n">1/);
  assert.doesNotMatch(chips, /data-filter="dead"/, 'no chip for an empty group');
  const only = runBoard(sessions, { ...st, filter: 'done' }).els.list.innerHTML as string;
  assert.deepEqual([...only.matchAll(/<span class="name">([^<]+)</g)].map((m) => m[1]), ['just-done']);
  // opening it does NOT mark it seen; the button does
  const viewed = runBoard(sessions, { ...st, open: [sid(3)] }).els.list.innerHTML as string;
  assert.match(viewed, /class="idle done"/, 'still "just finished" after opening');
  assert.match(viewed, /data-act="markSeen">Đánh dấu đã xem</);
  assert.equal((viewed.match(/data-act="markSeen"/g) ?? []).length, 1, 'only on the finished session');
  const marked = runBoard(sessions, { ...st, open: [sid(3)], seen: { ...st.seen, [sid(3)]: t - 60e3 } }).els.list.innerHTML as string;
  assert.doesNotMatch(marked, /class="idle done"|markSeen/, 'seen once marked at its idle time');
  const split = runBoard(sessions, { ...st, layout: 'split', selected: sid(2) }).els.detail.innerHTML as string;
  assert.ok(split.indexOf('data-chat=') < split.indexOf('data-act="openSession"'), 'buttons below the chat');
});

test('12. list layout: a click on the row opens the session (tab, folder window, transcript or chat); the buttons keep chat history and mark seen; two columns select', () => {
  const t = Date.now();
  const sessions = [
    { ...base, sessionId: sid(1), name: 'just-done', status: 'idle', statusSince: t - 60e3, conflicts: [] },
    { ...base, sessionId: sid(2), name: 'busy-one', status: 'busy', conflicts: [] },
    { ...base, sessionId: sid(3), name: 'elsewhere', status: 'idle', statusSince: t - 3600e3, canOpenTab: false, here: false, conflicts: [] },
    { ...base, sessionId: sid(4), name: 'ended', status: 'dead', conflicts: [] },
  ];
  const st = { seenInit: true, seen: { [sid(1)]: t - 600e3, [sid(3)]: t - 3600e3 } };
  const quick = (html: string, id: string) => {
    const li = html.split('<li ').find((x) => x.includes(`data-id="${id}"`)) ?? '';
    return (li.match(/<div class="quick">([\s\S]*?)<\/div>/) ?? [])[1] ?? '';
  };
  // narrow window: two columns fall back to the list
  const { els, errors } = runBoard(sessions, { ...st, layout: 'split' }, 600);
  assert.deepEqual(errors, []);
  const list: string = els.list.innerHTML;
  const row = (html: string, id: string) => ((html.split('<li ').find((x) => x.includes(`data-id="${id}"`)) ?? '').match(/<button class="row nc"[^>]*>/) ?? [''])[0];
  // the row is the way in
  assert.equal(row(list, sid(1)), '<button class="row nc" data-act="go" data-go="openSession" title="Bấm để mở tab Claude" data-vscode-context="{&quot;preventDefaultContextMenuItems&quot;:true}">');
  assert.match(row(list, sid(3)), /data-go="openFolder"/, 'no Claude tab here: its folder window');
  assert.match(row(list, sid(4)), /data-go="toggleChat"/, 'ended: its chat history');
  // no blue button any more; only what the row cannot do
  assert.doesNotMatch(list, /data-act="open(Session|Folder|Transcript)"|class="b primary/, 'no separate open buttons in the list');
  assert.equal(quick(list, sid(1)), '<button class="b small chatbtn" data-act="toggleChat" aria-expanded="false">Lịch sử chat</button><button class="b small seenbtn" data-act="markSeen">Đánh dấu đã xem</button>');
  assert.equal(quick(list, sid(2)), '<button class="b small chatbtn" data-act="toggleChat" aria-expanded="false">Lịch sử chat</button>', 'mark seen only on a finished session');
  assert.equal(quick(list, sid(4)), '', 'ended: the row itself opens the chat');
  const jobs = runBoard([{ ...base, sessionId: sid(6), name: 'job-c0', status: 'busy', canOpenTab: false, here: true, job: true, lastPrompt: '', conflicts: [] }], st, 600).els.list.innerHTML as string;
  assert.match(row(jobs, sid(6)), /data-go="openTranscript"/, 'a claude -p job here: its transcript');
  assert.match(jobs, /class="jobtag"[^>]*>job</);
  assert.match(jobs, /job chạy nền, không có câu hỏi gõ tay/);
  const opened = runBoard(sessions, { ...st, open: [sid(1)] }).els.list.innerHTML as string;
  assert.equal(quick(opened, sid(1)), '', 'an open row has the full buttons under its chat instead');
  assert.equal((opened.match(/data-act="markSeen"/g) ?? []).length, 1);
  assert.match(opened, /<div class="actions"><button class="b chatbtn" data-act="toggleChat" aria-expanded="true">Ẩn lịch sử chat<\/button>/, 'an open chat closes from its own button');
  assert.doesNotMatch(opened, /data-act="openSession"/, 'list: the row opens the tab, no button for it under the chat');
  const split = runBoard(sessions, { ...st, layout: 'split' }, 1400).els.list.innerHTML as string;
  assert.doesNotMatch(split, /class="quick"/, 'two columns: the buttons are in the right column');
  assert.match(split, /<button class="row nc" data-act="row"/, 'two columns: a click on the row still selects it');
  const right = runBoard(sessions, { ...st, layout: 'split', selected: sid(2) }, 1400).els.detail.innerHTML as string;
  assert.doesNotMatch(right, /toggleChat/, 'the right column is the chat: no button for it');
  assert.match(right, /class="b primary" data-act="openSession"/, 'two columns keep the open-tab button');
});

test('9. first data: sessions already idle count as seen', () => {
  const t = Date.now();
  const { els } = runBoard([{ ...base, status: 'idle', statusSince: t - 60e3, conflicts: [] }], {});
  assert.doesNotMatch(els.list.innerHTML, /done/);
});

test('14. idle sessions with background work have their own filter chip', () => {
  const { els, errors } = runBoard(all, {});
  assert.deepEqual(errors, []);
  assert.match(els.filters.innerHTML, /data-filter="bg" aria-pressed="false">Việc nền đang chạy <span class="n">1/);
  const only = runBoard(all, { filter: 'bg' }).els.list.innerHTML as string;
  assert.equal((only.match(/<li [^>]*data-id=/g) ?? []).length, 1);
  assert.ok(only.includes(`data-id="${sid(2)}"`));
});

test('15. button side: right by default, left on request (saved); the way in sits at the outer end either way', () => {
  const r = runBoard(all, {});
  assert.deepEqual(r.errors, []);
  assert.equal(r.els.app.className, 'list');
  assert.equal(r.els['al-right'].attrs['aria-pressed'], 'true');
  assert.equal(r.els['al-left'].attrs['aria-pressed'], 'false');
  const l = runBoard(all, { align: 'left' });
  assert.equal(l.els.app.className, 'list btnleft');
  assert.equal(l.els['al-left'].attrs['aria-pressed'], 'true');
  assert.match(l.html, /#app\.btnleft \.quick \.go, #app\.btnleft \.actions \[data-act="openSession"\] \{ order: -1; \}/);
  assert.match(r.html, /#app:not\(\.btnleft\) \.actions \[data-act="openSession"\] \{ order: 1; \}/);
  assert.match(r.html, /data-align="left"/);
});

test('16. notify choices per event: all on by default, follow the data, a tick changes one and tells the extension', () => {
  const r = runBoard(all, {});
  assert.deepEqual(r.errors, []);
  for (const id of ['ev-done-popup', 'ev-done-sound', 'ev-waiting-popup', 'ev-waiting-sound']) assert.equal(r.els[id].checked, true, id);
  assert.equal(r.els['evl-done'].textContent, 'Session xong việc');
  assert.equal(r.els['evl-waiting'].textContent, 'Cần bạn xác nhận');
  r.raw({ events: { done: { popup: false, sound: true }, waiting: { popup: true, sound: false } } });
  assert.equal(r.els['ev-done-popup'].checked, false, 'the settings from the extension win');
  assert.equal(r.els['ev-waiting-sound'].checked, false);
  r.raw({ events: { done: { popup: 'x' } } });
  assert.equal(r.els['ev-done-popup'].checked, false, 'a malformed map is ignored');
  r.change('ev-waiting-sound', 'on', true);
  assert.equal(r.els['ev-waiting-sound'].checked, true);
  assert.equal(r.els['ev-done-popup'].checked, false, 'one tick does not move the others');
  r.change('ev-bogus-popup', 'on', true);
  assert.equal(JSON.stringify(r.posted.filter((m) => m.type === 'event')), JSON.stringify([{ type: 'event', kind: 'waiting', ch: 'sound', on: true }]));
  r.raw({ events: { done: { popup: true, sound: false }, waiting: { popup: true, sound: false } } });
  assert.equal(r.els.vol.disabled, true, 'no sound chosen: the volume is off');
});

test('17. volume slider: 100% by default, follows the data, a release tells the extension; clock is just the time', () => {
  const r = runBoard(all, {});
  assert.deepEqual(r.errors, []);
  assert.match(r.html, /<input type="range" id="vol" class="vol" min="0.1" max="2" step="0.05">/);
  assert.equal(r.els.vol.value, '1');
  assert.equal(r.els.volv.textContent, '100%');
  assert.equal(r.els.vol.disabled, false);
  r.raw({ volume: 0.35 });
  assert.equal(r.els.vol.value, '0.35');
  assert.equal(r.els.volv.textContent, '35%');
  r.raw({ volume: 7 });
  assert.equal(r.els.vol.value, '0.35', 'a value out of range is ignored');
  r.change('vol', '1.6');
  assert.equal(r.els.volv.textContent, '160%');
  r.change('vol', '9');
  r.change('theme', '0.25');
  assert.equal(JSON.stringify(r.posted.filter((m) => m.type === 'volume')), JSON.stringify([{ type: 'volume', volume: 1.6 }]));
  assert.match(r.els.clock.textContent, /^\d{2}:\d{2}:\d{2}$/);
  assert.match(r.els.clock.attrs.title, /^đọc lúc /);
});

test('18. every option sits in the gear panel: closed on load, the gear or a click outside closes it', () => {
  const r = runBoard(all, {});
  assert.deepEqual(r.errors, []);
  assert.equal(r.els.opts.hidden, true);
  assert.equal(r.els.optsbtn.attrs['aria-expanded'], 'false');
  assert.match(r.els.optsbtn.attrs.title, /^Hiện tuỳ chọn/);
  r.click('#optsbtn');
  assert.equal(r.els.opts.hidden, false);
  assert.equal(r.els.optsbtn.attrs['aria-expanded'], 'true');
  assert.match(r.html, /<button class="ib" id="optsbtn"[^>]*><svg /, 'a line icon, not an emoji');
  assert.match(r.html, /<button class="ib" id="infobtn"[^>]*><svg /);
  r.click('#elsewhere');
  assert.equal(r.els.opts.hidden, true, 'a click outside closes it');
  r.click('#optsbtn');
  r.click('#optsbtn');
  assert.equal(r.els.opts.hidden, true, 'the gear closes it again');
  assert.equal(runBoard(all, { opts: true }).els.opts.hidden, true, 'never open on load');
});

test('19. the summary sits behind the info button: hover title, a click opens it, the gear closes it', () => {
  const r = runBoard(all, {});
  assert.deepEqual(r.errors, []);
  assert.equal(r.els.infop.hidden, true);
  assert.match(r.els.infobtn.attrs.title, /chờ bạn duyệt/, 'the summary as plain text on hover');
  assert.doesNotMatch(r.els.infobtn.attrs.title, /</);
  r.click('#infobtn');
  assert.equal(r.els.infop.hidden, false);
  assert.equal(r.els.infobtn.attrs['aria-expanded'], 'true');
  r.click('#optsbtn');
  assert.equal(r.els.infop.hidden, true, 'one panel at a time');
  assert.equal(r.els.opts.hidden, false);
  r.click('#elsewhere');
  assert.equal(r.els.opts.hidden, true);
});

test('20. a click on a list row sends the open and shows "opening…" at once', () => {
  const r = runBoard(all, {});
  assert.deepEqual(r.errors, []);
  r.clickAct(sid(1), { act: 'go', go: 'openSession' });
  assert.equal(JSON.stringify(r.posted.filter((m) => m.type === 'openSession')), JSON.stringify([{ type: 'openSession', sessionId: sid(1) }]));
  const li = (r.els.list.innerHTML as string).split('<li ').find((x) => x.includes(`data-id="${sid(1)}"`)) ?? '';
  assert.match(li, /<button class="row nc opening" data-act="go"/);
  assert.match(li, /<div class="t" title="Đang mở…">Đang mở…<\/div>/);
  r.clickAct(sid(2), { act: 'go', go: 'toggleChat' });
  assert.equal(r.posted.filter((m) => m.type === 'openSession').length, 1, 'the chat opens on the board, nothing sent');
});

test('21. grouped list: needs you, running, idle, ended under headings; one shared time axis; a heading folds its group', () => {
  const r = runBoard(all, { chart: true });
  assert.deepEqual(r.errors, []);
  const h: string = r.els.list.innerHTML;
  const heads = [...h.matchAll(/data-grp="(\w+)" aria-expanded="true"><svg[\s\S]*?<\/svg>([^<]+) <span class="n">(\d+)/g)].map((m) => m[1] + ':' + m[3]);
  assert.deepEqual(heads, ['need:1', 'run:3', 'dead:1'], 'in priority order, with counts (background work runs)');
  assert.match(h, /^<li class="axisrow" aria-hidden="true">/, 'the axis comes first, once');
  assert.equal((h.match(/class="axisrow"/g) ?? []).length, 1);
  assert.match(h, /<span class="axnow">bây giờ<\/span>/);
  r.clickGroup('run');
  const f: string = r.els.list.innerHTML;
  assert.match(f, /data-grp="run" aria-expanded="false"/);
  assert.equal((f.match(/<li [^>]*data-id=/g) ?? []).length, 2, 'the folded group shows no rows');
  assert.match(f, /<li class="grpmini"><b>a &lt;b&gt;&amp;<\/b> 1 phút, /, 'its names on one line');
  assert.equal(runBoard(all, { collapsed: ['run'] }).els.list.innerHTML.includes('class="grpmini"'), true, 'the fold is kept');
  assert.doesNotMatch(h, /class="pb /, 'no badge before the session changed any code');
  const rb: string = runBoard([{ ...base, repos: ['ass-api', 'oam-consumer'] }], {}).els.list.innerHTML;
  assert.match(rb, /<span class="pb ph\d" title="Đã sửa code ở ass-api">AA<\/span><span class="pb ph\d" title="Đã sửa code ở oam-consumer">OC<\/span><span class="name">/, 'one badge per repository changed, latest first');
  assert.match(h, /<i class="h\d+ nw"/, 'active now: the last column carries the light');
  // a session that moves to another group flashes once
  const t = runBoard([{ ...base, status: 'busy' }], {});
  assert.doesNotMatch(t.els.list.innerHTML, /flash/, 'nothing flashes on the first read');
  t.send([{ ...base, status: 'waiting', waitingFor: 'permission prompt' }]);
  assert.match(t.els.list.innerHTML, /<li class="waiting conf flash"/);
  assert.match(t.html, /li\.flash\.flash > \.row \{ animation: flash/, 'the flash outranks the waiting pulse');
  assert.doesNotMatch(t.els.list.innerHTML, /\/>/, 'no self-closing tags: the browser reads them back differently and every redraw would rewrite the list');
  const unk = runBoard([{ ...base, status: 'unknown' }], {}).els.list.innerHTML as string;
  assert.doesNotMatch(unk, /class="grp g-dead"/, 'an unreadable session is not "ended"');
  const one: string = runBoard(all, { filter: 'waiting' }).els.list.innerHTML;
  assert.doesNotMatch(one, /class="grp /, 'a filter shows one group: no headings');
});

test('22. cute mode: on by default (a saved "off" stays off); a character per state leads the name line, before the badges; the choice is kept', () => {
  assert.match(runBoard(all, {}).els.list.innerHTML, /class="buddy/, 'on by default');
  const r = runBoard(all, { cute: false });
  assert.deepEqual(r.errors, []);
  assert.doesNotMatch(r.els.list.innerHTML, /class="buddy/);
  assert.equal(r.els.cute.checked, false);
  r.change('cute', 'on', true);
  const h: string = r.els.list.innerHTML;
  for (const [k, e] of [['waiting', '👋'], ['busy', '✍️'], ['bg', '🤖'], ['dead', '👋']]) assert.ok(h.includes('<span class="buddy b-' + k + '" aria-hidden="true">' + e), k);
  assert.match(h, /<span class="title"><span class="buddy b-/, 'first on the name line');
  assert.doesNotMatch(h, /<span class="lane cute"/, 'the chart keeps its full width');
  assert.equal(r.els.cute.checked, true);
  const idle = runBoard([{ ...base, status: 'idle', statusSince: Date.now() - 7200e3 }], { cute: true, seenInit: true, seen: { [base.sessionId]: Date.now() } }).els.list.innerHTML as string;
  assert.match(idle, /b-idle" aria-hidden="true">😴<i>z<\/i><i>z<\/i>/, 'kept from the saved state; idle snores');
});

test('23. cute mode with the bundled pictures: animated Noto images from the media folder; still emoji when motion is reduced; odd URIs ignored', () => {
  const m = 'https://file+.vscode-resource.vscode-cdn.net/ext/media/';
  const r = runBoard(all, { cute: true }, 1400, { media: m });
  assert.deepEqual(r.errors, []);
  assert.match(r.html, /img-src vscode-resource:;/, 'the CSP lets the webview load its own pictures, nothing else');
  const h: string = r.els.list.innerHTML;
  for (const k of ['waiting', 'busy', 'bg', 'dead']) assert.ok(h.includes('<img class="buddy pic b-' + k + '" src="https://file+.vscode-resource.vscode-cdn.net/ext/media/buddies/' + k + '.webp"'), k);
  assert.doesNotMatch(h, /<span class="buddy/);
  const still: string = runBoard(all, { cute: true }, 1400, { media: m, still: true }).els.list.innerHTML;
  assert.doesNotMatch(still, /<img/, 'reduced motion: no moving pictures');
  assert.match(still, /<span class="buddy b-busy"/);
  const odd = runBoard(all, { cute: true }, 1400, { media: 'x" onerror="y' });
  assert.equal(odd.html.includes('onerror'), false, 'media URI sanitised');
  assert.doesNotMatch(odd.els.list.innerHTML, /<img/);
});

test('10. English: every visible word switches, numbers in English style; the data can set the language', () => {
  const t = Date.now();
  const s = { ...base, status: 'waiting', waitingFor: 'permission prompt', statusSince: t - 60e3,
    recent: [{ who: 'you', text: 'ask' }, { who: 'claude', text: 'mid' }, { who: 'tool', text: 'Bash: ls' }, { who: 'claude', text: 'answer' }],
    lastReply: { who: 'claude', text: 'answer' } };
  const html = boardHtml('x', 'en');
  assert.match(html, /<html lang="en" data-theme="auto">/);
  const { els, errors } = runBoard([s], { open: [s.sessionId], info: [s.sessionId] });
  assert.deepEqual(errors, []);
  // runBoard renders with the default (vi); the data message's lang switches it:
  const en = runBoardLang([s], { open: [s.sessionId], info: [s.sessionId] }, 'en');
  const h: string = en.els.list.innerHTML;
  const r = runBoardLang([{ ...s, lastAction: 'Done.', lastActionReply: true }], {}, 'en').els.list.innerHTML as string;
  assert.match(r, /class="action">Reply: Done\./);
  for (const w of ['Waiting for you', 'permission to run a tool', 'Click to open the Claude tab', 'Hide session info', 'Tokens today', '5.6M tokens today', 'Show 2 steps Claude took', 'You'])
    assert.ok(h.includes(w), w);
  assert.doesNotMatch(h + en.els.summary.innerHTML, /[ạảấầẩẫậắằẳẵặẹẻẽếềểễệỉịọỏốồổỗộớờởỡợụủứừửữựỳỵỷỹđ]/i, 'no Vietnamese left');
  assert.match(en.els.summary.innerHTML, /1 session: <span class="waitsum">1 waiting for you<\/span>/);
  assert.equal(en.els.h1.textContent, 'Claude Code sessions');
  assert.equal(en.els['lang-en'].attrs['aria-pressed'], 'true');
  assert.match(els.list.innerHTML, /Chờ bạn duyệt/, 'Vietnamese by default');
});

function runBoardLang(sessions: unknown[], st: object, lang: string) {
  const html = boardHtml('vscode-resource:');
  const script = html.match(/<script nonce="[^"]+">([\s\S]*?)<\/script>/)![1];
  const els: Record<string, any> = {};
  const el = (id: string) =>
    (els[id] ??= { id, innerHTML: '', textContent: '', hidden: false, className: '', clientWidth: 1400, attrs: {} as Record<string, string>,
      addEventListener() {}, setAttribute(k: string, v: string) { this.attrs[k] = v; }, getBoundingClientRect: () => ({ left: 0 }), classList: { add() {}, remove() {} } });
  let onMessage: ((e: { data: unknown }) => void) | undefined;
  vm.runInNewContext(script, {
    acquireVsCodeApi: () => ({ getState: () => st, setState() {}, postMessage() {} }),
    document: { getElementById: el, addEventListener() {}, activeElement: null, querySelectorAll: () => [], documentElement: { setAttribute() {}, style: { setProperty() {} } } },
    window: { innerWidth: 1400, addEventListener: (t: string, f: any) => { if (t === 'message') onMessage = f; } },
    setInterval: () => 0, Date, Math, JSON, String, Set, Object, console,
  });
  onMessage!({ data: { type: 'data', now: Date.now(), lang, sessions } });
  return { els };
}

test('11. themes: a picker with every theme, the data sets it, the page carries data-theme', () => {
  const html = boardHtml('x', 'vi', 'forest');
  assert.match(html, /<html lang="vi" data-theme="forest">/);
  for (const t of ['fog', 'daylight', 'midnight', 'forest', 'dusk', 'graphite', 'ocean', 'ember', 'plum', 'contrast']) assert.match(html, new RegExp(`:root\\[data-theme="${t}"\\] \\{ color-scheme: (light|dark);`));
  assert.equal(boardHtml('x', 'vi', 'x" onload="y').includes('onload'), false, 'theme name sanitised');
  const r = runBoard([base], {});
  assert.match(r.els.theme.innerHTML, /<option value="auto" selected>Theo Cursor<\/option>/);
  assert.match(r.els.theme.innerHTML, /<option value="dusk">Hoàng hôn \(tối\)<\/option>/);
  assert.equal(r.vars['@data-theme'], 'auto');
});

test('13. a button being pressed is not redrawn under the pointer (one click is enough); the redraw follows the release', () => {
  const { els, errors, fire, send } = runBoard([base], {}, 600);
  assert.deepEqual(errors, []);
  assert.match(els.list.innerHTML, /a &lt;b&gt;&amp;/);
  fire('pointerdown');
  send([{ ...base, name: 'renamed' }]);
  assert.match(els.list.innerHTML, /a &lt;b&gt;&amp;/, 'held while pressed');
  assert.doesNotMatch(els.list.innerHTML, /renamed/);
  fire('pointerup');
  assert.match(els.list.innerHTML, /renamed/, 'drawn once released');
  fire('pointerdown');
  fire('pointercancel');
  send([{ ...base, name: 'again' }]);
  assert.match(els.list.innerHTML, /again/, 'a cancelled press does not keep holding');
});

test('24. tokens over today / 7 / 30 days sit under the summary; a note while they are counted', () => {
  const r = runBoard(all, {});
  assert.deepEqual(r.errors, []);
  assert.match(r.els.usage.innerHTML, /Đang tính token 7 và 30 ngày/, 'before the first count');
  assert.match(r.els.summary.innerHTML, /Hôm nay .* token/, 'the live sessions\' today in the meantime');
  r.raw({ usage: { today: 272.8e6, week: 3.42e9, month: 10.25e9, at: Date.now() } });
  const u: string = r.els.usage.innerHTML;
  assert.match(u, /<span class="ul">Hôm nay<\/span><span class="uv">272,8 tr<\/span>/);
  assert.match(u, /<span class="ul">7 ngày<\/span><span class="uv">3,42 tỷ<\/span>/);
  assert.match(u, /<span class="ul">30 ngày<\/span><span class="uv">10,3 tỷ<\/span>/);
  assert.doesNotMatch(r.els.summary.innerHTML, /Hôm nay/, 'today once, in the table');
  assert.match(r.els.infobtn.attrs.title, /30 ngày: 10,3 tỷ/, 'the hover shows them too');
});

test('25. on screen: the session being viewed gets a ring (no label next to its name), one shown elsewhere an eye; others nothing', () => {
  const r = runBoard([{ ...base, screen: 'focus' }, { ...base, sessionId: sid(2), screen: 'visible' }, { ...base, sessionId: sid(3) }], {});
  assert.deepEqual(r.errors, []);
  const h: string = r.els.list.innerHTML;
  assert.match(h, /<li class="busy scr-focus[^"]*" data-id="[^"]*1"/);
  assert.match(h, /<li class="busy scr-vis[^"]*" data-id="[^"]*2"/);
  assert.match(h, /<span class="scr v" title="Đang mở trên màn hình"/);
  assert.equal((h.match(/class="scr /g) || []).length, 1, 'only the eye: the viewed session has no label, the third nothing');
  assert.match(r.html, /li\.scr-focus\.scr-focus \{ outline/, 'the ring outranks the waiting outline');
  assert.match(r.html, /:not\(\.scr-focus\) > \.row \.main/, 'an idle session being viewed is not dimmed');
});

test('26. activity chart: off by default (no chart, no axis, the row keeps three columns); a tick turns it on and is kept', () => {
  const r = runBoard(all, {});
  assert.deepEqual(r.errors, []);
  assert.equal(r.els.chart.checked, false);
  assert.doesNotMatch(r.els.list.innerHTML, /class="lane"|class="axisrow"/);
  assert.match(r.els.list.innerHTML, /<button class="row nc"/);
  assert.match(r.html, /\.row\.nc \{ grid-template-columns: 4px minmax\(0, 1fr\) 190px; \}/);
  r.change('chart', 'on', true);
  assert.match(r.els.list.innerHTML, /<li class="axisrow"/);
  assert.match(r.els.list.innerHTML, /<span class="lane"><span class="rib">/);
  assert.doesNotMatch(r.els.list.innerHTML, /class="row nc/);
  assert.equal(r.els.chart.checked, true);
  assert.match(runBoard(all, { chart: true }).els.list.innerHTML, /class="axisrow"/, 'kept in the saved state');
});

test('27. close session: a button with the others for every live session (not ended ones); a click asks the extension', () => {
  const r = runBoard([{ ...base }, { ...base, sessionId: sid(2), status: 'dead' }], { open: [sid(1), sid(2)] });
  assert.deepEqual(r.errors, []);
  const h: string = r.els.list.innerHTML;
  const li = (id: string) => h.split('<li ').find((x) => x.includes(`data-id="${id}"`)) ?? '';
  assert.match(li(sid(1)), /<button class="b stop" data-act="closeSession" title="Đóng tab Claude của session này và dừng nó \(hội thoại vẫn còn\)">Đóng session<\/button><\/div>/);
  assert.doesNotMatch(li(sid(2)), /closeSession/, 'ended: nothing to close');
  r.clickAct(sid(1), { act: 'closeSession' });
  assert.equal(JSON.stringify(r.posted.filter((m) => m.type === 'closeSession')), JSON.stringify([{ type: 'closeSession', sessionId: sid(1) }]));
});

test('28. one column: an open chat is short (40% of the height, 220–420 px) and scrolls; two columns keep the full height', () => {
  const r = runBoard(all, {});
  assert.match(r.html, /\.chat \{[^}]*max-height: clamp\(220px, 40vh, 420px\); \}/);
  assert.match(r.html, /#app\.split \.detail \.chat \{ flex: 1; min-height: 0; max-height: none; \}/);
});

test('29. Telegram: a column next to popup and sound, off by default and locked until set up; setup and test buttons ask the extension', () => {
  const r = runBoard(all, {});
  assert.deepEqual(r.errors, []);
  assert.equal(r.els['evh-telegram'].textContent, 'Telegram');
  for (const id of ['ev-done-telegram', 'ev-waiting-telegram']) {
    assert.equal(r.els[id].checked, false, id);
    assert.equal(r.els[id].disabled, true, 'not set up: locked');
  }
  assert.equal(r.els['tg-st'].textContent, 'Telegram: chưa cài');
  assert.equal(r.els.tgset.textContent, 'Cài Telegram');
  assert.equal(r.els.tgtest.hidden, true);
  r.raw({ telegram: { ready: true }, events: { done: { popup: true, sound: true, telegram: false }, waiting: { popup: true, sound: true, telegram: true } } });
  assert.equal(r.els['ev-done-telegram'].disabled, false);
  assert.equal(r.els['ev-waiting-telegram'].checked, true);
  assert.equal(r.els['tg-st'].textContent, 'Telegram: đã cài');
  assert.equal(r.els.tgtest.hidden, false);
  r.change('ev-done-telegram', 'on', true);
  assert.equal(JSON.stringify(r.posted.filter((m) => m.type === 'event')), JSON.stringify([{ type: 'event', kind: 'done', ch: 'telegram', on: true }]));
  r.raw({ telegram: { ready: false }, events: { done: { popup: true, sound: true, telegram: true }, waiting: { popup: true, sound: true } } });
  assert.equal(r.els['ev-done-telegram'].disabled, false, 'a tick already made can still be removed');
  assert.equal(r.els['ev-waiting-telegram'].checked, false, 'no telegram key: off');
  assert.match(r.html, /\.evgrid \{ display: grid; grid-template-columns: 1fr auto auto auto;/);
  assert.equal(r.els.ntest.textContent, 'Thử thông báo');
  r.els.ntest.on.click();
  assert.equal(r.posted.filter((m) => m.type === 'notifyTest').length, 1, 'the test button asks the extension');
});

test('30. replies only: off by default; on, the chat drops the step counts, the steps button and tool lines but keeps what Claude wrote; the choice is kept', () => {
  const hist = [{ prompt: { who: 'you', text: 'câu cũ' }, reply: { who: 'claude', text: 'đáp cũ' }, steps: 7 }];
  const s = { ...base, history: hist, historyCount: 1 };
  const off = runBoard([s], { open: [base.sessionId] });
  assert.deepEqual(off.errors, []);
  assert.equal(off.els.replies.checked, false, 'off by default');
  assert.match(off.els.list.innerHTML, /7 bước/);
  assert.match(off.els.list.innerHTML, /Hiện 2 bước Claude đã làm/);
  off.change('replies', 'on', true);
  const all_: string = off.els.list.innerHTML;
  const h = all_.slice(all_.indexOf('<div class="chat"'));
  assert.ok(h.startsWith('<div class="chat"'), 'chat shown');
  assert.equal(off.els.replies.checked, true);
  assert.doesNotMatch(h, /\d+ bước|data-act="toggleSteps"|class="tool"|Bash: ls/, 'no steps, no button, no tool line');
  assert.match(h, /đáp cũ/, 'earlier reply kept');
  assert.match(h, /class="msg claude step"><div class="who">Claude<\/div><div class="txt"><p>giữa chừng/, 'text written along the way kept');
  assert.match(h, /class="msg claude current"><div class="who">Claude<\/div><div class="txt"><p>trả lời <b>x<\/b>/, 'last reply once, as before');
  assert.equal((h.match(/trả lời <b>x<\/b>/g) ?? []).length, 1, 'the last reply is not repeated as a step');
  // waiting for approval: a tool call came after the reply, so the reply is not the last turn — still shown once
  const wait = { ...base, status: 'waiting', recent: [{ who: 'you', text: 'q' }, { who: 'claude', text: 'Mình chạy test.', at: 5 }, { who: 'tool', text: 'Bash: npm test' }], lastReply: { who: 'claude', text: 'Mình chạy test.', at: 5 }, steps: 2 };
  const wAll = runBoard([wait], { open: [base.sessionId], replies: true }).els.list.innerHTML as string;
  const w = wAll.slice(wAll.indexOf('<div class="chat"'));
  assert.equal((w.match(/Mình chạy test\./g) ?? []).length, 1, 'reply not repeated when a tool call follows it');
  assert.doesNotMatch(w, /class="tool"/);
  // a long turn: the window lost older steps, and the page says so
  const long = { ...base, steps: 30 };
  const lAll = runBoard([long], { open: [base.sessionId], replies: true }).els.list.innerHTML as string;
  assert.match(lAll.slice(lAll.indexOf('<div class="chat"')), /Chữ ở các bước cũ hơn của lượt này đã bị lược/);
  assert.doesNotMatch(h, /bị lược/, 'no note when every step is in the window');
  const keptAll = runBoard([s], { open: [base.sessionId], replies: true, steps: [base.sessionId] }).els.list.innerHTML as string;
  const kept = keptAll.slice(keptAll.indexOf('<div class="chat"'));
  assert.doesNotMatch(kept, /class="tool"|data-act="toggleSteps"/, 'kept from the saved state, even with steps opened earlier');
});

test('31. rename button: on a running session and on an ended one with a transcript; posts renameSession', () => {
  const r = runBoard([base], { open: [base.sessionId] });
  const h = r.els.list.innerHTML as string;
  assert.match(h, /data-act="renameSession"[^>]*>Đổi tên</);
  r.clickAct(base.sessionId, { act: 'renameSession' });
  assert.deepEqual(r.posted.filter((m) => m.type === 'renameSession').map((m) => m.sessionId), [base.sessionId], 'the click asks the extension, for this session');
  const dead = runBoard([{ ...base, status: 'dead' }], { open: [base.sessionId] }).els.list.innerHTML as string;
  assert.match(dead, /data-act="renameSession"/, 'ended: renamed through its transcript');
  const none = runBoard([{ ...base, status: 'dead', transcriptPath: undefined }], { open: [base.sessionId] }).els.list.innerHTML as string;
  assert.doesNotMatch(none, /data-act="renameSession"/, 'ended without a transcript: nothing to write to');
});

test('32. right-click menu: each session row (list and two columns) carries its context for the editor menu, escaped; rename only where the button is', () => {
  const ctxOf = (h: string) => {
    const m = /data-vscode-context="([^"]*)"/.exec(h);
    assert.ok(m, 'context present');
    return JSON.parse(m![1].replace(/&quot;/g, '"').replace(/&amp;/g, '&'));
  };
  const list = runBoard([base], {}).els.list.innerHTML as string;
  assert.deepEqual(ctxOf(list), { webviewSection: 'session', sessionId: base.sessionId, canRename: true, canMarkUnread: false }, 'no editor-menu block on the row: its chat keeps Copy');
  const hdr = /<button class="row[^>]*data-vscode-context="([^"]*)"/.exec(list);
  assert.ok(hdr && JSON.parse(hdr[1].replace(/&quot;/g, '"')).preventDefaultContextMenuItems === true, 'the row header alone drops Cut / Copy / Paste');
  const opened = runBoard([base], { open: [base.sessionId] }).els.list.innerHTML as string;
  const chat = opened.slice(opened.indexOf('<div class="more detail">'));
  assert.doesNotMatch(chat, /preventDefaultContextMenuItems/, 'nothing over the chat text blocks Copy');
  assert.match(list, /<li class="[^"]*" data-id="[^"]+" data-vscode-context="[^"]+">/, 'well-formed attributes');
  const none = runBoard([{ ...base, status: 'dead', transcriptPath: undefined }], {}).els.list.innerHTML as string;
  assert.equal(ctxOf(none).canRename, false);
  const split = runBoard([base], { layout: 'split', selected: base.sessionId });
  assert.equal(ctxOf(split.els.detail.innerHTML as string).sessionId, base.sessionId, 'the detail pane too');
});

test('33. mark as unseen (right-click): a seen idle session goes back to "just finished"; offered only where it changes something', () => {
  const idle = { ...base, status: 'idle', statusSince: Date.now() - 60e3, background: undefined };
  const r = runBoard([idle], {});
  const ctx = () => JSON.parse(/<li[^>]*data-vscode-context="([^"]*)"/.exec(r.els.list.innerHTML)![1].replace(/&quot;/g, '"'));
  assert.doesNotMatch(r.els.list.innerHTML, /markSeen/, 'already idle at the first read: seen');
  assert.equal(ctx().canMarkUnread, true);
  r.msg({ type: 'markUnread', sessionId: 'someone-else' });
  assert.doesNotMatch(r.els.list.innerHTML, /markSeen/, 'another id: nothing');
  r.msg({ type: 'markUnread', sessionId: idle.sessionId });
  assert.match(r.els.list.innerHTML, /class="idle done[^"]*"/, 'back to just finished');
  assert.equal(r.saved().seen[idle.sessionId], 0, 'kept in the saved state (survives a page reload)');
  const again = runBoard([idle], r.saved());
  assert.match(again.els.list.innerHTML, /data-act="markSeen"/, 'a page restored from that state still shows it unseen');
  assert.match(r.els.list.innerHTML, /data-act="markSeen"/, 'with its Mark as seen button');
  assert.equal(ctx().canMarkUnread, false, 'already unseen: not offered');
  r.clickAct(idle.sessionId, { act: 'markSeen' });
  assert.equal(ctx().canMarkUnread, true, 'seen again: offered again');
  for (const other of [{ ...base, status: 'busy' }, { ...idle, background: { shells: 1, agents: [] } }, { ...base, status: 'dead' }, { ...idle, statusSince: 0 }]) {
    const o = runBoard([other], {});
    const ctxO = JSON.parse(/<li[^>]*data-vscode-context="([^"]*)"/.exec(o.els.list.innerHTML)![1].replace(/&quot;/g, '"'));
    assert.equal(ctxO.canMarkUnread, false, 'not offered: ' + JSON.stringify([(other as any).status, (other as any).background, (other as any).statusSince]));
    const before = o.saved();
    o.msg({ type: 'markUnread', sessionId: other.sessionId });
    assert.equal(o.saved(), before, 'a stale menu click changes nothing (not saved)');
    assert.doesNotMatch(o.els.list.innerHTML, /data-act="markSeen"/, 'busy, background work, ended or no idle time: unchanged');
  }
});
