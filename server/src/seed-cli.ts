import { openDb } from './db.js';
import { seedDemo } from './seed.js';

const db = openDb(process.env.DB_PATH || 'data/mukhtabar.db');
console.log(seedDemo(db) ? 'Demo data seeded.' : 'Database not empty — seed skipped (idempotent).');
