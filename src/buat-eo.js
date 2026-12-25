// Membuat akun event organizer baru: npm run buat-eo -- "Nama EO" email@contoh.com
import fs from 'node:fs';
import path from 'node:path';
import { openDb } from './db.js';
import { hashPassword, token } from './security.js';

const [name, email] = process.argv.slice(2);
if (!name || !/^\S+@\S+\.\S+$/.test(email ?? '')) {
  console.error('Cara pakai: npm run buat-eo -- "Nama EO" email@contoh.com');
  process.exit(1);
}
const dir = process.env.DATA_DIR ?? 'data';
fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
const db = openDb(path.join(dir, 'pantau.db'));
if (db.get('SELECT 1 FROM users WHERE email = ?', email.toLowerCase())) {
  console.error('Email sudah dipakai');
  process.exit(1);
}
const pw = token().slice(0, 14);
db.tx(() => {
  const org = db.insert('INSERT INTO orgs (name) VALUES (?)', name);
  db.run(`INSERT INTO users (org_id, role, name, email, pass) VALUES (?,'eo',?,?,?)`, org, name, email.toLowerCase(), hashPassword(pw));
});
console.log(`Akun EO dibuat.\nEmail: ${email.toLowerCase()}\nKata sandi: ${pw}\n(Kata sandi hanya ditampilkan sekali.)`);
