import { openAsBlob } from 'node:fs';
import { readFile, stat } from 'node:fs/promises';
import { basename, extname, isAbsolute } from 'node:path';
import { createClient } from './client.mjs';

// Same limits as apps/api/internal/media.
const VIDEO = {
  types: { '.mp4': 'video/mp4', '.mov': 'video/quicktime', '.webm': 'video/webm' },
  max: 1024 ** 3,
};
const COVER = {
  types: {
    '.jpg': 'image/jpeg',
    '.jpeg': 'image/jpeg',
    '.png': 'image/png',
    '.webp': 'image/webp',
  },
  max: 10 * 1024 ** 2,
};
const TEXT = { types: { '.md': 'text/markdown', '.txt': 'text/plain' }, max: 900 * 1024 };

async function localFile(path, kind, name) {
  if (!isAbsolute(path)) throw new Error(`${name} ต้องเป็น path เต็ม`);
  const type = kind.types[extname(path).toLowerCase()];
  if (!type) throw new Error(`${name} รับเฉพาะ ${Object.keys(kind.types).join(' ')}`);
  const info = await stat(path).catch(() => null);
  if (!info?.isFile()) throw new Error(`ไม่พบไฟล์ ${name}: ${path}`);
  if (info.size === 0 || info.size > kind.max) {
    throw new Error(`${name} ว่างหรือใหญ่เกิน ${Math.round(kind.max / 1024 ** 2)} MB`);
  }
  return { path, type, size: info.size, blob: await openAsBlob(path, { type }) };
}

// The first "# heading" of a caption file is dropped: the title has its own field.
async function bodyFrom({ body, bodyPath }) {
  if (body !== undefined && bodyPath) throw new Error('ส่ง body หรือ bodyPath อย่างเดียว');
  if (!bodyPath) return body;
  await localFile(bodyPath, TEXT, 'bodyPath');
  const text = await readFile(bodyPath, 'utf8');
  const post = text
    .replace(/^\uFEFF/, '')
    .replace(/\r\n/g, '\n')
    .replace(/^\s*# [^\n]*(\n|$)/, '');
  return (extname(bodyPath).toLowerCase() === '.md' ? plain(post) : post).trim();
}

// The library shows plain text that people copy into other apps, so the Markdown marks
// go. Hashtags stay: a heading has a space after its #.
function plain(markdown) {
  return markdown
    .replace(/^#{1,6} +/gm, '')
    .replace(/^[ \t]*- +/gm, '')
    .replace(/\*\*(.+?)\*\*/g, '$1')
    .replace(/`([^`\n]+)`/g, '$1');
}

const same = (a, b) => a.trim().toLowerCase() === b.trim().toLowerCase();

async function saveProject(args, progress) {
  // Everything that can be checked here is checked before the first write.
  const [body, video, cover] = await Promise.all([
    bodyFrom(args),
    args.videoPath ? localFile(args.videoPath, VIDEO, 'videoPath') : null,
    args.coverPath ? localFile(args.coverPath, COVER, 'coverPath') : null,
  ]);
  if (!args.contentId && !args.title?.trim()) throw new Error('เนื้อหาใหม่ต้องมี title');
  if (args.title && [...args.title.trim()].length > 300)
    throw new Error('title ยาวเกิน 300 ตัวอักษร');

  const client = createClient();
  progress('ปลุกเซิร์ฟเวอร์');
  await client.wake();

  let categoryId;
  if (args.category) {
    const categories = await client.listCategories();
    categoryId = categories.find((c) => same(c.name, args.category))?.id;
    if (!categoryId) {
      const names = categories.map((c) => c.name).join(', ') || '(ยังไม่มี)';
      throw new Error(`ไม่มีหมวดหมู่ "${args.category}" ที่มีอยู่: ${names}`);
    }
  }

  let id = args.contentId;
  const done = [];
  if (id) {
    const old = await client.getContent(id);
    const input = { title: args.title ?? old.title, body: body ?? old.body };
    // categoryId is left out when not asked for: the API then keeps the current one.
    if (categoryId) input.categoryId = categoryId;
    if (input.title !== old.title || input.body !== old.body || categoryId) {
      await client.updateContent(id, input);
      done.push('แก้ข้อความแล้ว');
    }
  } else {
    const twin = (await client.listContents()).find((c) => same(c.title, args.title));
    if (twin) {
      throw new Error(
        `มีเนื้อหาชื่อนี้อยู่แล้ว (contentId ${twin.id}, ${twin.videoCount} วิดีโอ) ไม่ได้บันทึกอะไร ` +
          'ถ้าจะแก้อันเดิม เรียกใหม่พร้อม contentId นี้',
      );
    }
    const input = { title: args.title, body: body ?? '' };
    if (categoryId) input.categoryId = categoryId;
    id = (await client.createContent(input)).id;
    done.push('สร้างเนื้อหาแล้ว');
  }

  try {
    if (cover) {
      progress('อัปโหลดภาพปก');
      await client.uploadCover(id, cover);
      done.push('ตั้งภาพปกแล้ว');
    }
    if (video) {
      // Same byte size = the same render, sent before: a retry must not attach it twice.
      const videos = await client.listVideos(id);
      if (videos.some((v) => v.sizeBytes === video.size)) {
        done.push('วิดีโอนี้มีอยู่แล้ว ไม่ได้อัปซ้ำ');
      } else {
        progress('อัปโหลดวิดีโอ');
        await client.uploadVideo(id, video, args.videoName?.trim() || basename(video.path));
        done.push(`แนบวิดีโอแล้ว (รวม ${videos.length + 1} วิดีโอ)`);
      }
    }
  } catch (error) {
    throw new Error(
      `ทำไม่ครบ: ${error.message}\nที่เสร็จแล้ว: ${done.join(', ') || '-'}\n` +
        `ลองต่อได้โดยเรียกใหม่พร้อม contentId ${id}`,
    );
  }
  return { contentId: id, url: client.editorURL(id), done };
}

const string = (description) => ({ type: 'string', description });
const readOnly = { readOnlyHint: true, openWorldHint: false };

export const tools = [
  {
    name: 'save_project',
    description:
      'บันทึกงานที่เสร็จแล้วลงคลังเนื้อหา infu ในครั้งเดียว: หัวข้อ ข้อความโพสต์ ภาพปก และวิดีโอ ' +
      'ไม่มี contentId = สร้างใหม่ (ถ้าชื่อซ้ำจะไม่บันทึก แต่บอก contentId เดิม) มี contentId = แก้อันเดิม เฉพาะช่องที่ส่งมา ' +
      'ภาพปกใหม่แทนที่ภาพเดิม ส่วนวิดีโอใหม่เพิ่มเข้าไปโดยไม่ลบของเก่า',
    inputSchema: {
      type: 'object',
      properties: {
        title: string('หัวข้อ ไม่เกิน 300 ตัวอักษร'),
        body: string('ข้อความโพสต์'),
        bodyPath: string(
          'path เต็มของไฟล์ .md/.txt แทน body บรรทัด "# หัวข้อ" บนสุดและเครื่องหมาย Markdown จะถูกตัดออก',
        ),
        coverPath: string('path เต็มของภาพปก JPG/PNG/WebP ไม่เกิน 10 MB'),
        videoPath: string('path เต็มของวิดีโอ MP4/MOV/WebM ไม่เกิน 1 GB'),
        videoName: string('ชื่อไฟล์วิดีโอที่แสดงใน infu ถ้าไม่ใส่ใช้ชื่อไฟล์เดิม'),
        category: string('ชื่อหมวดหมู่ที่มีอยู่แล้ว'),
        contentId: string('id ของเนื้อหาเดิมที่จะแก้'),
      },
      additionalProperties: false,
    },
    annotations: { readOnlyHint: false, destructiveHint: true, openWorldHint: false },
    run: saveProject,
  },
  {
    name: 'list_contents',
    description: 'ดูรายการเนื้อหาในคลัง infu กรองด้วยคำในหัวข้อได้',
    inputSchema: {
      type: 'object',
      properties: { query: string('คำที่อยู่ในหัวข้อ') },
      additionalProperties: false,
    },
    annotations: readOnly,
    run: async ({ query = '' }) => {
      const client = createClient();
      await client.wake();
      const wanted = query.trim().toLowerCase();
      return (await client.listContents())
        .filter((c) => c.title.toLowerCase().includes(wanted))
        .map((c) => ({
          contentId: c.id,
          title: c.title,
          category: c.categoryName ?? null,
          hasCover: Boolean(c.coverUrl),
          videoCount: c.videoCount,
          updatedAt: c.updatedAt,
        }));
    },
  },
  {
    name: 'get_content',
    description: 'อ่านเนื้อหาหนึ่งรายการ: ข้อความเต็มและรายชื่อวิดีโอ',
    inputSchema: {
      type: 'object',
      properties: { contentId: string('id ของเนื้อหา') },
      required: ['contentId'],
      additionalProperties: false,
    },
    annotations: readOnly,
    run: async ({ contentId }) => {
      const client = createClient();
      await client.wake();
      const [c, videos] = await Promise.all([
        client.getContent(contentId),
        client.listVideos(contentId),
      ]);
      // Presigned links are left out: they open the files without a login.
      return {
        contentId: c.id,
        url: client.editorURL(c.id),
        title: c.title,
        body: c.body,
        category: c.categoryName ?? null,
        hasCover: Boolean(c.coverUrl),
        videos: videos.map((v) => ({ filename: v.filename, sizeBytes: v.sizeBytes })),
      };
    },
  },
  {
    name: 'list_categories',
    description: 'ดูหมวดหมู่ทั้งหมดในคลัง infu',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
    annotations: readOnly,
    run: async () => {
      const client = createClient();
      await client.wake();
      return (await client.listCategories()).map((c) => ({
        name: c.name,
        contentCount: c.contentCount,
      }));
    },
  },
];

// checkArgs covers the part of JSON Schema the tools above use.
export function checkArgs(schema, args) {
  for (const [key, value] of Object.entries(args)) {
    if (!Object.hasOwn(schema.properties, key)) throw new Error(`ไม่รู้จักช่อง ${key}`);
    if (typeof value !== 'string') throw new Error(`${key} ต้องเป็นข้อความ`);
  }
  for (const key of schema.required ?? []) if (!args[key]) throw new Error(`ต้องมี ${key}`);
}
