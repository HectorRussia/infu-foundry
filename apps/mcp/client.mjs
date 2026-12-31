// Talks to the same REST API as the web app, with the same session cookie.
import { chmodSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';

const PRODUCTION = 'https://infu-foundry.ponkrit-wo.workers.dev';
const COOKIE = 'infu_session';

export class APIError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

// siteURL refuses plain http outside this machine, so the session never travels in the clear.
export function siteURL(value = process.env.INFU_URL || PRODUCTION) {
  const url = new URL(value);
  const local = ['localhost', '127.0.0.1'].includes(url.hostname);
  if (url.protocol !== 'https:' && !(local && url.protocol === 'http:')) {
    throw new Error('INFU_URL must be https (http only on localhost)');
  }
  return url.origin;
}

// The session lives outside the repo, in the user's home folder. No password is ever stored.
export function sessionPath() {
  return process.env.INFU_SESSION_FILE || join(homedir(), '.infu-foundry', 'session.json');
}

export function saveSession(session) {
  const file = sessionPath();
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, JSON.stringify(session), { mode: 0o600 });
  chmodSync(file, 0o600);
}

function readSession(site) {
  try {
    const session = JSON.parse(readFileSync(sessionPath(), 'utf8'));
    // A session is only sent to the site that issued it.
    if (session.site === site && session.token) return session.token;
  } catch {
    // Missing or damaged file: the same as signed out.
  }
  throw new APIError(401, SIGNED_OUT);
}

// The API ends a session 30 days after sign-in, used or not; the file is written at sign-in.
export function expiryNotice(now = Date.now()) {
  try {
    const days = Math.round(30 - (now - statSync(sessionPath()).mtimeMs) / 86_400_000);
    if (days > 5) return '';
    return `บอกผู้ใช้: session ของ infu จะหมดอายุในอีก ${Math.max(days, 0)} วัน ต่ออายุได้โดยรัน node apps/mcp/login.mjs เอง`;
  } catch {
    return '';
  }
}

const SIGNED_OUT =
  'ยังไม่ได้เข้าสู่ระบบ infu หรือ session หมดอายุ ให้ผู้ใช้รันเองในเทอร์มินัล: node apps/mcp/login.mjs (ในโฟลเดอร์ infu_system) ห้ามขอรหัสผ่านในแชต';

const MESSAGES = {
  401: SIGNED_OUT,
  404: 'ไม่พบเนื้อหานี้ใน infu อาจถูกย้ายไปถังขยะแล้ว',
  409: 'infu ตรวจไฟล์ที่อัปโหลดไม่ผ่าน ลองใหม่อีกครั้ง',
  422: 'infu ไม่รับข้อมูลนี้ (หัวข้อยาวเกิน 300 ตัวอักษร ชนิดไฟล์ หรือขนาดไฟล์)',
  429: 'เข้าสู่ระบบผิดหลายครั้ง รอ 15 นาทีแล้วลองใหม่',
  503: 'เซิร์ฟเวอร์ infu ยังไม่พร้อม ลองใหม่อีกครั้ง',
};

function apiError(status) {
  return new APIError(status, MESSAGES[status] ?? `infu ตอบกลับด้วยสถานะ ${status}`);
}

export async function login(email, password, site = siteURL()) {
  await wake(site);
  const response = await fetch(`${site}/api/v1/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password }),
  });
  if (response.status === 401) throw new APIError(401, 'อีเมลหรือรหัสผ่านไม่ถูกต้อง');
  if (!response.ok) throw apiError(response.status);
  const cookie = response.headers.getSetCookie().find((c) => c.startsWith(`${COOKIE}=`));
  const token = cookie?.slice(COOKIE.length + 1).split(';')[0];
  if (!token) throw new Error('infu did not return a session');
  saveSession({ site, token });
  return response.json();
}

// wake waits for the free Render host, which sleeps when idle. Only this harmless GET is
// repeated; a write is never retried, so it cannot create a content twice.
export async function wake(site, { timeout = 120_000, pause = 3_000 } = {}) {
  const until = Date.now() + timeout;
  for (;;) {
    try {
      const response = await fetch(`${site}/api/v1/health`, {
        signal: AbortSignal.timeout(60_000),
      });
      if (response.ok) return;
    } catch {
      // Still starting, or offline: the deadline decides.
    }
    if (Date.now() + pause > until) throw apiError(503);
    await new Promise((resolve) => setTimeout(resolve, pause));
  }
}

export function createClient(site = siteURL()) {
  const token = readSession(site);
  const request = async (path, method = 'GET', body) => {
    const response = await fetch(`${site}/api/v1${path}`, {
      method,
      headers: {
        Cookie: `${COOKIE}=${token}`,
        ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
      redirect: 'error',
    });
    if (!response.ok) throw apiError(response.status);
    return response.json();
  };
  // Files go straight to R2 through a presigned URL, without the session cookie.
  const put = async (uploadUrl, file) => {
    const response = await fetch(uploadUrl, {
      method: 'PUT',
      headers: { 'Content-Type': file.type },
      body: file.blob,
    });
    if (!response.ok)
      throw new APIError(response.status, `อัปโหลดไฟล์ไม่สำเร็จ (${response.status})`);
  };
  const at = (id) => `/contents/${encodeURIComponent(id)}`;

  return {
    editorURL: (id) => `${site}/contents/editor/?id=${encodeURIComponent(id)}`,
    wake: () => wake(site),
    listContents: async () => (await request('/contents')).items,
    listCategories: async () => (await request('/categories')).items,
    getContent: (id) => request(at(id)),
    listVideos: async (id) => (await request(`${at(id)}/media`)).items,
    createContent: (input) => request('/contents', 'POST', input),
    updateContent: (id, input) => request(at(id), 'PUT', input),
    uploadCover: async (id, file) => {
      const { key, uploadUrl } = await request(`${at(id)}/cover`, 'POST', {
        contentType: file.type,
        size: file.size,
      });
      await put(uploadUrl, file);
      await request(`${at(id)}/cover`, 'PUT', { key });
    },
    uploadVideo: async (id, file, filename) => {
      const { media, uploadUrl } = await request(`${at(id)}/media`, 'POST', {
        filename,
        contentType: file.type,
        size: file.size,
      });
      await put(uploadUrl, file);
      await request(`/media/${encodeURIComponent(media.id)}/complete`, 'POST', {});
    },
  };
}
