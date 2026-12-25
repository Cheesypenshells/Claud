import fs from 'node:fs';
import path from 'node:path';
import { openDb } from './db.js';
import { loadSecret } from './security.js';
import { createApp } from './app.js';

const dir = process.env.DATA_DIR ?? 'data';
const port = Number(process.env.PORT ?? 3000);
fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
createApp({ db: openDb(path.join(dir, 'pantau.db')), secret: loadSecret(dir) })
  .listen(port, () => console.log(`Buka http://localhost:${port}`));
