import { test } from 'node:test';
import * as assert from 'node:assert/strict';
import * as http from 'http';
import * as net from 'net';
import { AddressInfo } from 'net';
import { mask, okChat, okProxy, okRelay, okToken, parseAnswer, sendTelegram, telegramText, TgTarget } from '../src/telegram';

const TOKEN = '123456789:AAHdqTcvCH1vGWJxfSeofSAs0K5PALDsaw';

/** A fake Bot API on localhost: answers sendMessage, remembers what it got. */
async function fakeTelegram(answer: (path: string, body: any, headers: http.IncomingHttpHeaders) => [number, object | string]) {
  const got: Array<{ path: string; body: any; key?: string }> = [];
  const srv = http.createServer((req, res) => {
    let t = '';
    req.on('data', (d) => (t += d));
    req.on('end', () => {
      const body = JSON.parse(t || '{}');
      got.push({ path: req.url ?? '', body, key: req.headers['x-proxy-secret'] as string | undefined });
      const [code, out] = answer(req.url ?? '', body, req.headers);
      res.writeHead(code, { 'content-type': 'application/json' }).end(typeof out === 'string' ? out : JSON.stringify(out));
    });
  });
  srv.keepAliveTimeout = 1;
  await new Promise<void>((r) => srv.listen(0, '127.0.0.1', () => r()));
  const to: TgTarget = { host: '127.0.0.1', port: (srv.address() as AddressInfo).port, tls: false };
  return { to, got, close: () => new Promise<void>((r) => { srv.closeAllConnections(); srv.close(() => r()); }) };
}

/** An HTTP CONNECT proxy; with auth, it wants that Proxy-Authorization. */
async function connectProxy(auth?: string) {
  const seen: string[] = [];
  const socks = new Set<net.Socket>();
  const srv = http.createServer((_, res) => res.writeHead(405).end());
  srv.on('connect', (req, sock: net.Socket, head) => {
    socks.add(sock);
    seen.push(req.url ?? '');
    if (auth && req.headers['proxy-authorization'] !== 'Basic ' + Buffer.from(auth).toString('base64')) {
      sock.end('HTTP/1.1 407 Proxy Authentication Required\r\n\r\n');
      return;
    }
    const [h, p] = (req.url ?? '').split(':');
    const up = net.connect(Number(p), h === 'tg.invalid' ? '127.0.0.1' : h, () => {
      socks.add(up);
      sock.write('HTTP/1.1 200 Connection Established\r\n\r\n');
      if (head.length) up.write(head);
      up.pipe(sock).pipe(up);
    });
    up.on('error', () => sock.destroy());
  });
  await new Promise<void>((r) => srv.listen(0, '127.0.0.1', () => r()));
  return { port: (srv.address() as AddressInfo).port, seen, close: () => new Promise<void>((r) => { for (const s of socks) s.destroy(); srv.closeAllConnections(); srv.close(() => r()); }) };
}

/** A SOCKS5 proxy (domain names), with optional user / password. */
async function socksProxy(user?: string, pass?: string) {
  const seen: string[] = [];
  const socks = new Set<net.Socket>();
  const srv = net.createServer((c) => {
    socks.add(c);
    let buf = Buffer.alloc(0);
    let step = 0;
    const onData = (d: Buffer) => {
      buf = Buffer.concat([buf, d]);
      if (step === 0 && buf.length >= 2 + buf[1]) {
        const methods = [...buf.subarray(2, 2 + buf[1])];
        buf = buf.subarray(2 + methods.length);
        const m = user ? 2 : 0;
        if (!methods.includes(m)) return c.end(Buffer.from([5, 0xff]));
        c.write(Buffer.from([5, m]));
        step = user ? 1 : 2;
      }
      if (step === 1 && buf.length >= 2 && buf.length >= 3 + buf[1] && buf.length >= 3 + buf[1] + buf[2 + buf[1]]) {
        const u = buf.subarray(2, 2 + buf[1]).toString();
        const p = buf.subarray(3 + buf[1], 3 + buf[1] + buf[2 + buf[1]]).toString();
        buf = buf.subarray(3 + buf[1] + buf[2 + buf[1]]);
        if (u !== user || p !== pass) return c.end(Buffer.from([1, 1]));
        c.write(Buffer.from([1, 0]));
        step = 2;
      }
      if (step === 2 && buf.length >= 5 && buf[3] === 3 && buf.length >= 7 + buf[4]) {
        const host = buf.subarray(5, 5 + buf[4]).toString();
        const port = buf.readUInt16BE(5 + buf[4]);
        const rest = buf.subarray(7 + buf[4]);
        seen.push(host + ':' + port);
        step = 3;
        c.off('data', onData);
        const up = net.connect(port, host === 'tg.invalid' ? '127.0.0.1' : host, () => {
          socks.add(up);
          c.write(Buffer.from([5, 0, 0, 1, 127, 0, 0, 1, 0, 0]));
          if (rest.length) up.write(rest);
          up.pipe(c).pipe(up);
        });
        up.on('error', () => c.destroy());
      }
    };
    c.on('data', onData);
    c.on('error', () => {});
  });
  await new Promise<void>((r) => srv.listen(0, '127.0.0.1', () => r()));
  return { port: (srv.address() as AddressInfo).port, seen, close: () => new Promise<void>((r) => { for (const s of socks) s.destroy(); srv.close(() => r()); }) };
}

test('1. message text: name, project and state only; nothing Claude wrote', () => {
  assert.equal(telegramText('done', 'vi', 'sound toggle', 'claude-sessions-view'), '✅ Claude "sound toggle" (claude-sessions-view) xong việc.');
  assert.equal(telegramText('waiting', 'vi', 'daily job', 'ass-api', 'permission prompt'), '⏳ Claude "daily job" (ass-api) đang chờ bạn duyệt quyền chạy lệnh.');
  assert.equal(telegramText('waiting', 'en', 'x', '', 'Bash: rm -rf /secret'), '⏳ Claude "x" is waiting for you.', 'what it waits on is not sent');
  assert.match(telegramText('test', 'en'), /test message/);
});

test('2. checks: token, chat id, proxy; masking', () => {
  assert.equal(okToken(TOKEN), true);
  assert.equal(okToken('123:abc'), false);
  for (const c of ['123456789', '-1001234567890', '@my_channel']) assert.equal(okChat(c), true, c);
  for (const c of ['', 'abc', '12', '@ab']) assert.equal(okChat(c), false, c);
  for (const p of ['', 'http://127.0.0.1:3128', 'https://p.example:443', 'https://p.example', 'socks5://u:p@127.0.0.1:1080', 'socks5h://h:1080']) assert.equal(okProxy(p), true, p);
  for (const p of ['127.0.0.1:3128', 'ftp://h:21', 'socks4://h:1080', 'http://h:3128/path', 'http://u:p%zz@h:1', 'http://h:1?x=1', 'https://t.me/proxy?server=h&secret=dd00']) assert.equal(okProxy(p), false, p);
  assert.equal(mask(`GET /bot${TOKEN}/sendMessage failed`, [TOKEN]), 'GET /bot***/sendMessage failed');
});

test('3. sends direct, through an HTTP CONNECT proxy (with login) and a SOCKS5 proxy (with login); through a proxy the message really uses the tunnel', async () => {
  const tg = await fakeTelegram(() => [200, { ok: true, result: {} }]);
  const hidden: TgTarget = { ...tg.to, host: 'tg.invalid' }; // only the proxies know this name: a direct call cannot reach it
  const hp = await connectProxy('me:pw');
  const sp = await socksProxy('me', 's3cr:t');
  try {
    await sendTelegram({ token: TOKEN, chatId: '42', text: 'a' }, tg.to);
    await assert.rejects(sendTelegram({ token: TOKEN, chatId: '42', text: 'z' }, hidden), /ENOTFOUND|EAI_AGAIN/, 'the hidden name is unreachable directly');
    await sendTelegram({ token: TOKEN, chatId: '42', text: 'b', proxy: `http://me:pw@127.0.0.1:${hp.port}` }, hidden);
    await sendTelegram({ token: TOKEN, chatId: '-100123', text: 'c', proxy: `socks5://me:${encodeURIComponent('s3cr:t')}@127.0.0.1:${sp.port}` }, hidden);
    assert.deepEqual(tg.got.map((g) => [g.path, g.body.chat_id, g.body.text]), [
      [`/bot${TOKEN}/sendMessage`, '42', 'a'],
      [`/bot${TOKEN}/sendMessage`, '42', 'b'],
      [`/bot${TOKEN}/sendMessage`, '-100123', 'c'],
    ]);
    assert.deepEqual(hp.seen, [`tg.invalid:${tg.to.port}`]);
    assert.deepEqual(sp.seen, [`tg.invalid:${tg.to.port}`]);
  } finally {
    await Promise.all([tg.close(), hp.close(), sp.close()]);
  }
});

test('4. failures say why, never with the token or the proxy password: API error, proxy login, no server, timeout', async () => {
  const tg = await fakeTelegram(() => [400, { ok: false, description: 'Bad Request: chat not found' }]);
  const hp = await connectProxy('me:pw');
  const sp = await socksProxy('me', 'pw');
  const held = new Set<net.Socket>();
  let closed = 0;
  const hush = net.createServer((c) => { held.add(c); c.resume(); c.on('close', () => closed++); }); // reads, never answers
  await new Promise<void>((r) => hush.listen(0, '127.0.0.1', () => r()));
  const fail = async (o: Parameters<typeof sendTelegram>[0], to: TgTarget, re: RegExp, posted = false) => {
    const e = await sendTelegram(o, to).then(() => undefined, (x: Error & { posted?: boolean }) => x);
    assert.equal(e?.posted, posted, 'posted: only once the request left (a retry is safe before)');
    assert.ok(e, 'should fail');
    assert.match(e!.message, re);
    assert.doesNotMatch(e!.message, /AAHdqTcv|wrongpw/);
  };
  try {
    await fail({ token: TOKEN, chatId: '42', text: 'x' }, tg.to, /chat not found/, true);
    await fail({ token: TOKEN, chatId: '42', text: 'x', proxy: `http://me:wrongpw@127.0.0.1:${hp.port}` }, tg.to, /HTTP 407/);
    await fail({ token: TOKEN, chatId: '42', text: 'x', proxy: `socks5://me:wrongpw@127.0.0.1:${sp.port}` }, tg.to, /login refused/);
    await fail({ token: TOKEN, chatId: '42', text: 'x' }, { host: '127.0.0.1', port: 1, tls: false }, /ECONNREFUSED/);
    await fail({ token: TOKEN, chatId: '42', text: 'x', timeoutMs: 300 }, { host: '127.0.0.1', port: (hush.address() as AddressInfo).port, tls: false }, /no answer in 0.3 s/, true); // sent, answer lost
    // a proxy that never answers the CONNECT: the timeout closes the half-open handshake too
    await fail({ token: TOKEN, chatId: '42', text: 'x', timeoutMs: 300, proxy: `http://127.0.0.1:${(hush.address() as AddressInfo).port}` }, tg.to, /no answer in 0.3 s/);
    await new Promise((r) => setTimeout(r, 50));
    assert.equal(closed, held.size, 'no socket left open: the client closed every connection it opened');
  } finally {
    for (const c of held) c.destroy();
    hush.close();
    await Promise.all([tg.close(), hp.close(), sp.close()]);
  }
});

test('5. relay (a Cloudflare Worker of your own): the Bot API path under its address, the key in X-Proxy-Secret; a wrong key says so, the key never shows', async () => {
  const KEY = 'relay_key_98765abcdef';
  const relay = await fakeTelegram((_, __, h) => (h['x-proxy-secret'] === KEY ? [200, { ok: true, result: {} }] : [403, 'Forbidden']));
  const url = `http://127.0.0.1:${relay.to.port}/tg/`; // http and a path prefix: local test only (users give https)
  const unreachable: TgTarget = { host: '127.0.0.1', port: 1, tls: false }; // the relay replaces the direct target
  try {
    await sendTelegram({ token: TOKEN, chatId: '42', text: 'a', relay: { url, secret: KEY } }, unreachable);
    assert.deepEqual(relay.got.map((g) => [g.path, g.body.chat_id, g.key]), [[`/tg/bot${TOKEN}/sendMessage`, '42', KEY]]);
    const e = await sendTelegram({ token: TOKEN, chatId: '42', text: 'b', relay: { url, secret: KEY + 'x' } }).then(() => undefined, (x: Error) => x);
    assert.match(e!.message, /relay refused the key \(HTTP 403\)/);
    assert.doesNotMatch(e!.message, /relay_key|AAHdqTcv/);
    await assert.rejects(sendTelegram({ token: TOKEN, chatId: '42', text: 'c', relay: { url, secret: 'a\r\nX-Evil: 1' } }), /bad relay key/, 'no header injection');
  } finally {
    await relay.close();
  }
  assert.equal(okRelay('https://bot-proxy.example.workers.dev'), true);
  assert.equal(okRelay('https://h.example/tg'), true);
  for (const r of ['', 'http://h.example', 'https://u:p@h.example', 'https://h.example?k=1', 'socks5://h:1080', 'bot-proxy.example.workers.dev']) assert.equal(okRelay(r), false, r);
});

test('6. answers: done once whole (content-length or the last chunk) even if the connection stays open; a reset after a whole answer still counts', async () => {
  const b = (x: string) => Buffer.from(x);
  assert.deepEqual(parseAnswer(b('HTTP/1.1 200 OK\r\nContent-Length: 11\r\n\r\n{"ok":true}'), false), { code: 200, text: '{"ok":true}' });
  assert.equal(parseAnswer(b('HTTP/1.1 200 OK\r\nContent-Length: 11\r\n\r\n{"ok":'), false), undefined, 'not yet');
  assert.deepEqual(parseAnswer(b('HTTP/1.1 200 OK\r\nTransfer-Encoding: chunked\r\n\r\n6\r\n{"ok":\r\n5\r\ntrue}\r\n0\r\n\r\n'), false), { code: 200, text: '{"ok":true}' });
  assert.equal(parseAnswer(b('HTTP/1.1 200 OK\r\nTransfer-Encoding: chunked\r\n\r\n6\r\n{"ok":\r\n'), false), undefined, 'last chunk not in yet');
  assert.deepEqual(parseAnswer(b('HTTP/1.1 200 OK\r\n\r\n{"ok":true}'), true), { code: 200, text: '{"ok":true}' }, 'no length: the close ends it');
  assert.equal(parseAnswer(b('HTTP/1.1 200'), true), undefined);
  // a relay that answers and keeps the connection open, and one that resets right after a whole answer
  const held = new Set<net.Socket>();
  const mk = (after: (c: net.Socket) => void) => net.createServer((c) => {
    held.add(c);
    let t = '';
    c.on('data', (d) => {
      t += d;
      if (!t.includes('\r\n\r\n')) return;
      c.write('HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nContent-Length: 11\r\n\r\n{"ok":true}');
      after(c);
    });
    c.on('error', () => {});
  });
  const open = mk(() => {});
  const reset = mk((c) => setTimeout(() => c.resetAndDestroy(), 20));
  for (const s of [open, reset]) await new Promise<void>((r) => s.listen(0, '127.0.0.1', () => r()));
  try {
    for (const s of [open, reset]) {
      const a = Date.now();
      await sendTelegram({ token: TOKEN, chatId: '42', text: 'x', timeoutMs: 3000 }, { host: '127.0.0.1', port: (s.address() as AddressInfo).port, tls: false });
      assert.ok(Date.now() - a < 1000, 'answered at once, not at the timeout');
    }
  } finally {
    for (const c of held) c.destroy();
    open.close();
    reset.close();
  }
});
