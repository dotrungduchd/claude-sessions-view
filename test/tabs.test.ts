import { test } from 'node:test';
import * as assert from 'node:assert/strict';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { stillSameProcess } from '../src/sessions';
import { CLOSE_TTL_MS, HEARTBEAT_MS, placeSessions, privateDir, readWindows, requestClose, renameRoute, requestRename, tabsOf, tabTitle, takeCloseRequests, takeRenameRequests, WindowTabs, writePrivate } from '../src/tabs';

const S = [
  { sessionId: 'a', name: 'review prod watch', cwd: '/w/ass-api' },
  { sessionId: 'b', name: 'administrative unit service review', cwd: '/w/ass-api' },
  { sessionId: 'c', name: 'sound toggle', cwd: '/w/csv' },
  { sessionId: 'd', name: 'daily job', cwd: '/w/ass-api' },
  { sessionId: 'e', name: 'daily job', cwd: '/w/ass-api' }, // same name, same folder: ambiguous
  { sessionId: 'f', name: 'sound toggle', cwd: '/w/other' }, // same name, another window's folder
  { sessionId: 'g', name: 'review prod watch', cwd: '/w/ass-api', status: 'dead' }, // ended: has no tab
  { sessionId: 'h', name: 'review prod watch', cwd: '/w/ass-api', entrypoint: 'sdk-cli' }, // a job: has no tab
];
const win = (pid: number, folders: string[], tabs: WindowTabs['tabs'], focusLabel?: string, focusAt?: number): WindowTabs => ({ pid, at: Date.now(), folders, tabs, focusLabel, focusAt });

test('1. tab titles follow the Claude extension: over 25 characters, 24 + "…"', () => {
  assert.equal(tabTitle('review prod watch'), 'review prod watch');
  assert.equal(tabTitle('administrative unit service review'), 'administrative unit serv…');
  assert.equal(tabTitle('x'.repeat(25)), 'x'.repeat(25));
  assert.equal(tabTitle(''), 'Claude Code');
});

test('2. on screen: shown tabs are visible, the tab focused last (still shown) is focus; hidden tabs, other folders and ambiguous names are not marked', () => {
  const A = win(1, ['/w/ass-api'], [
    { label: 'review prod watch', visible: true },
    { label: 'administrative unit serv…', visible: false },
    { label: 'daily job', visible: true },
  ], 'review prod watch', 100);
  const B = win(2, ['/w/csv'], [{ label: 'sound toggle  ', visible: true }], 'sound toggle  ', 200); // padded duplicate title
  let m = placeSessions(S, [A, B]);
  assert.equal(m.get('c'), 'focus', 'focused last, across windows; padding ignored; f is in another folder');
  assert.equal(m.get('a'), 'visible', 'the ended session and the job of the same name have no tab');
  assert.equal(m.get('b'), undefined, 'hidden behind another tab');
  assert.equal(m.get('d'), undefined, 'two sessions give that title in this window: no guess');
  assert.equal(m.get('f'), undefined);
  // B's focused tab is no longer shown: the focus mark goes, A's earlier focus does not come back as focus
  B.tabs[0].visible = false;
  m = placeSessions(S, [A, B]);
  assert.equal(m.get('c'), undefined);
  assert.equal(m.get('a'), 'visible');
});

test('3. matching: an exact folder hit wins over one inside it (parent and child windows); paths compared normalised', () => {
  const S2 = [
    { sessionId: 'root', name: 'fix tests', cwd: '/Users/X/gitlab', entrypoint: 'claude-vscode' },
    { sessionId: 'child', name: 'fix tests', cwd: '/Users/X/gitlab/ass-api', entrypoint: 'claude-vscode' },
  ];
  const norm = (p: string) => p.toLowerCase();
  const root = win(1, ['/users/x/gitlab'], [{ label: 'fix tests', visible: true }]);
  assert.equal(placeSessions(S2, [root], norm).get('root'), 'visible', 'the root window: its own session, not the child folder one');
  assert.equal(placeSessions(S2, [root], norm).get('child'), undefined);
  const child = win(2, ['/users/x/gitlab/ass-api'], [{ label: 'fix tests ', visible: true }], 'fix tests', 5);
  assert.equal(placeSessions(S2, [child], norm).get('child'), 'focus', 'padding changed after the focus was recorded');
});

test('4. windows: files of closed or silent windows are removed, broken ones skipped; written for this user only, never through a link', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'csv-tabs-'));
  fs.writeFileSync(path.join(dir, 'tabs-44.json'), JSON.stringify({ ...win(44, ['/w'], []), at: Date.now() - 4 * HEARTBEAT_MS })); // alive pid, no heartbeat: pid reused
  fs.writeFileSync(path.join(dir, 'tabs-11.json'), JSON.stringify(win(11, ['/w'], [])));
  fs.writeFileSync(path.join(dir, 'tabs-22.json'), JSON.stringify(win(22, ['/w'], [])));
  fs.writeFileSync(path.join(dir, 'tabs-33.json'), '{broken');
  fs.writeFileSync(path.join(dir, 'other.json'), '{}');
  const ws = readWindows(dir, (pid) => pid === 11 || pid === 44);
  assert.deepEqual(ws.map((w) => w.pid), [11]);
  assert.equal(fs.existsSync(path.join(dir, 'tabs-22.json')), false, 'closed window cleaned up');
  assert.equal(fs.existsSync(path.join(dir, 'tabs-44.json')), false, 'a window that stopped writing is gone, even if its pid lives on');
  fs.rmSync(dir, { recursive: true, force: true });
  // inside the private folder: owner checked, mode 600, a planted link at the target is replaced, not followed
  const pd = path.join(privateDir(), 'test-' + process.pid);
  const victim = path.join(os.tmpdir(), 'csv-victim-' + process.pid);
  fs.writeFileSync(victim, 'keep');
  fs.mkdirSync(pd, { recursive: true, mode: 0o700 });
  const f = path.join(pd, 'w.json');
  fs.symlinkSync(victim, f);
  writePrivate(f, 'x');
  assert.equal(fs.readFileSync(victim, 'utf8'), 'keep');
  assert.equal(fs.lstatSync(f).isFile(), true);
  assert.equal(fs.statSync(f).mode & 0o077, 0);
  fs.rmSync(pd, { recursive: true, force: true });
  fs.rmSync(victim, { force: true });
});

test('5. close: a session\'s tabs are found in every window, shown or hidden, by exact title; ambiguous and ended sessions have none', () => {
  const A = win(11, ['/w/ass-api'], [
    { label: 'review prod watch', visible: false },
    { label: 'daily job', visible: true },
  ]);
  const B = win(12, ['/w/ass-api'], [{ label: 'review prod watch ', visible: true }]); // padded duplicate title
  assert.deepEqual(tabsOf('a', S, [A, B]), [{ pid: 11, label: 'review prod watch' }, { pid: 12, label: 'review prod watch ' }]);
  assert.deepEqual(tabsOf('d', S, [A, B]), []); // two sessions named "daily job": no guess
  assert.deepEqual(tabsOf('g', S, [A, B]), []); // ended
  // an ended session's tab left open under the same title (padded) next to the live one: neither is closed
  const C = win(13, ['/w/ass-api'], [{ label: 'review prod watch', visible: true }, { label: 'review prod watch ', visible: false }]);
  assert.deepEqual(tabsOf('a', S, [C]), []);
});

test('7. before a signal: only the same process, by a fresh ps; no start time or a failing ps refuses', () => {
  const procStart = '2026-12-05 03:00:00';
  const at = (local: string) => () => local;
  const f = { pid: process.pid, sessionId: 'a', procStart } as any;
  const same = new Date(Date.parse(procStart + ' UTC')).toString().slice(0, 24); // ps prints local time
  assert.equal(stillSameProcess(f, at(same)), true);
  assert.equal(stillSameProcess(f, at('Mon Jan  1 00:00:00 2024')), false, 'pid reused by another process');
  assert.equal(stillSameProcess({ ...f, procStart: undefined }, at(same)), false, 'no start time: never signalled');
  assert.equal(stillSameProcess(f, () => { throw new Error('ps failed'); }), false, 'ps failed: never signalled');
  assert.equal(stillSameProcess({ ...f, pid: 2 ** 22 + 12345 }, at(same)), false, 'gone');
});

test('6. close requests: only the addressed window takes them, once; old or broken ones are dropped', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'csv-close-'));
  try {
    const now = Date.now();
    requestClose(21, 'review prod watch', dir, now);
    requestClose(22, 'sound toggle', dir, now);
    requestClose(21, 'old one', dir, now - CLOSE_TTL_MS - 1);
    fs.writeFileSync(path.join(dir, 'close-21-ab.json'), '{broken');
    assert.deepEqual(takeCloseRequests(21, dir, now), ['review prod watch']);
    assert.deepEqual(takeCloseRequests(21, dir, now), []); // read once
    assert.deepEqual(takeCloseRequests(22, dir, now), ['sound toggle']);
    assert.deepEqual(fs.readdirSync(dir).filter((n) => n.startsWith('close-21-')), [], 'taken, old and broken ones are all removed');
    fs.symlinkSync(path.join(dir, 'nowhere'), path.join(dir, 'close-21-cd.json'));
    assert.deepEqual(takeCloseRequests(21, dir, now), [], 'a link is never read');
    requestClose(23, 'never taken', dir, now); // its window is gone
    const old = path.join(dir, fs.readdirSync(dir).find((n) => n.startsWith('close-23-'))!);
    const t = (now - 3 * CLOSE_TTL_MS) / 1000;
    fs.utimesSync(old, t, t);
    readWindows(dir, () => true, now);
    assert.equal(fs.existsSync(old), false);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('8. rename requests: only the addressed window takes them, once, with the session and its tab title; never mixed with close requests', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'csv-rename-'));
  try {
    const now = Date.now();
    requestRename(31, 'sid-a', 'review prod watch', dir, now);
    requestRename(31, 'sid-old', 'old', dir, now - CLOSE_TTL_MS - 1);
    requestClose(31, 'a close', dir, now);
    fs.writeFileSync(path.join(dir, 'rename-31-ab.json'), JSON.stringify({ sessionId: 'x', at: now })); // no label: dropped
    assert.deepEqual(takeRenameRequests(32, dir, now), [], 'another window takes nothing');
    assert.deepEqual(takeRenameRequests(31, dir, now), [{ sessionId: 'sid-a', label: 'review prod watch' }]);
    assert.deepEqual(takeRenameRequests(31, dir, now), [], 'read once');
    assert.deepEqual(takeCloseRequests(31, dir, now), ['a close'], 'the close request is still there');
    requestRename(33, 'sid-b', 'never taken', dir, now);
    const old = path.join(dir, fs.readdirSync(dir).find((n) => n.startsWith('rename-33-'))!);
    const t = (now - 3 * CLOSE_TTL_MS) / 1000;
    fs.utimesSync(old, t, t);
    readWindows(dir, () => true, now);
    assert.equal(fs.existsSync(old), false, 'a stale rename request is cleaned like a close request');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('9. rename route: ended only when no process answers now; a tab here or elsewhere; an editor session without a told-apart tab is unclear, not a terminal', () => {
  assert.equal(renameRoute(false, 'claude-vscode', [{ pid: 7 }], 7), 'ended');
  assert.equal(renameRoute(true, 'claude-vscode', [{ pid: 9 }, { pid: 7 }], 7), 'here');
  assert.equal(renameRoute(true, 'claude-vscode', [{ pid: 9 }], 7), 'there');
  assert.equal(renameRoute(true, 'claude-vscode', [], 7), 'unclear');
  assert.equal(renameRoute(true, 'cli', [], 7), 'terminal');
  assert.equal(renameRoute(true, undefined, [], 7), 'unclear', 'no entrypoint: an older editor session');
  assert.equal(renameRoute(true, 'claude-vscode', [], 7, true), 'stale', 'running but the last read said ended');
  assert.equal(renameRoute(false, 'claude-vscode', [], 7, true), 'ended');
});
