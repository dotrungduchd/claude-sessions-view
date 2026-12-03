// When to tell the person about a session, and making sure only one Cursor
// window tells them (every window runs this extension and sees the same files).

import * as crypto from 'crypto';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { SessionView } from './sessions';

/** A turn shorter than this ends without a notification (quick replies are not news). */
export const MIN_BUSY_MS = 30_000;

export interface Snap {
  status: SessionView['status'];
  statusSince?: number;
  /** When the current turn began: kept through busy and waiting (an approval prompt does not start a new turn). */
  turnStart?: number;
  waiting: boolean;
  waitingSince?: number;
  background: boolean;
}

export interface NotifyEvent {
  kind: 'done' | 'waiting';
  session: SessionView;
  /** Same in every window for the same event: used to notify once. */
  key: string;
}

const inTurn = (st: SessionView['status']) => st === 'busy' || st === 'waiting';

export function snap(v: SessionView, prev?: Snap): Snap {
  const turnStart = inTurn(v.status) ? (prev && inTurn(prev.status) ? prev.turnStart ?? prev.statusSince : v.statusSince) : undefined;
  return {
    status: v.status,
    statusSince: v.statusSince,
    turnStart,
    waiting: !!v.maybeWaiting,
    waitingSince: v.maybeWaiting?.since,
    background: !!v.background,
  };
}

/**
 * Events between two reads. A session is "done" when its turn ended after at
 * least MIN_BUSY_MS and no background work is left — or, when it ended with
 * background work, once that work ends. Sessions not in `prev` (first read,
 * new session) produce nothing.
 */
export function diffEvents(prev: Map<string, Snap>, views: SessionView[], now: number): NotifyEvent[] {
  const out: NotifyEvent[] = [];
  for (const v of views) {
    const p = prev.get(v.sessionId);
    if (!p || v.status === 'dead') continue;
    if (v.maybeWaiting && (!p.waiting || p.waitingSince !== v.maybeWaiting.since)) {
      out.push({ kind: 'waiting', session: v, key: `${v.sessionId}:waiting:${v.maybeWaiting.since}` });
    }
    // busy -> idle ends a turn. waiting -> idle is the person answering the prompt
    // (or refusing it): they just acted, so no "done".
    const endedTurn = p.status === 'busy' && v.status === 'idle';
    const start = p.turnStart ?? p.statusSince;
    const longTurn = start !== undefined && (v.statusSince ?? now) - start >= MIN_BUSY_MS;
    const bgEnded = p.status === 'idle' && v.status === 'idle' && p.background && !v.background;
    if (!v.background && ((endedTurn && longTurn) || bgEnded)) {
      out.push({ kind: 'done', session: v, key: `${v.sessionId}:done:${v.statusSince ?? ''}${bgEnded ? ':bg' : ''}` });
    }
  }
  return out;
}

const CLAIM_DIR = path.join(os.tmpdir(), 'claude-sessions-view-notify');

/** True for exactly one caller (one window) per key: an exclusive file create. */
export function claimOnce(key: string, dir = CLAIM_DIR): boolean {
  try {
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, crypto.createHash('sha1').update(key).digest('hex')), '', { flag: 'wx' });
    return true;
  } catch {
    return false; // EEXIST: another window took it (or the dir is unusable: stay quiet)
  }
}

/** Removes claims older than a day. */
export function pruneClaims(now = Date.now(), dir = CLAIM_DIR): void {
  try {
    for (const n of fs.readdirSync(dir)) {
      const p = path.join(dir, n);
      if (now - fs.statSync(p).mtimeMs > 24 * 3600e3) fs.rmSync(p, { force: true });
    }
  } catch {
    // nothing to prune
  }
}

/** What is read aloud for an event: two or three English words, the same whatever the board language. */
export function speechText(kind: NotifyEvent['kind']): string {
  return kind === 'waiting' ? 'Work needs you.' : 'Work done.';
}
