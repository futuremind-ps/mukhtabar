import { createApp } from './app.js';
import { openDb } from './db.js';
import { seedDemo } from './seed.js';

const port = Number(process.env.PORT || 4000);
const dbPath = process.env.DB_PATH || 'data/mukhtabar.db';
const db = openDb(dbPath);
if (process.env.SEED_DEMO !== '0') {
  if (seedDemo(db)) console.log('Seeded fictional demo «مختبر الشفاء (تجريبي)» at /results/mukhtabar-demo (demo@mukhtabar.app / demo1234)');
}
createApp(db).listen(port, () => console.log('Mukhtabar listening on http://localhost:' + port));
