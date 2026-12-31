import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';

export type Db = DatabaseSync;

// Every tenant-owned table carries lab_id and every query in app.ts is scoped by it.
const MIGRATIONS: string[] = [`CREATE TABLE labs (
  id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, slug TEXT NOT NULL UNIQUE,
  city TEXT NOT NULL DEFAULT '', currency TEXT NOT NULL DEFAULT 'ILS',
  about TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE users (
  id INTEGER PRIMARY KEY AUTOINCREMENT, lab_id INTEGER NOT NULL REFERENCES labs(id),
  name TEXT NOT NULL, email TEXT NOT NULL UNIQUE, password_hash TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'owner', created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE tests_catalog (
  id INTEGER PRIMARY KEY AUTOINCREMENT, lab_id INTEGER NOT NULL REFERENCES labs(id),
  code TEXT NOT NULL, name_ar TEXT NOT NULL, name_en TEXT NOT NULL DEFAULT '',
  unit TEXT NOT NULL DEFAULT '', sample_type TEXT NOT NULL DEFAULT 'دم',
  price_minor INTEGER NOT NULL DEFAULT 0, turnaround_hours INTEGER NOT NULL DEFAULT 24,
  ranges TEXT NOT NULL DEFAULT '[]', active INTEGER NOT NULL DEFAULT 1,
  search_key TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (lab_id, code)
);
CREATE TABLE panels (
  id INTEGER PRIMARY KEY AUTOINCREMENT, lab_id INTEGER NOT NULL REFERENCES labs(id),
  name TEXT NOT NULL, test_ids TEXT NOT NULL DEFAULT '[]',
  discount_pct INTEGER NOT NULL DEFAULT 0, active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE patients (
  id INTEGER PRIMARY KEY AUTOINCREMENT, lab_id INTEGER NOT NULL REFERENCES labs(id),
  name TEXT NOT NULL, phone TEXT NOT NULL, sex TEXT NOT NULL DEFAULT 'female',
  birth_date TEXT, id_last4 TEXT NOT NULL DEFAULT '', notes TEXT NOT NULL DEFAULT '',
  search_key TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (lab_id, phone)
);
CREATE TABLE orders (
  id INTEGER PRIMARY KEY AUTOINCREMENT, lab_id INTEGER NOT NULL REFERENCES labs(id),
  patient_id INTEGER NOT NULL REFERENCES patients(id),
  doctor TEXT NOT NULL DEFAULT '', insurance_pct INTEGER NOT NULL DEFAULT 0,
  subtotal_minor INTEGER NOT NULL DEFAULT 0, discount_minor INTEGER NOT NULL DEFAULT 0,
  total_minor INTEGER NOT NULL DEFAULT 0, insurance_minor INTEGER NOT NULL DEFAULT 0,
  patient_minor INTEGER NOT NULL DEFAULT 0, paid_minor INTEGER NOT NULL DEFAULT 0,
  report_code TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'open',
  created_at TEXT NOT NULL DEFAULT (datetime('now')), UNIQUE (lab_id, report_code)
);
CREATE TABLE order_items (
  id INTEGER PRIMARY KEY AUTOINCREMENT, lab_id INTEGER NOT NULL,
  order_id INTEGER NOT NULL REFERENCES orders(id), test_id INTEGER REFERENCES tests_catalog(id),
  test_code TEXT NOT NULL, test_name TEXT NOT NULL, unit TEXT NOT NULL DEFAULT '',
  price_minor INTEGER NOT NULL DEFAULT 0, value REAL, flag TEXT NOT NULL DEFAULT '',
  delta_flag INTEGER NOT NULL DEFAULT 0, note TEXT NOT NULL DEFAULT '',
  resulted_at TEXT, validated_at TEXT
);
CREATE TABLE samples (
  id INTEGER PRIMARY KEY AUTOINCREMENT, lab_id INTEGER NOT NULL REFERENCES labs(id),
  order_id INTEGER NOT NULL REFERENCES orders(id), code TEXT NOT NULL,
  sample_type TEXT NOT NULL DEFAULT 'دم', stage TEXT NOT NULL DEFAULT 'collected',
  reject_reason TEXT NOT NULL DEFAULT '', collected_at TEXT NOT NULL DEFAULT (datetime('now')),
  reported_at TEXT, UNIQUE (lab_id, code)
);
CREATE TABLE sample_events (
  id INTEGER PRIMARY KEY AUTOINCREMENT, lab_id INTEGER NOT NULL,
  sample_id INTEGER NOT NULL REFERENCES samples(id),
  from_stage TEXT NOT NULL DEFAULT '', to_stage TEXT NOT NULL, note TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE critical_alerts (
  id INTEGER PRIMARY KEY AUTOINCREMENT, lab_id INTEGER NOT NULL,
  order_item_id INTEGER NOT NULL REFERENCES order_items(id),
  patient_name TEXT NOT NULL DEFAULT '', test_name TEXT NOT NULL DEFAULT '',
  value REAL, flag TEXT NOT NULL DEFAULT '', acknowledged_by TEXT NOT NULL DEFAULT '',
  acknowledged_at TEXT, created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE qc_runs (
  id INTEGER PRIMARY KEY AUTOINCREMENT, lab_id INTEGER NOT NULL REFERENCES labs(id),
  test_code TEXT NOT NULL, level TEXT NOT NULL DEFAULT 'normal',
  value REAL NOT NULL, mean REAL NOT NULL, sd REAL NOT NULL, z REAL NOT NULL,
  verdict TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX idx_tests_lab ON tests_catalog(lab_id);
CREATE INDEX idx_orders_lab ON orders(lab_id, patient_id);
CREATE INDEX idx_samples_lab ON samples(lab_id, stage);
CREATE INDEX idx_items_order ON order_items(order_id);
CREATE INDEX idx_qc_lab ON qc_runs(lab_id, test_code, level);

CREATE TABLE notifications (
  id INTEGER PRIMARY KEY AUTOINCREMENT, lab_id INTEGER NOT NULL,
  channel TEXT NOT NULL DEFAULT 'log', recipient TEXT NOT NULL DEFAULT '',
  template TEXT NOT NULL DEFAULT '', body TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'logged', created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE audit_log (
  id INTEGER PRIMARY KEY AUTOINCREMENT, lab_id INTEGER NOT NULL, user_id INTEGER,
  action TEXT NOT NULL, entity TEXT NOT NULL DEFAULT '', entity_id INTEGER,
  detail TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
`];

export function openDb(path: string): Db {
  if (path !== ':memory:') mkdirSync(dirname(path), { recursive: true });
  const db = new DatabaseSync(path);
  db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;');
  db.exec("CREATE TABLE IF NOT EXISTS schema_migrations (version INTEGER PRIMARY KEY, applied_at TEXT NOT NULL DEFAULT (datetime('now')))");
  const row = db.prepare('SELECT COALESCE(MAX(version),0) AS v FROM schema_migrations').get() as { v: number };
  MIGRATIONS.forEach((sql, i) => {
    const version = i + 1;
    if (version > row.v) {
      db.exec('BEGIN');
      try { db.exec(sql); db.prepare('INSERT INTO schema_migrations(version) VALUES (?)').run(version); db.exec('COMMIT'); }
      catch (e) { db.exec('ROLLBACK'); throw e; }
    }
  });
  return db;
}
