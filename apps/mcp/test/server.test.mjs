// Drives the real server over stdio against a fake API and a fake R2.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import { after, before, beforeEach, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { expiryNotice, login, siteURL } from '../client.mjs';

const dir = mkdtempSync(join(tmpdir(), 'infu-mcp-'));
const file = (name, data) => {
  writeFileSync(join(dir, name), data);
  return join(dir, name);
};
const video = file('clip.mp4', 'video-bytes');
const cover = file('cover.jpg', 'cover-bytes');
const post = file(
  'post.md',
  '# แคปชัน: ชื่อ\r\n\r\n## Facebook\r\n**Title:** Hello\n\n#Tag #Two\n- use `a.mp4`\n',
);

let db, api, child, site;
const waiting = new Map();
const notes = [];
let nextId = 1;

function rpc(method, params) {
  const id = nextId++;
  child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id, method, params })}\n`);
  return new Promise((resolve) => waiting.set(id, resolve));
}
async function call(name, args, _meta) {
  const { result } = await rpc('tools/call', { name, arguments: args, _meta });
  return { error: Boolean(result.isError), text: result.content[0].text };
}

async function fake(req, res) {
  const chunks = [];
  for await (const chunk of req) chunks.push(chunk);
  const raw = Buffer.concat(chunks);
  const reply = (status, body, headers = {}) => {
    res.writeHead(status, { 'Content-Type': 'application/json', ...headers });
    res.end(body === undefined ? '' : JSON.stringify(body));
  };
  db.requests.push(`${req.method} ${req.url}`);
  if (req.url.startsWith('/r2/')) {
    assert.equal(req.headers.cookie, undefined, 'the session must not reach R2');
    assert.equal(Number(req.headers['content-length']), raw.length);
    if (db.r2Down) return reply(500);
    db.objects[req.url.slice(4)] = { type: req.headers['content-type'], data: raw.toString() };
    return reply(200);
  }
  const path = req.url.replace('/api/v1', '');
  if (path === '/health') return reply(200, { status: 'ok' });
  const body = raw.length ? JSON.parse(raw) : undefined;
  if (path === '/auth/login') {
    if (body.password !== 'test-only') return reply(401, {});
    const cookie = 'infu_session=token-1; Path=/api; HttpOnly; Secure';
    return reply(200, { displayName: 'Tester' }, { 'Set-Cookie': cookie });
  }
  if (req.headers.cookie !== 'infu_session=token-1') return reply(401, {});
  if (path === '/categories') return reply(200, { items: [{ id: 'cat-1', name: 'นิทาน' }] });
  const [, , id, part] = path.split('/');
  if (path === '/contents' && req.method === 'GET') return reply(200, { items: db.contents });
  if (path === '/contents') {
    const item = { id: `c${db.contents.length + 1}`, videoCount: 0, videos: [], ...body };
    db.contents.push(item);
    return reply(201, item);
  }
  if (path.startsWith('/media/')) {
    const item = db.contents.flatMap((c) => c.videos).find((v) => v.id === id);
    assert.ok(db.objects[id]);
    item.ready = true;
    return reply(200, item);
  }
  const item = db.contents.find((c) => c.id === id);
  if (!item) return reply(404, {});
  if (part === 'cover' && req.method === 'POST') {
    return reply(201, { key: 'cover-key', uploadUrl: `${site}/r2/cover-key` });
  }
  if (part === 'cover') {
    item.coverUrl = body.key;
    return reply(200, {});
  }
  if (part === 'media' && req.method === 'POST') {
    const media = {
      id: `v${item.videos.length + 1}`,
      filename: body.filename,
      sizeBytes: body.size,
    };
    item.videos.push(media);
    return reply(201, { media, uploadUrl: `${site}/r2/${media.id}` });
  }
  if (part === 'media') return reply(200, { items: item.videos.filter((v) => v.ready) });
  if (req.method === 'PUT') Object.assign(item, body);
  return reply(200, item);
}

before(async () => {
  api = createServer((req, res) => fake(req, res).catch((e) => res.destroy(e)));
  await new Promise((resolve) => api.listen(0, '127.0.0.1', resolve));
  site = `http://127.0.0.1:${api.address().port}`;
  process.env.INFU_SESSION_FILE = join(dir, 'home', 'session.json');
  child = spawn(process.execPath, [fileURLToPath(new URL('../server.mjs', import.meta.url))], {
    env: { ...process.env, INFU_URL: site },
    stdio: ['pipe', 'pipe', 'inherit'],
  });
  createInterface({ input: child.stdout }).on('line', (line) => {
    const message = JSON.parse(line);
    if (message.id === undefined) notes.push(message);
    else waiting.get(message.id)(message);
  });
});
beforeEach(async () => {
  db = { contents: [], objects: {}, requests: [] };
  rmSync(join(dir, 'home'), { recursive: true, force: true });
  await login('someone@example.com', 'test-only', site);
  db.requests = [];
});
after(() => {
  child.kill();
  api.close();
  rmSync(dir, { recursive: true, force: true });
});

test('handshake lists the tools, and none of them deletes', async () => {
  const { result } = await rpc('initialize', { protocolVersion: '2025-06-18' });
  assert.equal(result.protocolVersion, '2025-06-18');
  const list = (await rpc('tools/list')).result.tools;
  assert.deepEqual(
    list.map((t) => t.name),
    ['save_project', 'list_contents', 'get_content', 'list_categories'],
  );
  assert.equal((await rpc('nope')).error.code, -32601);
});

test('saves title, post, cover and video in one call', async () => {
  const args = { title: 'ชื่อ', bodyPath: post, coverPath: cover, videoPath: video };
  const saved = await call('save_project', { ...args, category: 'นิทาน' }, { progressToken: 7 });
  assert.equal(saved.error, false, saved.text);
  const [item] = db.contents;
  assert.equal(item.title, 'ชื่อ');
  assert.equal(item.body, 'Facebook\nTitle: Hello\n\n#Tag #Two\nuse a.mp4');
  assert.equal(item.categoryId, 'cat-1');
  assert.equal(item.coverUrl, 'cover-key');
  assert.deepEqual(db.objects['cover-key'], { type: 'image/jpeg', data: 'cover-bytes' });
  assert.deepEqual(db.objects.v1, { type: 'video/mp4', data: 'video-bytes' });
  assert.equal(item.videos[0].ready, true);
  assert.equal(JSON.parse(saved.text).url, `${site}/contents/editor/?id=c1`);
  assert.ok(notes.some((n) => n.params.progressToken === 7));
});

test('a title that exists is not saved twice', async () => {
  await call('save_project', { title: 'Same', body: 'one' });
  const again = await call('save_project', { title: ' same ', body: 'two' });
  assert.equal(again.error, true);
  assert.match(again.text, /contentId c1/);
  assert.equal(db.contents.length, 1);
  assert.equal(db.contents[0].body, 'one');
});

test('an update keeps what was not sent and does not attach the same video again', async () => {
  await call('save_project', { title: 'Keep', body: 'text', videoPath: video });
  const update = await call('save_project', { contentId: 'c1', body: 'new', videoPath: video });
  assert.equal(update.error, false, update.text);
  assert.equal(db.contents[0].title, 'Keep');
  assert.equal(db.contents[0].body, 'new');
  assert.equal(db.contents[0].videos.length, 1);
});

test('a failed upload reports the id to go on with', async () => {
  db.r2Down = true;
  const broken = await call('save_project', { title: 'Half', body: 'x', videoPath: video });
  assert.equal(broken.error, true);
  assert.match(broken.text, /contentId c1/);
  db.r2Down = false;
  const retry = await call('save_project', { contentId: 'c1', videoPath: video });
  assert.equal(retry.error, false, retry.text);
  assert.equal(db.contents.length, 1);
});

test('bad input is refused before anything is written', async () => {
  for (const args of [
    { body: 'no title' },
    { title: 'x', videoPath: 'clip.mp4' },
    { title: 'x', videoPath: join(dir, 'missing.mp4') },
    { title: 'x', coverPath: file('secrets.env', 'A=1') },
    { title: 'x', bodyPath: file('notes.json', '{}') },
    { title: 'x', category: 'ไม่มี' },
    { title: 'x', extra: 'y' },
  ]) {
    assert.equal((await call('save_project', args)).error, true, JSON.stringify(args));
  }
  assert.equal(db.contents.length, 0);
});

test('signed out: says how to sign in and sends nothing', async () => {
  rmSync(join(dir, 'home'), { recursive: true });
  const out = await call('list_contents', {});
  assert.equal(out.error, true);
  assert.match(out.text, /login\.mjs/);
  assert.deepEqual(db.requests, []);
  await assert.rejects(login('someone@example.com', 'wrong', site), /ไม่ถูกต้อง/);
});

test('warns in the last days of the session', () => {
  const day = 86_400_000;
  assert.equal(expiryNotice(Date.now() + 20 * day), '');
  assert.match(expiryNotice(Date.now() + 27 * day), /อีก 3 วัน/);
});

test('the session is never sent over plain http to another host', () => {
  assert.throws(() => siteURL('http://example.com'));
  assert.equal(siteURL('https://example.com/x'), 'https://example.com');
});

test('the login command never prints the password', async () => {
  // A pipe that claims to be a terminal, so the real prompt code runs.
  const tty = 'data:text/javascript,process.stdin.isTTY=true;process.stdin.setRawMode=()=>{}';
  const command = fileURLToPath(new URL('../login.mjs', import.meta.url));
  const run = spawn(process.execPath, ['--import', tty, command], {
    env: { ...process.env, INFU_URL: site },
  });
  let seen = '';
  let step = 0;
  const answers = [
    ['อีเมล: ', 'someone@example.com\r'],
    ['บนจอ): ', 'test-only\r'],
  ];
  for (const stream of [run.stdout, run.stderr]) {
    stream.setEncoding('utf8').on('data', (text) => {
      seen += text;
      if (step < answers.length && seen.includes(answers[step][0])) {
        const answer = answers[step++][1];
        setTimeout(() => run.stdin.write(answer), 50);
      }
    });
  }
  const code = await new Promise((resolve) => run.on('close', resolve));
  assert.equal(code, 0, seen);
  assert.match(seen, /Tester/);
  assert.doesNotMatch(seen, /test-only|token-1/);
});
