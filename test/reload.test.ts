import { after, test } from 'node:test';
import * as assert from 'node:assert/strict';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { handOver, HotModule } from '../src/reload';

interface App { v: string; dep: string; shell: string; disposed: boolean; dispose(): void }
type Mod = { start(): App };

const dirs: string[] = [];
after(() => dirs.forEach((d) => fs.rmSync(d, { recursive: true, force: true })));

function setup() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'csv-reload-'));
  dirs.push(dir);
  let t = Date.now() / 1000 - 100;
  const write = (name: string, body: string) => {
    const p = path.join(dir, name);
    fs.writeFileSync(p, body);
    fs.utimesSync(p, ++t, t); // a distinct mtime per write, whatever the clock resolution
  };
  const app = (v: string) =>
    `const dep = require('./dep.js'); const shell = require('./shell.js');
     exports.start = () => ({ v: ${JSON.stringify(v)}, dep: dep.name, shell: shell.name, disposed: false, dispose() { this.disposed = true; } });`;
  write('dep.js', `exports.name = 'dep1';`);
  write('shell.js', `exports.name = 'shell1';`);
  write('app.js', app('v1'));
  const swaps: Array<[string, string | undefined]> = [];
  const hot = new HotModule<Mod, App>(dir, 'app.js', ['shell.js'], (mod, old) => {
    const a = mod.start();
    swaps.push([a.v, old?.v]);
    old?.dispose();
    return a;
  });
  return { dir, write, app, hot, swaps };
}

test('1. boot loads the app; unchanged files load nothing', () => {
  const { hot, swaps } = setup();
  const a = hot.boot()!;
  assert.equal(a.v, 'v1');
  assert.equal(hot.check(), false);
  assert.equal(hot.check(), false);
  assert.deepEqual(swaps, [['v1', undefined]]);
});

test('2. new code: loaded after the files stay the same for one more poll; the old app is handed over and disposed', () => {
  const { hot, write, app, swaps } = setup();
  const first = hot.boot()!;
  write('app.js', app('v2'));
  assert.equal(hot.check(), false, 'just changed: wait (the install may still be writing)');
  assert.equal(hot.check(), true);
  assert.equal(hot.app!.v, 'v2');
  assert.equal(first.disposed, true);
  assert.deepEqual(swaps.at(-1), ['v2', 'v1']);
  assert.equal(hot.check(), false, 'nothing more to load');
});

test('3. a changed dependency is reloaded too; the kept shell module is not', () => {
  const { hot, write, app } = setup();
  hot.boot();
  write('dep.js', `exports.name = 'dep2';`);
  write('shell.js', `exports.name = 'shell2';`);
  write('app.js', app('v2'));
  hot.check();
  assert.equal(hot.check(), true);
  assert.equal(hot.app!.dep, 'dep2');
  assert.equal(hot.app!.shell, 'shell1', 'shell stays the loaded one');
});

test('4. files still changing at each poll: wait until they settle', () => {
  const { hot, write, app } = setup();
  hot.boot();
  write('app.js', app('v2'));
  assert.equal(hot.check(), false);
  write('dep.js', `exports.name = 'dep3';`);
  assert.equal(hot.check(), false, 'changed again since the last poll');
  assert.equal(hot.check(), true);
  assert.equal(hot.app!.dep, 'dep3');
});

test('5. broken new code keeps the running app, is not retried, and a fixed build loads', () => {
  const { hot, write, app } = setup();
  const first = hot.boot()!;
  write('app.js', 'this is not javascript (');
  hot.check();
  assert.equal(hot.check(), false);
  assert.equal(hot.app, first);
  assert.equal(first.disposed, false, 'still running');
  assert.equal(hot.check(), false, 'same broken files: not retried');
  write('app.js', `exports.start = () => { throw new Error('boom'); };`);
  hot.check();
  assert.equal(hot.check(), false, 'fails to start: still the old app');
  assert.equal(hot.app, first);
  write('app.js', app('v3'));
  hot.check();
  assert.equal(hot.check(), true);
  assert.equal(hot.app!.v, 'v3');
});

test('6. folder briefly gone during an install: no swap until the files are back', () => {
  const { dir, hot, write, app } = setup();
  hot.boot();
  fs.rmSync(dir, { recursive: true, force: true });
  assert.equal(hot.check(), false);
  assert.equal(hot.check(), false);
  fs.mkdirSync(dir);
  write('dep.js', `exports.name = 'dep1';`);
  write('shell.js', `exports.name = 'shell1';`);
  write('app.js', app('v4'));
  hot.check();
  assert.equal(hot.check(), true);
  assert.equal(hot.app!.v, 'v4');
});

test('7. boot failure is logged, not thrown; a fixed install then starts the app', () => {
  const { hot, write, app } = setup();
  write('app.js', 'broken (');
  assert.equal(hot.boot(), undefined);
  write('app.js', app('v5'));
  hot.check();
  assert.equal(hot.check(), true);
  assert.equal(hot.app!.v, 'v5');
});

test('8. kept (shell) files: compared by content, so a rewrite with the same bytes is no change', () => {
  const { hot, write } = setup();
  const before = hot.stamp(true);
  write('shell.js', `exports.name = 'shell1';`); // same bytes, new mtime (what every install does)
  assert.equal(hot.stamp(true), before);
  write('shell.js', `exports.name = 'shell2';`);
  assert.notEqual(hot.stamp(true), before);
});

// handOver: exactly one app left running, whatever fails.
interface P { id: string }
function fakeApp(name: string, opts: { failDetach?: boolean; failDispose?: boolean; failRevive?: boolean; panel?: P } = {}) {
  const a = {
    name, disposed: false, panel: opts.panel as P | undefined, carried: undefined as unknown,
    detachPanel() { if (opts.failDetach) throw new Error('detach'); const p = a.panel; a.panel = undefined; return p; },
    revive(p: P) { if (opts.failRevive) throw new Error('revive'); a.panel = p; },
    carry() { return { prev: name + '-state' }; },
    dispose() { a.disposed = true; if (opts.failDispose) throw new Error('dispose'); },
  };
  return a;
}
const quiet = () => {};

test('9. hand-over: the new app gets the tab and the state; the old one is disposed', () => {
  const old = fakeApp('old', { panel: { id: 'tab' } });
  const mod = { start: (c?: unknown) => Object.assign(fakeApp('new'), { carried: c }) };
  const a = handOver(mod, old, quiet);
  assert.equal(a.name, 'new');
  assert.deepEqual(a.carried, { prev: 'old-state' });
  assert.deepEqual(a.panel, { id: 'tab' });
  assert.equal(old.disposed, true);
});

test('10. hand-over: old code failing to let go still leaves only the new app; new app failing to start keeps the old', () => {
  for (const o of [{ failDetach: true }, { failDispose: true }]) {
    const old = fakeApp('old', { ...o, panel: { id: 'tab' } });
    const a = handOver({ start: () => fakeApp('new') }, old, quiet);
    assert.equal(a.name, 'new', JSON.stringify(o));
    assert.equal(old.disposed, true, 'old stopped: ' + JSON.stringify(o));
  }
  const old2 = fakeApp('old', { panel: { id: 'tab' } });
  const b = handOver({ start: () => fakeApp('new', { failRevive: true }) }, old2, quiet);
  assert.equal(b.name, 'new', 'tab not taken over, but the new app is the one running');
  assert.equal(old2.disposed, true);
  const old3 = fakeApp('old', { panel: { id: 'tab' } });
  assert.throws(() => handOver({ start: () => { throw new Error('boom'); } }, old3, quiet));
  assert.equal(old3.disposed, false, 'new code did not start: old keeps running');
  assert.deepEqual(old3.panel, { id: 'tab' }, 'and keeps its tab');
});
