# Infu Foundry

A creative workspace for organizing ideas and content — from first draft to published work.

## สถานะของรอบนี้

คลังเนื้อหาส่วนตัวบน Neon: ตาราง `users` / `contents` / `sessions` / `media` / `categories`, Content API และหน้า editor/คลังเนื้อหา
ผู้ใช้ทุกคนเห็นเนื้อหาทั้งหมดร่วมกัน (`author_id` บันทึกแค่ผู้เขียน) ใช้หมวดหมู่ชุดเดียวกัน (หนึ่งเนื้อหาอยู่ได้หนึ่งหมวด ไม่บังคับ) และจัดลำดับร่วมกัน (ปักหมุด + ลากเรียง) ยังไม่มีการเรียก AI ภายนอก
Login จริงด้วย email/password (ไม่มีการสมัคร บัญชีสร้างด้วย `pnpm db:create-user`) และ session cookie จาก Go
แนบวิดีโอ (MP4/MOV/WebM ≤ 1 GB) เข้ากับเนื้อหา ไฟล์เก็บใน Cloudflare R2 — ดู [Video upload plan](docs/video-upload-plan.md)

## เริ่มพัฒนาในเครื่อง

ต้องมี Node.js 24 ขึ้นไป, pnpm 10.32.1 และ Go 1.26 ขึ้นไป
โปรเจกต์ pin toolchain `go1.26.10` ใน go.mod; Go launcher รุ่นเก่าที่เปิด `GOTOOLCHAIN=auto`
จะดาวน์โหลด toolchain นี้เมื่อรันคำสั่งจาก `apps/api` หรือผ่าน pnpm scripts โดยไม่เปลี่ยน Go ที่ติดตั้งทั้งเครื่อง

```powershell
pnpm install --frozen-lockfile
pnpm dev
```

เปิด http://localhost:3000 — API อยู่ที่ http://localhost:8080/api/v1/health
คำสั่งนี้ไม่ต้องมี Docker, Cloudflare account หรือ Neon database
กด Ctrl+C เพื่อหยุดทั้งสอง process ถ้าแก้ Go ให้หยุดแล้วรันใหม่ (ยังไม่มี Go hot reload)
ฝั่ง Next.js มี hot reload ตามปกติ

| คำสั่ง                    | หน้าที่                                                                                  |
| ------------------------- | ---------------------------------------------------------------------------------------- |
| `pnpm dev`                | Build และรัน Go พร้อม Next.js dev server                                                 |
| `pnpm dev:web`            | รัน frontend อย่างเดียว                                                                  |
| `pnpm dev:api`            | Build และรัน Go อย่างเดียว                                                               |
| `pnpm check`              | ESLint, TypeScript, MCP tests, Go vet และ Go tests                                       |
| `pnpm build`              | Export หน้าเว็บ, build Go binary และ bundle Worker แบบ dry-run                           |
| `pnpm preview:cloudflare` | Build เว็บและรัน Workers + Container ในเครื่องที่ port 8787                              |
| `pnpm preview:assets`     | ตรวจ Worker/static assets บน Windows โดยไม่รัน Container; API จะแสดงว่าเชื่อมต่อไม่ได้   |
| `pnpm deploy:cloudflare`  | Build เว็บและ image ของ Go แล้ว deploy production (ต้องเปิด Docker และ `wrangler login`) |

`pnpm build` ไม่ deploy และไม่ยืนยันว่า Docker image หรือ Containers รันได้จริง
ใช้คำสั่ง preview เพื่อตรวจการทำงานครบเส้นทาง
Web build มีขั้นตอนแก้ชื่อไฟล์ RSC ที่ Next.js static export บน Windows สร้างไม่ตรงกับ client navigation
โดยเพิ่ม aliases ใน output อัตโนมัติ รายละเอียดอยู่ใน Architecture

## หน้าตัวอย่าง

- `/` หน้าแรกเป็นการ์ด Login เดี่ยว ไม่มี sidebar หรือหน้าภาพรวม
- `/login/` เข้าสู่ระบบด้วยบัญชีที่สร้างไว้ล่วงหน้า
- `/contents/` คลังเนื้อหาที่ทุกบัญชีเห็นร่วมกัน แสดงเป็นการ์ดพร้อมภาพปก (หรือปกข้อความ) กรองตามหมวดหมู่ได้ รวมถึง “ไม่มีหมวดหมู่” และสร้าง เปลี่ยนชื่อ หรือลบหมวดได้จากหน้านี้ (ลบหมวดไม่ลบเนื้อหา) ปักหมุดให้อยู่บนสุด และลากหรือกดลูกศรเพื่อจัดลำดับ (ลำดับเดียวกันทุกบัญชี แม้ตอนกรองหมวด) — วิดีโอดูในหน้าเนื้อหา
- `/videos/` รายการทั้งหมด: แกลเลอรีวิดีโอทุกตัวพร้อมหัวข้อเนื้อหาและปุ่มดาวน์โหลด กดหัวข้อเพื่อเปิด editor
- `/contents/editor/` เขียน แก้ไข ลบ และคัดลอกเนื้อหา (`?id=` สำหรับเนื้อหาเดิม) เลือกหมวดหมู่หรือสร้างหมวดใหม่ได้ (บันทึกพร้อมเนื้อหา) ตั้งภาพปก (JPG/PNG/WebP ≤ 10 MB) ลากจัดตำแหน่งครอปและดาวน์โหลดภาพปกได้ และแนบ/เล่น/ดาวน์โหลด/ลบวิดีโอหลังบันทึกแล้ว (ลบเนื้อหา = ย้ายไปถังขยะ; ลบวิดีโอ = ลบถาวรทันที)
- `/trash/` ถังขยะ: เนื้อหาที่ลบแล้ว กู้คืน ลบถาวร หรือล้างถังทั้งหมด (ลบถาวรจะลบภาพปกและวิดีโอใน R2 แล้วลบแถวใน Neon จริง; ไม่มีการล้างอัตโนมัติ)

UI ใช้ Tailwind CSS ธีมมืด ออกแบบสำหรับมือถือเป็นหลัก: ช่องกรอกขนาด 16px ขึ้นไป
และปุ่มคัดลอก/บันทึกที่เข้าถึงได้จากด้านล่างหน้าจอ ภายในมีเพียงคลังเนื้อหาและพื้นที่เขียน
การยืนยัน (ลบหมวด ย้ายไปถังขยะ ลบภาพปก ลบวิดีโอ ลบถาวร ล้างถังขยะ) ใช้ไดอะล็อกในแอป ไม่ใช้กล่องของเบราว์เซอร์
หน้า Login ไม่มี sidebar; ภายในมี sidebar บน desktop และเมนูพับได้บนมือถือ ไม่มี dashboard หรือ bottom navigation
`/login/` ยังเปิดหน้า Login เดียวกับหน้าแรกได้
Go ตรวจ session จาก cookie `infu_session` (HttpOnly, SameSite=Lax, Secure บน production, อายุ 30 วัน)
เปิด workspace โดยไม่มี session จะถูกพากลับ `/login/`

### บัญชีผู้ใช้

ไม่มีหน้าสมัคร สร้างหรือเปลี่ยนรหัสด้วยคำสั่งนี้ (รหัสผ่านอ่านจาก stdin เก็บเป็น bcrypt hash):

```powershell
pnpm db:create-user -email someone@example.com -name Someone
pnpm db:create-user -email someone@example.com -reset
```

Editor บันทึกลง Neon ผ่าน Go API เมื่อกดบันทึก ข้อความที่ยังไม่บันทึกอยู่ในหน้านั้นจนกว่าจะออกหรือ refresh
การคัดลอกต้องใช้ browser ที่รองรับ Clipboard API บน localhost หรือ HTTPS

## โครงสร้าง

```text
apps/web/         Next.js static frontend
apps/api/         Go HTTP server และ Dockerfile
apps/gateway/     Cloudflare Worker, Container lifecycle และ static asset routing
apps/mcp/         MCP server ในเครื่อง ให้ Claude บันทึกงานที่เสร็จแล้วลงคลังเนื้อหา
contracts/       OpenAPI ของ endpoint ที่ทำจริงแล้ว
docs/            ข้อตกลงสถาปัตยกรรมและผลตรวจรับ
scripts/         Node.js scripts สำหรับ Windows/macOS/Linux
.github/         GitHub Actions (job `check`) และ Dependabot
.cursor/rules/   กติกา Cursor แยกตามหัวข้อ (สารบัญอยู่ที่ CLAUDE.md)
render.yaml      Render Blueprint ของ Go API (ทางย้อนกลับ)
CLAUDE.md        สารบัญกติกาสำหรับ AI agents (AGENTS.md ชี้มาที่ไฟล์นี้)
```

อ่านรายละเอียดและข้อตกลงรอบถัดไปใน [Architecture](docs/architecture.md)
การ deploy (Cloudflare Workers + Containers) และวิธีย้อนกลับไป Render อยู่ใน [Deployment plan](docs/deployment.md)

## MCP: บันทึกงานลงคลังจาก Claude

`apps/mcp` เป็น MCP server แบบ stdio ที่รันในเครื่อง เรียก API เดียวกับหน้าเว็บด้วย session ของผู้ใช้
ไม่ต้องติดตั้ง package เพิ่ม ไม่ใช้ key ของ Neon หรือ R2 และไม่มีเครื่องมือลบเนื้อหา

1. เข้าสู่ระบบครั้งแรก และทำซ้ำเมื่อ session ครบ 30 วัน: `node apps/mcp/login.mjs`
   รหัสผ่านไม่ถูกเก็บ มีเพียง session ใน `~/.infu-foundry/session.json` นอก repo (ถือเป็นความลับ)
2. ในโปรเจกต์ที่ทำคลิป ใส่ `.mcp.json` แล้วเปิด session ใหม่และกดอนุญาต

```json
{
  "mcpServers": {
    "infu-foundry": { "command": "node", "args": ["E:/infu_system/apps/mcp/server.mjs"] }
  }
}
```

| เครื่องมือ        | หน้าที่                                                                     |
| ----------------- | --------------------------------------------------------------------------- |
| `save_project`    | บันทึกหัวข้อ ข้อความโพสต์ ภาพปก และวิดีโอในครั้งเดียว ชื่อซ้ำจะไม่สร้างใหม่ |
| `list_contents`   | ดูรายการเนื้อหา กรองด้วยคำในหัวข้อได้                                       |
| `get_content`     | อ่านข้อความเต็มและรายชื่อวิดีโอของเนื้อหาหนึ่งรายการ                        |
| `list_categories` | ดูหมวดหมู่                                                                  |

ค่าเริ่มต้นชี้ไปเว็บจริง ตั้ง `INFU_URL=http://localhost:8080` เพื่อใช้ API ในเครื่อง (ยังเป็นฐานข้อมูล Neon เดียวกับของจริง)

## Backend stack และฐานข้อมูล

- Fiber v3.6.1: routes, middleware, error handling และ graceful shutdown
- GORM v1.31.2 + PostgreSQL driver v1.6.3: optional connection layer, ไม่มี AutoMigrate
- Goose v3.29.0: SQL migrations แยกเป็นคำสั่ง ไม่รันเมื่อเปิด API

หากไม่ตั้ง `DATABASE_URL` API จะรัน health-only ได้ตามเดิม เมื่อกำหนดแล้วจะเชื่อมและ ping
PostgreSQL ภายใน 5 วินาทีก่อนเริ่มรับ request; ถ้าเชื่อมไม่ได้จะหยุดพร้อม error ที่ไม่แสดง DSN/password
Connection pool จำกัด 5 connections, idle 2, idle timeout 5 นาที และ lifetime 30 นาที
GORM ใช้ simple protocol เพื่อไม่ผูก prepared statement cache กับ session ของ pooled connection

| คำสั่ง                        | หน้าที่                                 |
| ----------------------------- | --------------------------------------- |
| `pnpm db:create create_users` | สร้าง template SQL สำหรับเติมและ review |
| `pnpm db:status`              | ดูสถานะ migrations                      |
| `pnpm db:up`                  | ใช้ migrations ที่ยังไม่ได้รัน          |
| `pnpm db:down`                | ย้อนกลับ migration ล่าสุดหนึ่งรายการ    |

ตั้ง `MIGRATION_DATABASE_URL` เป็น **direct URL** สำหรับ migration โดยเฉพาะ; URL สำหรับ runtime
ใน `DATABASE_URL` สามารถเป็น pooled URL ได้ คำสั่ง migration ไม่ fallback ไปใช้ runtime URL
รายละเอียดอยู่ใน [Migrations](apps/api/migrations/README.md)
Migrations สร้างตาราง `users`, `contents`, `sessions`, `media` และ `categories` (เนื้อหาอยู่ได้หมวดเดียวผ่าน `content_categories`)

### เชื่อม Neon ในเครื่อง

1. คัดลอก `apps/api/.env.example` เป็น `apps/api/.env` (gitignored)
2. Neon > Connect: เปิด Connection pooling → `DATABASE_URL`; ปิด → `MIGRATION_DATABASE_URL`
3. `pnpm db:up` แล้วสร้างบัญชีด้วย `pnpm db:create-user`
4. `pnpm dev` แล้วดู log ว่า `database connected`

## Environment variables

ไม่ต้องสร้างไฟล์ environment เพื่อรันตามค่าเริ่มต้น

| ส่วน | ตัวแปร                                                                   | ค่าเริ่มต้น / วิธีใช้                                 |
| ---- | ------------------------------------------------------------------------ | ----------------------------------------------------- |
| Web  | `NEXT_PUBLIC_API_BASE_URL`                                               | dev: `http://localhost:8080/api/v1`; build: `/api/v1` |
| Go   | `PORT`                                                                   | `8080`                                                |
| Go   | `APP_ENV`                                                                | `development`; Container ตั้งเป็น `production`        |
| Go   | `R2_ACCOUNT_ID`, `R2_BUCKET`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY` | ครบทั้ง 4 ตัว = เปิดอัปโหลดวิดีโอ; ไม่ครบ = ปิด       |

- Web อ่าน `.env.local` ของ Next.js ได้ ใช้ `.env.example` เป็นตัวอย่าง
- pnpm scripts ของ API (`dev`, `dev:api`, `db:*`) โหลด `apps/api/.env` ให้ ค่าที่ตั้งใน shell มีลำดับก่อน; Go binary เองไม่อ่าน `.env`
- `pnpm dev` กำหนด Go port 8080 และ development mode ให้ตรงกับ frontend
- หากต้องปรับ Go port ให้ใช้ `pnpm dev:api` และ `pnpm dev:web` แยก terminal พร้อมปรับ web API URL
- Production build ต้องปล่อย `NEXT_PUBLIC_API_BASE_URL` ว่าง/ไม่ตั้ง เพื่อเรียก same-origin gateway ห้ามนำ local override ไปใช้ build สำหรับ deploy
- ตัวแปร `NEXT_PUBLIC_*` ถูกใส่ใน browser bundle จึงห้ามใช้เก็บ secrets
- `DATABASE_URL` เป็น optional สำหรับ runtime; `MIGRATION_DATABASE_URL` ใช้เฉพาะ migration command เมื่อมี SQL files ทั้งสองต้องเก็บเป็น server-side secrets

ตัวอย่างรัน Go แยกด้วย PowerShell:

```powershell
$env:PORT = '8080'
$env:APP_ENV = 'development'
pnpm dev:api
```

## Cloudflare local preview

1. ใช้ Linux/macOS หรือ WSL บน Windows: Wrangler รุ่นนี้ยังไม่รองรับ local Containers บน Windows native; เปิด Docker engine และตรวจ `docker info` ให้ผ่าน
2. ปิด local web API override ถ้ามีใน `.env.local`
3. รัน `pnpm preview:cloudflare`
4. เปิด http://localhost:8787 และ http://localhost:8787/api/v1/health
5. ทดสอบ refresh `/login/`, `/contents/`, `/contents/editor/` และตรวจว่า URL ที่ไม่มีคืน 404

การเริ่ม Container ครั้งแรกอาจใช้เวลา หน้าเว็บมีปุ่มตรวจ API ซ้ำได้
API routing ส่ง 503 พร้อม `Retry-After` เมื่อ backend ยังไม่พร้อม
ถ้า Docker engine ไม่ทำงาน การทดสอบ Container จะยังทำไม่ได้ ถึงแม้ build และ typecheck ผ่านแล้ว

สำหรับ Windows ที่ยังไม่พร้อมใช้ WSL ให้ใช้ `pnpm dev` ทำงานตามปกติ หรือ `pnpm preview:assets`
เพื่อตรวจ production HTML/JS และ 404 ผ่าน Workers runtime จริง โดย API ในโหมด assets จะคืน 503
โหมดนี้สร้าง config ชั่วคราวใน `.wrangler/` ที่ Git ignore และไม่เปลี่ยน production configuration
หากจะใช้ WSL ให้ติดตั้ง Node/pnpm/Go และ dependencies ในสภาพแวดล้อม Linux แยกจาก Windows

Deploy จริงใช้ Workers Paid และต้องเปิด Docker ในเครื่อง ขั้นตอนอยู่ใน [Deployment plan](docs/deployment.md)

## การตรวจรับ

```powershell
pnpm check
pnpm build
```

GitHub Actions รันสองคำสั่งนี้บน pull request ทุกฐานและบน push ขึ้น `main`
workflow ชื่อ `CI` (`.github/workflows/ci.yml`) มี job เดียวชื่อ `check`
ตั้ง branch protection ของ `main` ให้ต้องผ่าน status check ชื่อ **`check`**
CI ไม่ใช้ secret และไม่เชื่อม Cloudflare, Neon หรือ R2

จากนั้นตรวจหน้าจอ desktop/mobile และ health API ที่ `/api/v1/health` (ไม่มีการ์ดสถานะ API บนหน้าเว็บแล้ว)
Go tests ตรวจ HTTP boundary: health, unknown path, unsupported method และ CORS ของ local development
ผลการตรวจในสภาพแวดล้อมเริ่มต้นอยู่ใน [Validation](docs/validation.md)

## แหล่งอ้างอิง

- [Next.js static export](https://nextjs.org/docs/app/guides/static-exports)
- [Cloudflare static frontend + container backend](https://developers.cloudflare.com/containers/examples/container-backend/)
- [Cloudflare Containers](https://developers.cloudflare.com/containers/)
- [Fiber](https://docs.gofiber.io/)
- [GORM PostgreSQL](https://gorm.io/docs/connecting_to_the_database.html)
- [Goose](https://pressly.github.io/goose/)

Repository: [HectorRussia/infu-foundry](https://github.com/HectorRussia/infu-foundry) งานเข้า branch `main` ผ่าน pull request
แบ่ง commit ตามส่วนงานด้วย Conventional Commits เช่น `feat(api)`, `feat(web)`, `feat(gateway)` และ `docs`
กติกาสำหรับ agent อยู่ใน [CLAUDE.md](CLAUDE.md) และ [.cursor/rules/](.cursor/rules/)
