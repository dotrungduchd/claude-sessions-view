// Loads the app module and swaps in newly installed code while the window runs.
//
// `cursor --install-extension … --force` with the same version rewrites the files
// in the same extension folder, but the editor keeps running the code it loaded.
// HotModule polls the compiled files there; once they changed and then stayed the
// same for one more poll (the install finished writing), it drops them from
// require's cache, loads them again and hands over to the new app. No vscode
// import here, so it is unit-tested with plain modules.

import * as crypto from 'crypto';
import * as fs from 'fs';
import * as path from 'path';

/**
 * State kept by the shell for the app across code swaps: this file is never reloaded. The editor's secret store
 * (handed over by extension.ts: the app has no ExtensionContext) and values read from it. Kept in this module,
 * not on globalThis, which every extension in the host shares.
 */
export const shell: { secrets?: { get(k: string): Thenable<string | undefined>; store(k: string, v: string): Thenable<void>; delete(k: string): Thenable<void>; onDidChange: (f: (e: { key: string }) => void) => { dispose(): void } }; cache: Record<string, string | undefined> } = { cache: {} };

export interface Disposable {
  dispose(): void;
}

/** What the shell needs from an app module and from the app it starts. */
export interface AppLike<P, C> extends Disposable {
  detachPanel(): P | undefined;
  revive(panel: P): void;
  carry(): C;
}
export interface AppModule<A> {
  start(carried?: unknown): A;
}

/**
 * Starts the new app and hands the old one's tab and state to it. Once the new
 * app runs it is returned whatever the old code does next, so exactly one app is
 * ever left running; if the new app cannot start, the old one keeps running.
 */
export function handOver<P, C, A extends AppLike<P, C>>(mod: AppModule<A>, old: A | undefined, log: (m: string, e: unknown) => void = logError): A {
  let carried: C | undefined;
  try {
    carried = old?.carry();
  } catch (e) {
    log('old app gave no state', e);
  }
  const app = mod.start(carried); // throws: the caller keeps `old`
  if (!old) return app;
  let panel: P | undefined;
  try {
    panel = old.detachPanel();
  } catch (e) {
    log('old app did not release its tab', e);
  }
  try {
    old.dispose();
  } catch (e) {
    log('old app did not stop cleanly', e);
  }
  if (panel !== undefined) {
    try {
      app.revive(panel); // same tab, new page
    } catch (e) {
      log('new app could not take the tab', e);
    }
  }
  return app;
}

const logError = (m: string, e: unknown) => console.error('[claude-sessions] ' + m, e);

export class HotModule<M, A extends Disposable> {
  app: A | undefined;
  private last = '';
  private pending = '';

  /**
   * @param dir   folder of the compiled modules (out/src)
   * @param entry the app module's file in `dir`
   * @param keep  files in `dir` that are never reloaded (the shell itself)
   * @param swap  starts the app from a loaded module; `old` is the running app (undefined on boot)
   */
  constructor(
    private readonly dir: string,
    private readonly entry: string,
    private readonly keep: string[],
    private readonly swap: (mod: M, old: A | undefined) => A,
  ) {}

  /**
   * Name, size and mtime of every reloadable .js file: changes whenever an
   * install rewrites them. With `kept`, the content of the files never reloaded
   * (an install rewrites those too, so only a content change counts).
   */
  stamp(kept = false): string {
    try {
      return fs
        .readdirSync(this.dir)
        .filter((n) => n.endsWith('.js') && this.keep.includes(n) === kept)
        .sort()
        .map((n) => {
          const p = path.join(this.dir, n);
          if (kept) return n + ':' + crypto.createHash('sha1').update(fs.readFileSync(p)).digest('hex');
          const st = fs.statSync(p);
          return `${n}:${st.size}:${st.mtimeMs}`;
        })
        .join('|');
    } catch {
      return ''; // folder being replaced: try again next poll
    }
  }

  /** Loads and starts the app. A failure is logged, not thrown: polling goes on and a fixed install loads later. */
  boot(): A | undefined {
    this.last = this.stamp();
    try {
      this.app = this.swap(require(path.join(this.dir, this.entry)) as M, undefined);
    } catch (e) {
      logError('app failed to start, waiting for a fixed install', e);
    }
    return this.app;
  }

  /** One poll. True when new code was loaded and is now running. */
  check(): boolean {
    const s = this.stamp();
    if (!s || s === this.last) {
      this.pending = '';
      return false;
    }
    if (s !== this.pending) {
      this.pending = s; // changed: wait one more poll until the install has stopped writing
      return false;
    }
    this.pending = '';
    this.last = s; // a broken build is not retried until the files change again
    let mod: M;
    try {
      this.clearCache();
      mod = require(path.join(this.dir, this.entry)) as M;
    } catch (e) {
      console.error('[claude-sessions] new code failed to load, keeping the running one', e);
      return false;
    }
    try {
      this.app = this.swap(mod, this.app);
      return true;
    } catch (e) {
      console.error('[claude-sessions] new code failed to start, keeping the running one', e);
      return false;
    }
  }

  private clearCache(): void {
    // require keys its cache by the real path (a symlinked folder would never match)
    let real = path.resolve(this.dir);
    try {
      real = fs.realpathSync(real);
    } catch {
      // gone: nothing cached under it can be matched anyway
    }
    const root = real + path.sep;
    const drop = (k: string) => k.startsWith(root) && !this.keep.includes(path.basename(k)) && !k.slice(root.length).includes(path.sep);
    for (const k of Object.keys(require.cache)) if (drop(k)) delete require.cache[k];
    // require() links each loaded module to this one; unlink the old ones so they can be freed.
    module.children = module.children.filter((c) => !drop(c.id));
  }
}
