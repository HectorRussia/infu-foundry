# Deployment plan — Infu Foundry

สถานะ: **Go ย้ายจาก Render Free มา Cloudflare Containers แล้ว** (2026-12-31, Workers Paid) ผลทดสอบอยู่ใน [Validation](validation.md)
เว็บ: https://infu-foundry.ponkrit-wo.workers.dev

## สรุปการตัดสินใจ

| ส่วน                     | ที่อยู่                                                      |
| ------------------------ | ------------------------------------------------------------ |
| หน้าเว็บ (static export) | Cloudflare Workers Static Assets                             |
| Gateway `/api/*`         | Cloudflare Worker                                            |
| Go API                   | **Cloudflare Containers** (`lite`, 1 instance, APAC)         |
| PostgreSQL               | Neon Free (AWS Singapore)                                    |
| ไฟล์ / วิดีโอ            | Cloudflare R2 — ดู [video-upload-plan](video-upload-plan.md) |
| ทางย้อนกลับ              | Go บน Render Free (`render.yaml`, `wrangler.jsonc`)          |

```text
Browser → Cloudflare Worker ─┬─ Static Assets (Next.js export)
                             └─ /api/* → Go Container → Neon (pooled URL)
```

## ทำไมย้ายออกจาก Render Free

- ตั้งแต่ 2026-11-14 production เข้าไม่ได้เป็นช่วง ๆ: `/api/v1/auth/me` ตอบ 429 ทั้งที่ Go ไม่ได้ตอบเอง
  - `x-render-routing: hibernate-rate-limited`: service หลับ และ Render ไม่ยอมให้ request จาก Worker ปลุก
  - `Cf-Mitigated: challenge`: Cloudflare หน้า Render ส่งหน้ายืนยันตัวตนกลับมา ซึ่ง Worker ผ่านไม่ได้
- Retry ใน Worker แก้ challenge ไม่ได้ ส่วน ping กันหลับก็ไม่รับประกัน เพราะเคยโดนตอน API ตื่นอยู่
- Container ไม่มี URL สาธารณะ Worker เรียกภายใน Cloudflare ตรง ๆ จึงไม่ผ่านหน้าด่านของ Render อีก
- Worker เป็นตัวส่งต่อ `/api/*` ทำให้ browser ยังเรียก same-origin `/api/v1`
  หน้าเว็บ, Go และ Neon ไม่ต้องแก้ และไม่ต้องเปิด CORS ใน production

## ค่าใช้จ่าย

ตรวจกับ [Containers pricing](https://developers.cloudflare.com/containers/pricing/) วันที่ 2026-12-31

- Workers Paid $5/เดือนต่อ account ใช้ร่วมกันได้หลายโปรเจกต์
- รวม memory 25 GiB-ชั่วโมง, CPU 375 vCPU-นาที, disk 200 GB-ชั่วโมงต่อเดือน
  `lite` (1/16 vCPU, 256 MiB, 2 GB) จึงตื่นได้ราว 100 ชั่วโมงต่อเดือนก่อนคิดเพิ่ม
- Container หลับหลังไม่มี request 10 นาที ตอนหลับไม่คิดเงิน
- ถ้าตื่นตลอดเดือน ส่วนเกินของ memory กับ disk ราว $1.7; รวม CPU เต็มตลอดเดือนด้วยไม่เกินราว $4.5
  (คำนวณจากราคาในหน้านั้น ไม่รวม egress, Durable Object และภาษี)
- **Workers spending limit ครอบคลุมเฉพาะ request และ CPU ของ Worker** หน้า docs ไม่ได้ระบุว่าคุม Containers
  ให้ดูยอดใน Billing ช่วงสัปดาห์แรก

## CI ก่อนรวมเข้า main

Workflow `CI` รัน job `check` บน pull request และบน push ขึ้น `main` รายละเอียดอยู่ใน [Architecture](architecture.md)
ก่อนเปิด branch protection ให้ require status check ชื่อ **`check`**
(Settings → Branches หรือ Rules → Require status checks → ค้น `check`)

CI ไม่ deploy Worker, ไม่ build Docker image, ไม่สั่ง Render และไม่รัน migration
Production เปลี่ยนเมื่อรัน `pnpm deploy:cloudflare` เท่านั้น
การเปิด required check ไม่ได้แทนการอนุมัติ migration บน Neon

## เงื่อนไขก่อน deploy

1. ~~มี authentication จริง~~ — ทำแล้ว: login + session cookie, content routes ต้อง login
2. Neon มี migration ล่าสุด (`pnpm db:up` จากเครื่องด้วย direct URL) และบัญชีผู้ใช้จาก `pnpm db:create-user`
   ถ้าโค้ดที่จะเข้า `main` อ่านตารางหรือคอลัมน์ของ migration นั้น ต้อง `db:up` ก่อน merge
   ทั้ง `pnpm deploy:cloudflare` และ Render (ที่ยัง deploy เองจาก `main`) ไม่รัน migration ให้
   ลำดับสำหรับ agent อยู่ใน [.cursor/rules/database-migrations.mdc](../.cursor/rules/database-migrations.mdc)
   หมวดหมู่ (`add_categories`) เป็นตารางใหม่ที่ API join ทันที ต้อง `db:up` ก่อนที่ Render จะได้โค้ดนี้
   ตารางเปล่าเพิ่มเข้าไปขณะ API เก่ายังรันอยู่ได้ แต่ถ้า deploy ก่อน migration คลังเนื้อหาและ editor จะโหลดไม่ได้
   ลำดับคลัง (`add_content_order`, หลัง `add_categories`) เพิ่ม `pinned` กับ `sort_key` ที่ API อ่านทันที ต้อง `db:up` ก่อนโค้ดนี้ขึ้น Render เช่นกัน
   คอลัมน์เพิ่มขณะ API เก่ายังรันอยู่ได้ (trigger จัด sort_key ให้แถวใหม่) แต่ถ้า deploy ก่อน migration คลังและ editor จะโหลดไม่ได้

## Deploy production

ต้องมี: Docker Desktop เปิดอยู่ (`docker info` ผ่าน) และ `wrangler login` แล้ว
Wrangler build image จาก `apps/api/Dockerfile` ในเครื่องและ push ให้เอง

```powershell
pnpm --filter @infu-foundry/gateway exec wrangler login   # ครั้งแรกหรือเมื่อ session หมดอายุ
pnpm deploy:cloudflare                                    # build เว็บ + image แล้ว deploy ด้วย wrangler.containers.jsonc
```

- **Merge เข้า `main` ไม่ทำให้ API บน production เปลี่ยนอีกแล้ว** ต้องรัน `pnpm deploy:cloudflare` เสมอ
  ทั้งงานหน้าเว็บและงาน Go เพราะ deploy ไปพร้อมกัน
- API มี instance เดียว ตอนเปลี่ยน image คำขอช่วงสั้น ๆ อาจช้าหรือได้ 503
- Migration ไม่รันตอน deploy; รันจากเครื่องด้วย `MIGRATION_DATABASE_URL` ก่อน deploy โค้ดที่อ่าน schema ใหม่
- Production build ต้อง **ไม่ตั้ง** `NEXT_PUBLIC_API_BASE_URL` เพื่อเรียก same-origin `/api/v1`

### ค่าที่ Container ใช้

| ชื่อ                                         | ที่ตั้ง                                       |
| -------------------------------------------- | --------------------------------------------- |
| `DATABASE_URL` (Neon **pooled** URL)         | Worker secret                                 |
| `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`   | Worker secret (token `infu-prod`)             |
| `R2_ACCOUNT_ID`, `R2_BUCKET=infu-media-prod` | `vars` ใน `wrangler.containers.jsonc`         |
| `APP_ENV=production`, `PORT=8080`            | `apps/gateway/src/container-env.ts`           |
| `GATEWAY_SECRET`                             | ไม่ส่งเข้า Container ใช้เฉพาะตอนย้อนไป Render |

- ตั้ง secret ด้วย `wrangler secret put <ชื่อ> --config wrangler.containers.jsonc` เท่านั้น ห้ามใส่ในไฟล์ config
- ชื่อใน `secrets.required` ที่ยังไม่ได้ตั้งทำให้ deploy ล้ม แทนที่จะได้ API ที่ไม่มีฐานข้อมูล
- Go จึงเขียน log เตือนว่าไม่มี `GATEWAY_SECRET` ตอนเริ่ม ใน Container ไม่ใช่ปัญหาเพราะไม่มี URL สาธารณะ
- Container อ่านค่าตอน start เท่านั้น เปลี่ยน secret แล้วมีผลเมื่อ container เริ่มใหม่

### วิธีที่ใช้ย้ายครั้งแรกโดยไม่ให้เว็บหยุด

ข้อ 1–3 ทำแล้ว 2026-12-31 เก็บไว้ใช้ถ้าต้องสร้าง container application ใหม่

1. ตั้ง secret 3 ตัวข้างบน (Worker เดิมยังไม่ใช้ค่าเหล่านี้)
2. Deploy โดยยังส่ง `/api/*` ไป Render ระหว่างที่ Cloudflare เตรียม image:
   `wrangler deploy --config wrangler.containers.jsonc --var API_ORIGIN:https://infu-foundry-api.onrender.com`
3. ดู `wrangler containers list` จนพร้อม แล้ว `pnpm deploy:cloudflare` เพื่อตัดมาใช้ Container
   (รอบจริงขึ้น `ready` ภายในไม่กี่นาที; `wrangler containers info` พิมพ์ผลแล้วค้าง กด Ctrl+C ได้)
4. ตรวจ `/api/v1/health`, login, คลังเนื้อหา, วิดีโอ และปลุกหลังหลับเกิน 10 นาทีผ่านโดเมนจริง
5. เปิด Render ทิ้งไว้จนใช้จริงได้ราว 1–2 สัปดาห์ แล้วค่อยลบพร้อม `render.yaml`

## ย้อนกลับไป Render

```powershell
pnpm --filter @infu-foundry/web build
pnpm --filter @infu-foundry/gateway run deploy:render
```

- ใช้ `apps/gateway/wrangler.jsonc` ซึ่งตั้ง `API_ORIGIN` และใช้ Worker secret `GATEWAY_SECRET` ที่มีอยู่แล้ว
  Worker แนบ `X-Gateway-Secret` ทุก request และ Go บน Render ตอบ 404 ถ้าไม่ตรง (ยกเว้น health)
- ยังไม่เคยรัน `deploy:render` หลังย้าย ถ้าไม่ผ่าน ใช้คำสั่งในข้อ 2 ของการย้ายครั้งแรก ซึ่งใช้จริงแล้วแต่ต้องเปิด Docker
- ข้อมูลไม่หาย เพราะทั้งสองที่ใช้ Neon และ R2 ก้อนเดียวกัน แต่ปัญหา 429 จะกลับมา
  ปลุกได้โดยเปิด https://infu-foundry-api.onrender.com/api/v1/health ใน browser
- ระหว่างที่ service ยังอยู่ Render ยัง deploy เองเมื่อ `apps/api/**` เข้า `main`
  env บน Render: `DATABASE_URL` (pooled), `GATEWAY_SECRET`, `R2_*` (ค่าอยู่ใน `.env.render` ที่ gitignored)

## ข้อจำกัดที่ยอมรับ

- หลังหลับ request แรกช้า: container เริ่มครั้งแรกบน production ใช้ 2.6 วินาที ยังไม่ได้วัดการปลุกหลังหลับ
- Login ใช้ bcrypt: จำลอง `lite` ในเครื่องได้ราว 2.7 วินาที แต่บน Cloudflare วัดได้ 0.4 วินาที จึงใช้ `lite` ต่อ
- ตัวนับ login ผิดเก็บในหน่วยความจำ จึงเริ่มนับใหม่เมื่อ container หลับ
