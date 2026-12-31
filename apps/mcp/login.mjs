// Run by a person, in a terminal: node apps/mcp/login.mjs
// Stores the 30-day session only. The password is not echoed, stored or logged.
import { createInterface } from 'node:readline/promises';
import { Writable } from 'node:stream';
import { login, sessionPath, siteURL } from './client.mjs';

if (!process.stdin.isTTY) {
  console.error('ต้องรันในเทอร์มินัลที่พิมพ์ได้');
  process.exit(1);
}
let hidden = false;
const output = new Writable({
  write(chunk, encoding, done) {
    if (!hidden) process.stdout.write(chunk, encoding);
    done();
  },
});
const prompt = createInterface({ input: process.stdin, output, terminal: true });
try {
  const site = siteURL();
  console.log(`เข้าสู่ระบบ ${site}`);
  const email = await prompt.question('อีเมล: ');
  process.stdout.write('รหัสผ่าน (ไม่แสดงบนจอ): ');
  hidden = true;
  const password = await prompt.question('');
  hidden = false;
  console.log('\nกำลังเข้าสู่ระบบ ครั้งแรกอาจรอเกือบนาที…');
  const user = await login(email.trim(), password, site);
  console.log(`เข้าสู่ระบบเป็น ${user.displayName} แล้ว session อยู่ที่ ${sessionPath()}`);
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
} finally {
  prompt.close();
}
