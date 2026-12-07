// Telegram messages for the board's events, the only network call of the extension (and only when the person
// set it up and ticked it). The message carries the session's name, project and state, never what Claude wrote.
// A proxy (http, https or socks5) can carry it where api.telegram.org is blocked; no dependency, plain node.
// No vscode import: the tests use it too.
import * as net from 'net';
import * as tls from 'tls';

export interface TgTarget {
  host: string;
  port: number;
  /** false only in tests (a plain local server). */
  tls: boolean;
}
export const TELEGRAM: TgTarget = { host: 'api.telegram.org', port: 443, tls: true };

/** A bot token as BotFather gives it. */
export const okToken = (t: string) => /^\d{5,}:[A-Za-z0-9_-]{30,}$/.test(t);
/** A chat id (user, group: negative) or a public channel name. */
export const okChat = (c: string) => /^-?\d{3,}$|^@[A-Za-z0-9_]{5,}$/.test(c);
const PROXY_PORT: Record<string, number> = { 'http:': 80, 'https:': 443, 'socks5:': 1080, 'socks5h:': 1080 };

interface Proxy { scheme: string; host: string; port: number; user: string; pass: string }
/** The proxy URL taken apart; throws when it cannot be used. */
export function parseProxy(p: string): Proxy {
  const u = new URL(p);
  if (!(u.protocol in PROXY_PORT) || !u.hostname || (u.pathname && u.pathname !== '/') || u.search || u.hash) throw new Error('bad proxy');
  const user = decodeURIComponent(u.username), pass = decodeURIComponent(u.password); // throws on a broken %xx
  if (Buffer.byteLength(user) > 255 || Buffer.byteLength(pass) > 255) throw new Error('bad proxy');
  // URL drops a port equal to the scheme's default (https://h:443 has port ""); an IPv6 host keeps its brackets
  return { scheme: u.protocol, host: u.hostname.replace(/^\[(.*)\]$/, '$1'), port: Number(u.port) || PROXY_PORT[u.protocol], user, pass };
}

/** Empty (direct), or http(s):// / socks5(h):// with a host (the port defaults by scheme). */
export function okProxy(p: string): boolean {
  if (!p) return true;
  try {
    parseProxy(p);
    return true;
  } catch {
    return false;
  }
}

/** Never show the token: in an error, the proxy's password too. */
export function mask(text: string, secrets: string[]): string {
  let t = text;
  for (const s of secrets) if (s) t = t.split(s).join('***');
  return t;
}

const MAX_HEAD = 8192;

/** Reads exactly what a handshake answers, then hands the socket back paused, with anything read past it put back. */
function reader(sock: net.Socket) {
  let buf = Buffer.alloc(0);
  let want: { test: (b: Buffer) => number; res: (b: Buffer) => void; rej: (e: Error) => void } | undefined;
  const check = () => {
    if (!want) return;
    const n = want.test(buf);
    if (n < 0) {
      if (buf.length > MAX_HEAD) { const w = want; want = undefined; w.rej(new Error('proxy answer too long')); }
      return;
    }
    const w = want;
    want = undefined;
    const out = buf.subarray(0, n);
    buf = buf.subarray(n);
    w.res(out);
  };
  const onData = (d: Buffer) => { buf = Buffer.concat([buf, d]); check(); };
  const onEnd = () => want?.rej(new Error('proxy closed the connection'));
  const onErr = (e: Error) => want?.rej(e);
  sock.on('data', onData).on('end', onEnd).on('error', onErr);
  return {
    until: (test: (b: Buffer) => number) => new Promise<Buffer>((res, rej) => { want = { test, res, rej }; check(); }),
    bytes: (n: number) => new Promise<Buffer>((res, rej) => { want = { test: (b) => (b.length >= n ? n : -1), res, rej }; check(); }),
    done: () => { sock.pause(); sock.off('data', onData).off('end', onEnd).off('error', onErr); if (buf.length) sock.unshift(buf); },
  };
}

const connected = (sock: net.Socket, event: 'connect' | 'secureConnect') =>
  new Promise<void>((res, rej) => { sock.once(event, () => res()); sock.once('error', rej); });

/** TLS options for a host: no SNI for an IP address (not allowed there). */
const tlsTo = (host: string) => (net.isIP(host) ? {} : { servername: host });

/** A raw socket to host:port, through the proxy if one is set. Every socket opened goes to `own`, so a timeout can close it. */
export async function openTunnel(proxy: string, to: TgTarget, own: (s: net.Socket) => void = () => {}): Promise<net.Socket> {
  if (!proxy) {
    const s = net.connect(to.port, to.host);
    own(s);
    await connected(s, 'connect');
    return s;
  }
  const p = parseProxy(proxy);
  let s: net.Socket;
  if (p.scheme === 'https:') {
    s = tls.connect({ host: p.host, port: p.port, ...tlsTo(p.host) });
    own(s);
    await connected(s, 'secureConnect');
  } else {
    s = net.connect(p.port, p.host);
    own(s);
    await connected(s, 'connect');
  }
  const r = reader(s);
  try {
    if (p.scheme === 'http:' || p.scheme === 'https:') {
      const auth = p.user ? 'Proxy-Authorization: Basic ' + Buffer.from(p.user + ':' + p.pass).toString('base64') + '\r\n' : '';
      s.write(`CONNECT ${hostPort(to.host, to.port)} HTTP/1.1\r\nHost: ${hostPort(to.host, to.port)}\r\n${auth}\r\n`);
      const head = (await r.until((b) => { const i = b.indexOf('\r\n\r\n'); return i < 0 ? -1 : i + 4; })).toString('latin1');
      const code = /^HTTP\/1\.[01] (\d{3})/.exec(head)?.[1];
      if (code !== '200') throw new Error(`proxy refused the tunnel (HTTP ${code ?? '?'})`);
    } else { // socks5 / socks5h: the name goes to the proxy, which resolves it
      const offered = p.user ? [0, 2] : [0];
      s.write(Buffer.from([5, offered.length, ...offered]));
      const [ver, method] = await r.bytes(2);
      if (ver !== 5 || !offered.includes(method)) throw new Error('socks proxy: no usable login method');
      if (method === 2) {
        const ub = Buffer.from(p.user), pb = Buffer.from(p.pass);
        s.write(Buffer.concat([Buffer.from([1, ub.length]), ub, Buffer.from([pb.length]), pb]));
        const [, st] = await r.bytes(2);
        if (st !== 0) throw new Error('socks proxy: login refused');
      }
      const hb = Buffer.from(to.host);
      s.write(Buffer.concat([Buffer.from([5, 1, 0, 3, hb.length]), hb, Buffer.from([to.port >> 8, to.port & 255])]));
      const head = await r.bytes(5);
      if (head[1] !== 0) throw new Error(`socks proxy refused the tunnel (code ${head[1]})`);
      const rest = head[3] === 1 ? 5 : head[3] === 4 ? 17 : head[3] === 3 ? head[4] + 2 : -1; // address + port left after the 5 read
      if (rest < 0) throw new Error('socks proxy: unknown address type');
      await r.bytes(rest);
    }
  } finally {
    r.done();
  }
  return s;
}

/** host as written in a Host header or a CONNECT line (an IPv6 address in brackets). */
const hostPort = (host: string, port: number) => (net.isIPv6(host) ? `[${host}]` : host) + ':' + port;

/** A whole answer in `all`: its status and body, or undefined while more is to come. */
export function parseAnswer(all: Buffer, ended: boolean): { code: number; text: string } | undefined {
  const i = all.indexOf('\r\n\r\n');
  if (i < 0) return undefined;
  const head = all.subarray(0, i).toString('latin1');
  let rest = all.subarray(i + 4);
  const code = Number(/^HTTP\/1\.[01] (\d{3})/.exec(head)?.[1] ?? 0);
  if (/^transfer-encoding:\s*chunked/im.test(head)) { // a chunked body: join the chunks, done at the 0-size one
    const out: Buffer[] = [];
    for (;;) {
      const e = rest.indexOf('\r\n');
      if (e < 0) return ended ? { code, text: Buffer.concat(out).toString('utf8') } : undefined;
      const size = parseInt(rest.subarray(0, e).toString('latin1'), 16);
      if (Number.isNaN(size)) return { code, text: Buffer.concat(out).toString('utf8') };
      if (size === 0) return { code, text: Buffer.concat(out).toString('utf8') };
      if (rest.length < e + 2 + size) return ended ? { code, text: Buffer.concat([...out, rest.subarray(e + 2)]).toString('utf8') } : undefined;
      out.push(rest.subarray(e + 2, e + 2 + size));
      rest = rest.subarray(e + 2 + size + 2);
    }
  }
  const len = /^content-length:\s*(\d+)/im.exec(head)?.[1];
  if (len !== undefined) {
    if (rest.length >= Number(len)) return { code, text: rest.subarray(0, Number(len)).toString('utf8') };
    return ended ? { code, text: rest.toString('utf8') } : undefined;
  }
  return ended ? { code, text: rest.toString('utf8') } : undefined; // no length: the close ends it
}

/**
 * One HTTP/1.1 POST written on the socket itself (an http Agent would open its own, direct connection).
 * Done as soon as the whole answer is in (a relay may keep the connection open), or at the close; a reset
 * after a whole answer still counts as answered.
 */
async function post(sock: net.Socket, host: string, port: number, path: string, body: string, extra = ''): Promise<{ code: number; text: string }> {
  const hostHdr = port === 443 || port === 80 ? (net.isIPv6(host) ? `[${host}]` : host) : hostPort(host, port);
  sock.write(`POST ${path} HTTP/1.1\r\nHost: ${hostHdr}\r\nContent-Type: application/json\r\nContent-Length: ${Buffer.byteLength(body)}\r\n${extra}Connection: close\r\n\r\n${body}`);
  return new Promise((res, rej) => {
    let all = Buffer.alloc(0);
    let done = false;
    const finish = (ended: boolean, err?: Error) => {
      if (done) return;
      const a = parseAnswer(all, ended);
      if (a) { done = true; res(a); return; }
      if (ended) { done = true; rej(err ?? new Error('no answer')); }
    };
    sock.on('data', (d: Buffer) => {
      all = Buffer.concat([all, d]);
      if (all.length > 1 << 20) { done = true; sock.destroy(); rej(new Error('answer too long')); return; }
      finish(false);
    });
    sock.on('end', () => finish(true));
    sock.on('close', () => finish(true));
    sock.on('error', (e) => finish(true, e));
    sock.resume();
  });
}

/**
 * A relay: a server of the person's own (e.g. a Cloudflare Worker) that takes the Bot API's own requests,
 * /bot<token>/sendMessage, and passes them on to Telegram, where api.telegram.org itself is blocked. The
 * relay's key goes in the X-Proxy-Secret header.
 */
export interface Relay { url: string; secret?: string }

/** A relay address: https://host[:port][/path], nothing else (no login, query or fragment). */
export function okRelay(url: string): boolean {
  try {
    const u = new URL(url);
    return u.protocol === 'https:' && !!u.hostname && !u.username && !u.password && !u.search && !u.hash;
  } catch {
    return false;
  }
}

/** Where a relay's requests go, and the path in front of /bot… (http only for local tests). */
function relayTarget(r: Relay): { to: TgTarget; prefix: string } {
  const u = new URL(r.url);
  if (u.protocol !== 'https:' && u.protocol !== 'http:') throw new Error('bad relay address');
  const tlsOn = u.protocol === 'https:';
  return { to: { host: u.hostname.replace(/^\[(.*)\]$/, '$1'), port: Number(u.port) || (tlsOn ? 443 : 80), tls: tlsOn }, prefix: u.pathname.replace(/\/+$/, '') };
}

/** Send one message. Rejects with a message that never holds the token, the relay key or the proxy password. */
export async function sendTelegram(
  o: { token: string; chatId: string; text: string; proxy?: string; relay?: Relay; timeoutMs?: number },
  direct: TgTarget = TELEGRAM,
): Promise<void> {
  const secrets = [o.token, o.relay?.secret ?? ''];
  if (o.relay?.secret && /[\r\n]/.test(o.relay.secret)) throw new Error('bad relay key');
  const { to, prefix } = o.relay ? relayTarget(o.relay) : { to: direct, prefix: '' };
  try {
    const u = o.proxy ? new URL(o.proxy) : undefined;
    if (u?.password) secrets.push(u.password, decodeURIComponent(u.password));
  } catch {
    /* checked when set */
  }
  const timeoutMs = o.timeoutMs ?? 20_000; // a free proxy can take a few seconds per hop
  const sockets: net.Socket[] = [];
  let over = false;
  let posted = false; // the message left this machine: a retry could deliver it twice
  let timer: NodeJS.Timeout | undefined;
  const own = (s: net.Socket) => { sockets.push(s); if (over) s.destroy(); };
  const work = (async () => {
    const raw = await openTunnel(o.proxy ?? '', to, own);
    let sock = raw;
    if (to.tls) {
      sock = tls.connect({ socket: raw, ...tlsTo(to.host) });
      own(sock);
      await connected(sock, 'secureConnect');
    }
    if (over) throw new Error('timed out'); // never send late, after the person was told it failed
    const body = JSON.stringify({ chat_id: o.chatId, text: o.text, disable_web_page_preview: true });
    posted = true;
    const answer = await post(sock, to.host, to.port, `${prefix}/bot${o.token}/sendMessage`, body, o.relay?.secret ? `X-Proxy-Secret: ${o.relay.secret}\r\n` : '');
    let d: any;
    try {
      d = JSON.parse(answer.text);
    } catch {
      /* not JSON */
    }
    if (!d && o.relay && (answer.code === 401 || answer.code === 403)) throw new Error(`relay refused the key (HTTP ${answer.code})`);
    if (answer.code !== 200 || !d?.ok) throw new Error(`Telegram: ${d?.description ?? 'HTTP ' + answer.code}`);
  })();
  try {
    await Promise.race([work, new Promise((_, rej) => { timer = setTimeout(() => rej(new Error(`no answer in ${timeoutMs / 1000} s`)), timeoutMs); })]);
  } catch (e) {
    throw Object.assign(new Error(mask(e instanceof Error ? e.message : String(e), secrets)), { posted });
  } finally {
    over = true;
    if (timer) clearTimeout(timer);
    for (const s of sockets) s.destroy(); // also a handshake still waiting on a slow proxy
    work.catch(() => {}); // lost the race: its own error is not worth a crash
  }
}

/** The message: name, project and state only (what Claude wrote stays on this machine). */
export function telegramText(kind: 'done' | 'waiting' | 'test', lang: 'vi' | 'en', name = '', project = '', waitingFor?: string): string {
  const p = project ? ` (${project})` : '';
  if (kind === 'test') return lang === 'vi' ? '✅ Claude Sessions: tin thử, Telegram đã chạy.' : '✅ Claude Sessions: test message, Telegram works.';
  if (kind === 'done') return lang === 'vi' ? `✅ Claude "${name}"${p} xong việc.` : `✅ Claude "${name}"${p} has finished.`;
  const why = waitingFor === 'permission prompt' ? (lang === 'vi' ? ' quyền chạy lệnh' : ' to allow a tool') : '';
  return lang === 'vi' ? `⏳ Claude "${name}"${p} đang chờ bạn duyệt${why}.` : `⏳ Claude "${name}"${p} is waiting for you${why}.`;
}
