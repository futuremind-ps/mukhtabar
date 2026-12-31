import express, { type NextFunction, type Request, type Response } from 'express';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import QRCode from 'qrcode';
import type { Db } from './db.js';
import { hashPassword, signToken, verifyPassword, verifyToken, type TokenPayload } from './auth.js';
import { ageYears, buildCsv, canTransition, deltaCheck, flagResult, isDate, isValidPhone, isValidSlug, normalizePhone, pickRange, priceOrder, reportCode, sampleCode, searchKey, todayISO, turnaroundStats, westgardLite, zScore, FLAG_AR, SAMPLE_STAGES, SAMPLE_STAGE_AR, type RefRange } from './domain.js';

type Row = Record<string, unknown>;
const num = (v: unknown, d = 0): number => (Number.isFinite(Number(v)) ? Number(v) : d);
const int = (v: unknown, d = 0): number => Math.trunc(num(v, d));
const str = (v: unknown, d = ''): string => (typeof v === 'string' ? v.trim() : d);
const arr = (v: unknown): string[] => Array.isArray(v) ? v.map((x) => String(x)).filter(Boolean)
  : typeof v === 'string' ? v.split(/[,،]/).map((x) => x.trim()).filter(Boolean) : [];
const parseJsonArr = (v: unknown): string[] => { try { const p = JSON.parse(String(v ?? '[]')); return Array.isArray(p) ? p.map(String) : []; } catch { return []; } };

declare global { namespace Express { interface Request { auth?: TokenPayload } } }

export function createApp(db: Db) {
  const app = express();
  app.use(express.json({ limit: '1mb' }));

  const one = (sql: string, ...p: unknown[]): Row | undefined =>
    db.prepare(sql).get(...(p as never[])) as Row | undefined;
  const all = (sql: string, ...p: unknown[]): Row[] =>
    db.prepare(sql).all(...(p as never[])) as Row[];
  const run = (sql: string, ...p: unknown[]) => db.prepare(sql).run(...(p as never[]));

  // Notification channel abstraction: log-only. A WhatsApp/SMS/email provider can
  // implement this shape later; mukhtabar never claims a message was sent when logged.
  const notify = (tid: number, template: string, recipient: string, body: string) =>
    run('INSERT INTO notifications (lab_id, channel, recipient, template, body, status) VALUES (?,?,?,?,?,?)',
      tid, 'log', recipient, template, body, 'logged');
  const audit = (tid: number, userId: number | null, action: string, entity = '', entityId: number | null = null, detail = '') =>
    run('INSERT INTO audit_log (lab_id, user_id, action, entity, entity_id, detail) VALUES (?,?,?,?,?,?)',
      tid, userId, action, entity, entityId, detail);

  const tenantOf = (id: number): Row => one('SELECT * FROM labs WHERE id=?', id) ?? {};
  const pubTenant = (t: Row) => ({ id: t.id, name: t.name, slug: t.slug, city: t.city, currency: t.currency, about: t.about ?? '' });

  const requireAuth = (req: Request, res: Response, next: NextFunction) => {
    const token = (req.headers.authorization || '').replace(/^Bearer\s+/i, '');
    const payload = token ? verifyToken(token) : null;
    if (!payload) return res.status(401).json({ error: 'يلزم تسجيل الدخول' });
    req.auth = payload; next();
  };
  const tid = (req: Request): number => req.auth!.tenantId;

  // Simple in-memory rate limit for public endpoints.
  const hits = new Map<string, number[]>();
  const rateLimit = (key: string, max = 30, windowMs = 60000): boolean => {
    const now = Date.now();
    const list = (hits.get(key) ?? []).filter((t) => now - t < windowMs);
    if (list.length >= max) return false;
    list.push(now); hits.set(key, list); return true;
  };

  app.get('/api/health', (_req, res) => res.json({ ok: true, app: 'mukhtabar', version: '0.1.0' }));

  // ---------- Auth ----------
  app.post('/api/auth/register', (req, res) => {
    const tenantName = str(req.body?.tenantName); const slug = str(req.body?.slug).toLowerCase();
    const name = str(req.body?.name); const email = str(req.body?.email).toLowerCase();
    const password = str(req.body?.password);
    if (!tenantName || !name || !email.includes('@')) return res.status(400).json({ error: 'أدخل اسم المختبر والاسم والبريد الإلكتروني' });
    if (!isValidSlug(slug)) return res.status(400).json({ error: 'الرابط: أحرف إنجليزية صغيرة وأرقام وشرطات' });
    if (password.length < 8) return res.status(400).json({ error: 'كلمة المرور 8 أحرف على الأقل' });
    if (one('SELECT id FROM labs WHERE slug=?', slug)) return res.status(409).json({ error: 'الرابط مستخدم من قبل' });
    if (one('SELECT id FROM users WHERE email=?', email)) return res.status(409).json({ error: 'البريد الإلكتروني مسجل من قبل' });
    const g = run('INSERT INTO labs (name, slug, city, currency) VALUES (?,?,?,?)',
      tenantName, slug, str(req.body?.city), str(req.body?.currency, 'ILS') || 'ILS');
    const tenantId = num(g.lastInsertRowid);
    const u = run('INSERT INTO users (lab_id, name, email, password_hash) VALUES (?,?,?,?)',
      tenantId, name, email, hashPassword(password));
    const userId = num(u.lastInsertRowid);
    audit(tenantId, userId, 'tenant.register', 'lab', tenantId, tenantName);
    res.status(201).json({
      token: signToken({ sub: userId, tenantId, email, role: 'owner' }),
      user: { id: userId, name, email, role: 'owner' }, tenant: pubTenant(tenantOf(tenantId)),
    });
  });
  app.post('/api/auth/login', (req, res) => {
    const email = str(req.body?.email).toLowerCase(); const password = str(req.body?.password);
    const user = one('SELECT * FROM users WHERE email=?', email);
    if (!user || !verifyPassword(password, String(user.password_hash)))
      return res.status(401).json({ error: 'بيانات الدخول غير صحيحة' });
    res.json({
      token: signToken({ sub: num(user.id), tenantId: num(user.lab_id), email, role: String(user.role) }),
      user: { id: user.id, name: user.name, email, role: user.role },
      tenant: pubTenant(tenantOf(num(user.lab_id))),
    });
  });
  app.get('/api/me', requireAuth, (req, res) => {
    const user = one('SELECT id, name, email, role FROM users WHERE id=?', req.auth!.sub);
    res.json({ user, tenant: pubTenant(tenantOf(tid(req))) });
  });
  app.patch('/api/settings', requireAuth, (req, res) => {
    const t = tenantOf(tid(req));
    run('UPDATE labs SET name=?, city=?, currency=?, about=? WHERE id=?',
      str(req.body?.name, String(t.name)), str(req.body?.city, String(t.city ?? '')),
      str(req.body?.currency, String(t.currency)), str(req.body?.about, String(t.about ?? '')), tid(req));
    audit(tid(req), req.auth!.sub, 'tenant.settings', 'lab', tid(req));
    res.json({ tenant: pubTenant(tenantOf(tid(req))) });
  });
  app.get('/api/notifications', requireAuth, (req, res) =>
    res.json({ notifications: all('SELECT * FROM notifications WHERE lab_id=? ORDER BY id DESC LIMIT 100', tid(req)) }));
  app.get('/api/audit', requireAuth, (req, res) =>
    res.json({ audit: all('SELECT * FROM audit_log WHERE lab_id=? ORDER BY id DESC LIMIT 100', tid(req)) }));


  // ---------- Catalog: tests & panels ----------
  const decorateTest = (t: Row): Row => ({ ...t, ranges: (() => { try { return JSON.parse(String(t.ranges)); } catch { return []; } })() });
  app.get('/api/tests', requireAuth, (req, res) => {
    const q = searchKey(str(req.query.q as string));
    const rows = all('SELECT * FROM tests_catalog WHERE lab_id=? ORDER BY name_ar', tid(req))
      .filter((t) => !q || String(t.search_key).includes(q));
    res.json({ tests: rows.map(decorateTest) });
  });
  app.post('/api/tests', requireAuth, (req, res) => {
    const code = str(req.body?.code).toUpperCase(); const nameAr = str(req.body?.nameAr);
    if (!code || !nameAr) return res.status(400).json({ error: 'رمز التحليل واسمه مطلوبان' });
    if (one('SELECT id FROM tests_catalog WHERE lab_id=? AND code=?', tid(req), code))
      return res.status(409).json({ error: 'رمز التحليل مستخدم من قبل' });
    const ranges = Array.isArray(req.body?.ranges) ? req.body.ranges : [];
    const r = run(`INSERT INTO tests_catalog (lab_id,code,name_ar,name_en,unit,sample_type,price_minor,turnaround_hours,ranges,search_key)
      VALUES (?,?,?,?,?,?,?,?,?,?)`, tid(req), code, nameAr, str(req.body?.nameEn), str(req.body?.unit),
      str(req.body?.sampleType, 'دم'), int(req.body?.priceMinor), Math.max(1, int(req.body?.turnaroundHours, 24)),
      JSON.stringify(ranges), searchKey(code, nameAr, str(req.body?.nameEn)));
    audit(tid(req), req.auth!.sub, 'test.create', 'test', num(r.lastInsertRowid), code);
    res.status(201).json({ test: decorateTest(one('SELECT * FROM tests_catalog WHERE id=?', r.lastInsertRowid)!) });
  });
  app.patch('/api/tests/:id', requireAuth, (req, res) => {
    const t = one('SELECT * FROM tests_catalog WHERE lab_id=? AND id=?', tid(req), int(req.params.id));
    if (!t) return res.status(404).json({ error: 'التحليل غير موجود' });
    run(`UPDATE tests_catalog SET name_ar=?,name_en=?,unit=?,sample_type=?,price_minor=?,turnaround_hours=?,ranges=?,active=?,search_key=?
      WHERE lab_id=? AND id=?`,
      str(req.body?.nameAr, String(t.name_ar)), str(req.body?.nameEn, String(t.name_en)),
      str(req.body?.unit, String(t.unit)), str(req.body?.sampleType, String(t.sample_type)),
      int(req.body?.priceMinor, num(t.price_minor)), int(req.body?.turnaroundHours, num(t.turnaround_hours)),
      JSON.stringify(Array.isArray(req.body?.ranges) ? req.body.ranges : JSON.parse(String(t.ranges))),
      req.body?.active === undefined ? num(t.active) : (req.body.active ? 1 : 0),
      searchKey(String(t.code), str(req.body?.nameAr, String(t.name_ar))), tid(req), t.id);
    res.json({ test: decorateTest(one('SELECT * FROM tests_catalog WHERE id=?', t.id)!) });
  });
  app.get('/api/panels', requireAuth, (req, res) => {
    const panels = all('SELECT * FROM panels WHERE lab_id=? ORDER BY id DESC', tid(req)).map((p) => {
      const ids = parseJsonArr(p.test_ids).map(Number);
      const tests = ids.map((id) => one('SELECT * FROM tests_catalog WHERE lab_id=? AND id=?', tid(req), id)).filter(Boolean) as Row[];
      const pricing = priceOrder(tests.map((t) => ({ priceMinor: num(t.price_minor) })), num(p.discount_pct), 0);
      return { ...p, testIds: ids, tests: tests.map(decorateTest), pricing };
    });
    res.json({ panels });
  });
  app.post('/api/panels', requireAuth, (req, res) => {
    if (!str(req.body?.name)) return res.status(400).json({ error: 'اسم الحزمة مطلوب' });
    const ids = (Array.isArray(req.body?.testIds) ? req.body.testIds : []).map((x: unknown) => int(x)).filter(Boolean);
    const r = run('INSERT INTO panels (lab_id,name,test_ids,discount_pct) VALUES (?,?,?,?)',
      tid(req), str(req.body?.name), JSON.stringify(ids), Math.min(100, Math.max(0, int(req.body?.discountPct))));
    audit(tid(req), req.auth!.sub, 'panel.create', 'panel', num(r.lastInsertRowid));
    res.status(201).json({ panel: one('SELECT * FROM panels WHERE id=?', r.lastInsertRowid) });
  });
  app.delete('/api/panels/:id', requireAuth, (req, res) => {
    run('DELETE FROM panels WHERE lab_id=? AND id=?', tid(req), int(req.params.id));
    res.json({ ok: true });
  });

  // ---------- Patients ----------
  app.get('/api/patients', requireAuth, (req, res) => {
    const q = searchKey(str(req.query.q as string));
    const rows = all('SELECT * FROM patients WHERE lab_id=? ORDER BY id DESC', tid(req))
      .filter((p) => !q || String(p.search_key).includes(q));
    res.json({ patients: rows.map((p) => ({ ...p, age: p.birth_date ? ageYears(String(p.birth_date), todayISO()) : null })) });
  });
  function upsertPatient(labId: number, b: Row): Row {
    const phone = normalizePhone(str(b.phone));
    const existing = one('SELECT * FROM patients WHERE lab_id=? AND phone=?', labId, phone);
    if (existing) return existing;
    const r = run(`INSERT INTO patients (lab_id,name,phone,sex,birth_date,id_last4,notes,search_key) VALUES (?,?,?,?,?,?,?,?)`,
      labId, str(b.name), phone, str(b.sex, 'female'), isDate(b.birthDate) ? b.birthDate : null,
      str(b.idLast4).slice(-4), str(b.notes), searchKey(str(b.name), phone));
    return one('SELECT * FROM patients WHERE id=?', r.lastInsertRowid)!;
  }
  app.post('/api/patients', requireAuth, (req, res) => {
    if (!str(req.body?.name) || !isValidPhone(str(req.body?.phone)))
      return res.status(400).json({ error: 'أدخل اسم المريض ورقم هاتف صالحًا' });
    const p = upsertPatient(tid(req), req.body ?? {});
    audit(tid(req), req.auth!.sub, 'patient.create', 'patient', num(p.id));
    res.status(201).json({ patient: p });
  });
  app.patch('/api/patients/:id', requireAuth, (req, res) => {
    const p = one('SELECT * FROM patients WHERE lab_id=? AND id=?', tid(req), int(req.params.id));
    if (!p) return res.status(404).json({ error: 'المريض غير موجود' });
    run('UPDATE patients SET name=?,sex=?,birth_date=?,notes=?,search_key=? WHERE lab_id=? AND id=?',
      str(req.body?.name, String(p.name)), str(req.body?.sex, String(p.sex)),
      isDate(req.body?.birthDate) ? req.body.birthDate : p.birth_date,
      str(req.body?.notes, String(p.notes)), searchKey(str(req.body?.name, String(p.name)), String(p.phone)),
      tid(req), p.id);
    res.json({ patient: one('SELECT * FROM patients WHERE id=?', p.id) });
  });

  // ---------- Orders, samples, results ----------
  const decorateOrder = (o: Row): Row => {
    const patient = one('SELECT * FROM patients WHERE id=?', o.patient_id)!;
    const items = all('SELECT * FROM order_items WHERE lab_id=? AND order_id=? ORDER BY id', o.lab_id, o.id)
      .map((i): Row => ({ ...i, flagAr: i.flag ? FLAG_AR[i.flag as keyof typeof FLAG_AR] ?? i.flag : '' }));
    const samples = all('SELECT * FROM samples WHERE lab_id=? AND order_id=? ORDER BY id', o.lab_id, o.id)
      .map((s): Row => ({ ...s, stageAr: SAMPLE_STAGE_AR[s.stage as keyof typeof SAMPLE_STAGE_AR] ?? s.stage }));
    return {
      ...o, patient: { id: patient.id, name: patient.name, phone: patient.phone, sex: patient.sex, birth_date: patient.birth_date },
      items, samples,
      balanceMinor: Math.max(0, num(o.patient_minor) - num(o.paid_minor)),
      allValidated: items.length > 0 && items.every((i) => i.validated_at),
      hasCritical: items.some((i) => String(i.flag).startsWith('critical')),
    };
  };
  app.get('/api/orders', requireAuth, (req, res) => {
    let rows = all('SELECT * FROM orders WHERE lab_id=? ORDER BY id DESC', tid(req));
    if (req.query.status) rows = rows.filter((o) => String(o.status) === str(req.query.status as string));
    res.json({ orders: rows.map(decorateOrder) });
  });
  app.post('/api/orders', requireAuth, (req, res) => {
    const patientBody = (req.body?.patient ?? {}) as Row;
    let patient: Row | undefined;
    if (int(req.body?.patientId)) patient = one('SELECT * FROM patients WHERE lab_id=? AND id=?', tid(req), int(req.body.patientId));
    else if (str(patientBody.name) && isValidPhone(str(patientBody.phone))) patient = upsertPatient(tid(req), patientBody);
    if (!patient) return res.status(400).json({ error: 'اختر مريضًا أو أدخل بياناته' });
    const testIds = (Array.isArray(req.body?.testIds) ? req.body.testIds : []).map((x: unknown) => int(x)).filter(Boolean);
    let discountPct = 0;
    if (int(req.body?.panelId)) {
      const panel = one('SELECT * FROM panels WHERE lab_id=? AND id=?', tid(req), int(req.body.panelId));
      if (panel) { testIds.push(...parseJsonArr(panel.test_ids).map(Number)); discountPct = num(panel.discount_pct); }
    }
    const uniqueIds = [...new Set(testIds)];
    const tests = uniqueIds.map((id) => one('SELECT * FROM tests_catalog WHERE lab_id=? AND id=? AND active=1', tid(req), id)).filter(Boolean) as Row[];
    if (!tests.length) return res.status(400).json({ error: 'اختر تحليلًا واحدًا على الأقل' });
    const insurancePct = Math.min(100, Math.max(0, int(req.body?.insurancePct)));
    const pricing = priceOrder(tests.map((t) => ({ priceMinor: num(t.price_minor) })), discountPct, insurancePct);
    const seedBase = Date.now() % 100000000;
    const r = run(`INSERT INTO orders (lab_id,patient_id,doctor,insurance_pct,subtotal_minor,discount_minor,total_minor,
      insurance_minor,patient_minor,paid_minor,report_code) VALUES (?,?,?,?,?,?,?,?,?,?,?)`,
      tid(req), patient.id, str(req.body?.doctor), insurancePct, pricing.subtotalMinor, pricing.discountMinor,
      pricing.totalMinor, pricing.insuranceMinor, pricing.patientMinor, int(req.body?.paidMinor), reportCode(seedBase));
    const orderId = num(r.lastInsertRowid);
    for (const t of tests)
      run(`INSERT INTO order_items (lab_id,order_id,test_id,test_code,test_name,unit,price_minor) VALUES (?,?,?,?,?,?,?)`,
        tid(req), orderId, t.id, t.code, t.name_ar, t.unit, t.price_minor);
    const sampleTypes = [...new Set(tests.map((t) => String(t.sample_type)))];
    sampleTypes.forEach((sampleType, i) => {
      const s = run('INSERT INTO samples (lab_id,order_id,code,sample_type) VALUES (?,?,?,?)',
        tid(req), orderId, sampleCode(seedBase + i * 131), sampleType);
      run('INSERT INTO sample_events (lab_id,sample_id,from_stage,to_stage) VALUES (?,?,?,?)',
        tid(req), s.lastInsertRowid, '', 'collected');
    });
    notify(tid(req), 'order.created', String(patient.phone),
      `مرحبًا ${patient.name}، استلمنا عينتك. رمز تقريرك: ${reportCode(seedBase)} (مسجلة فقط)`);
    audit(tid(req), req.auth!.sub, 'order.create', 'order', orderId, String(patient.name));
    res.status(201).json({ order: decorateOrder(one('SELECT * FROM orders WHERE id=?', orderId)!) });
  });
  app.patch('/api/orders/:id/pay', requireAuth, (req, res) => {
    const o = one('SELECT * FROM orders WHERE lab_id=? AND id=?', tid(req), int(req.params.id));
    if (!o) return res.status(404).json({ error: 'الطلب غير موجود' });
    run('UPDATE orders SET paid_minor=? WHERE lab_id=? AND id=?',
      Math.max(0, num(o.paid_minor) + int(req.body?.amountMinor)), tid(req), o.id);
    audit(tid(req), req.auth!.sub, 'order.pay', 'order', num(o.id));
    res.json({ order: decorateOrder(one('SELECT * FROM orders WHERE id=?', o.id)!) });
  });

  app.get('/api/samples', requireAuth, (req, res) => {
    const rows = all(`SELECT s.*, p.name AS patient_name, o.report_code FROM samples s
      JOIN orders o ON o.id=s.order_id JOIN patients p ON p.id=o.patient_id
      WHERE s.lab_id=? ORDER BY s.id DESC`, tid(req))
      .map((s): Row => ({ ...s, stageAr: SAMPLE_STAGE_AR[s.stage as keyof typeof SAMPLE_STAGE_AR] ?? s.stage }));
    res.json({ samples: rows, stages: SAMPLE_STAGES.map((s) => ({ key: s, label: SAMPLE_STAGE_AR[s] })) });
  });
  app.patch('/api/samples/:id/stage', requireAuth, (req, res) => {
    const s = one('SELECT * FROM samples WHERE lab_id=? AND id=?', tid(req), int(req.params.id));
    if (!s) return res.status(404).json({ error: 'العينة غير موجودة' });
    const to = str(req.body?.stage);
    if (!canTransition(String(s.stage), to))
      return res.status(409).json({ error: `لا يمكن الانتقال من «${SAMPLE_STAGE_AR[s.stage as keyof typeof SAMPLE_STAGE_AR]}» إلى «${SAMPLE_STAGE_AR[to as keyof typeof SAMPLE_STAGE_AR] ?? to}»` });
    run('UPDATE samples SET stage=?, reject_reason=?, reported_at=? WHERE lab_id=? AND id=?',
      to, to === 'rejected' ? str(req.body?.reason) : String(s.reject_reason),
      to === 'reported' ? new Date().toISOString() : s.reported_at, tid(req), s.id);
    run('INSERT INTO sample_events (lab_id,sample_id,from_stage,to_stage,note) VALUES (?,?,?,?,?)',
      tid(req), s.id, String(s.stage), to, str(req.body?.reason));
    if (to === 'reported') {
      const order = one('SELECT * FROM orders WHERE id=?', s.order_id)!;
      const patient = one('SELECT * FROM patients WHERE id=?', order.patient_id)!;
      run("UPDATE orders SET status='reported' WHERE id=?", order.id);
      notify(tid(req), 'report.ready', String(patient.phone),
        `مرحبًا ${patient.name}، تقريرك جاهز. رمز التقرير: ${order.report_code} (مسجلة فقط)`);
    }
    audit(tid(req), req.auth!.sub, 'sample.stage', 'sample', num(s.id), `${s.stage} -> ${to}`);
    res.json({ sample: one('SELECT * FROM samples WHERE id=?', s.id) });
  });

  app.post('/api/results', requireAuth, (req, res) => {
    const item = one('SELECT * FROM order_items WHERE lab_id=? AND id=?', tid(req), int(req.body?.itemId));
    if (!item) return res.status(404).json({ error: 'بند التحليل غير موجود' });
    const value = Number(req.body?.value);
    if (!Number.isFinite(value)) return res.status(400).json({ error: 'أدخل قيمة رقمية للنتيجة' });
    const order = one('SELECT * FROM orders WHERE id=?', item.order_id)!;
    const patient = one('SELECT * FROM patients WHERE id=?', order.patient_id)!;
    const test = item.test_id ? one('SELECT * FROM tests_catalog WHERE id=?', item.test_id) : undefined;
    const ranges: RefRange[] = test ? JSON.parse(String(test.ranges)) : [];
    const age = patient.birth_date ? ageYears(String(patient.birth_date), todayISO()) : 30;
    const range = pickRange(ranges, String(patient.sex), age);
    const flagged = flagResult(value, range);
    const prev = one(`SELECT oi.value FROM order_items oi JOIN orders o ON o.id=oi.order_id
      WHERE oi.lab_id=? AND oi.test_code=? AND o.patient_id=? AND oi.id<>? AND oi.value IS NOT NULL
      ORDER BY oi.id DESC LIMIT 1`, tid(req), item.test_code, patient.id, item.id);
    const delta = deltaCheck(value, prev ? num(prev.value) : null, int(req.body?.deltaThresholdPct, 30));
    run('UPDATE order_items SET value=?, flag=?, delta_flag=?, note=?, resulted_at=datetime(\'now\'), validated_at=NULL WHERE lab_id=? AND id=?',
      value, flagged.flag, delta.flagged ? 1 : 0, str(req.body?.note), tid(req), item.id);
    let alert: Row | undefined;
    if (flagged.critical) {
      const a = run(`INSERT INTO critical_alerts (lab_id,order_item_id,patient_name,test_name,value,flag) VALUES (?,?,?,?,?,?)`,
        tid(req), item.id, patient.name, item.test_name, value, flagged.flag);
      alert = one('SELECT * FROM critical_alerts WHERE id=?', a.lastInsertRowid);
      notify(tid(req), 'critical.value', str(order.doctor) || String(patient.phone),
        `تنبيه قيمة حرجة: ${patient.name} — ${item.test_name} = ${value} ${item.unit}. بلّغ الطبيب فورًا. (مسجلة فقط)`);
    }
    audit(tid(req), req.auth!.sub, 'result.enter', 'order_item', num(item.id), `${item.test_code}=${value} ${flagged.flag}`);
    res.json({ item: one('SELECT * FROM order_items WHERE id=?', item.id), flag: flagged, delta, range, alert });
  });
  app.post('/api/results/:id/validate', requireAuth, (req, res) => {
    const item = one('SELECT * FROM order_items WHERE lab_id=? AND id=?', tid(req), int(req.params.id));
    if (!item) return res.status(404).json({ error: 'البند غير موجود' });
    if (item.value === null) return res.status(409).json({ error: 'لا نتيجة مدخلة بعد' });
    if (String(item.flag).startsWith('critical')) {
      const open = one('SELECT * FROM critical_alerts WHERE lab_id=? AND order_item_id=? AND acknowledged_at IS NULL', tid(req), item.id);
      if (open && !req.body?.acknowledge)
        return res.status(409).json({ error: 'قيمة حرجة: أكّد تبليغ الطبيب قبل الاعتماد (acknowledge)' });
      if (open) run('UPDATE critical_alerts SET acknowledged_by=?, acknowledged_at=datetime(\'now\') WHERE id=?',
        str(req.body?.acknowledgedBy, 'الطاقم'), open.id);
    }
    run('UPDATE order_items SET validated_at=datetime(\'now\') WHERE lab_id=? AND id=?', tid(req), item.id);
    audit(tid(req), req.auth!.sub, 'result.validate', 'order_item', num(item.id));
    res.json({ item: one('SELECT * FROM order_items WHERE id=?', item.id) });
  });
  app.get('/api/critical-alerts', requireAuth, (req, res) =>
    res.json({ alerts: all('SELECT * FROM critical_alerts WHERE lab_id=? ORDER BY id DESC LIMIT 50', tid(req)) }));

  // ---------- QC ----------
  app.get('/api/qc', requireAuth, (req, res) => {
    const rows = all('SELECT * FROM qc_runs WHERE lab_id=? ORDER BY id DESC LIMIT 100', tid(req));
    const groups = new Map<string, number[]>();
    for (const r of [...rows].reverse()) {
      const key = `${r.test_code}|${r.level}`;
      groups.set(key, [...(groups.get(key) ?? []), num(r.z)]);
    }
    const summaries = [...groups.entries()].map(([key, zs]) => {
      const [testCode, level] = key.split('|');
      return { testCode, level, points: zs.length, ...westgardLite(zs) };
    });
    res.json({ runs: rows, summaries });
  });
  app.post('/api/qc', requireAuth, (req, res) => {
    const value = Number(req.body?.value); const mean = Number(req.body?.mean); const sd = Number(req.body?.sd);
    if (!str(req.body?.testCode) || !Number.isFinite(value) || !Number.isFinite(mean) || !(sd > 0))
      return res.status(400).json({ error: 'أدخل رمز التحليل والقيمة والمتوسط والانحراف المعياري' });
    const z = zScore(value, mean, sd);
    const history = all('SELECT z FROM qc_runs WHERE lab_id=? AND test_code=? AND level=? ORDER BY id',
      tid(req), str(req.body.testCode).toUpperCase(), str(req.body?.level, 'normal')).map((r) => num(r.z));
    const verdict = westgardLite([...history, z]);
    const r = run(`INSERT INTO qc_runs (lab_id,test_code,level,value,mean,sd,z,verdict) VALUES (?,?,?,?,?,?,?,?)`,
      tid(req), str(req.body.testCode).toUpperCase(), str(req.body?.level, 'normal'), value, mean, sd, z, verdict.message);
    if (verdict.rejected) notify(tid(req), 'qc.rejected', '', `ضبط جودة مرفوض ${str(req.body.testCode)}: ${verdict.message} (مسجلة فقط)`);
    audit(tid(req), req.auth!.sub, 'qc.run', 'qc', num(r.lastInsertRowid), verdict.message);
    res.status(201).json({ run: one('SELECT * FROM qc_runs WHERE id=?', r.lastInsertRowid), verdict });
  });

  // ---------- Dashboard & reports ----------
  app.get('/api/dashboard', requireAuth, (req, res) => {
    const samples = all('SELECT * FROM samples WHERE lab_id=?', tid(req));
    const tat = turnaroundStats(samples.map((s) => ({
      collectedAt: String(s.collected_at).replace(' ', 'T') + 'Z',
      reportedAt: s.reported_at ? String(s.reported_at) : null, stage: String(s.stage),
    })), new Date().toISOString());
    const orders = all('SELECT * FROM orders WHERE lab_id=?', tid(req));
    const today = todayISO();
    res.json({
      tat,
      ordersToday: orders.filter((o) => String(o.created_at).slice(0, 10) === today).length,
      openOrders: orders.filter((o) => String(o.status) === 'open').length,
      revenueMinor: orders.reduce((s, o) => s + num(o.total_minor), 0),
      patientDueMinor: orders.reduce((s, o) => s + Math.max(0, num(o.patient_minor) - num(o.paid_minor)), 0),
      openCritical: num(one('SELECT COUNT(*) AS c FROM critical_alerts WHERE lab_id=? AND acknowledged_at IS NULL', tid(req))?.c),
      stageCounts: SAMPLE_STAGES.map((s) => ({ stage: s, label: SAMPLE_STAGE_AR[s], count: samples.filter((x) => x.stage === s).length })),
    });
  });
  const csvReply = (res: Response, filename: string, csv: string) => {
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    res.send(csv);
  };
  app.get('/api/reports/results.csv', requireAuth, (req, res) => {
    const rows = all(`SELECT p.name AS patient, oi.test_name, oi.value, oi.unit, oi.flag, o.report_code, o.created_at
      FROM order_items oi JOIN orders o ON o.id=oi.order_id JOIN patients p ON p.id=o.patient_id
      WHERE oi.lab_id=? ORDER BY oi.id`, tid(req));
    csvReply(res, 'mukhtabar-results.csv', buildCsv(
      ['المريض', 'التحليل', 'النتيجة', 'الوحدة', 'العلم', 'رمز التقرير', 'التاريخ'],
      rows.map((r) => [String(r.patient), String(r.test_name), r.value as number, String(r.unit),
        r.flag ? FLAG_AR[r.flag as keyof typeof FLAG_AR] ?? String(r.flag) : '', String(r.report_code), String(r.created_at)])));
  });
  app.get('/api/reports/orders.csv', requireAuth, (req, res) => {
    const rows = all('SELECT * FROM orders WHERE lab_id=? ORDER BY id', tid(req)).map(decorateOrder);
    csvReply(res, 'mukhtabar-orders.csv', buildCsv(
      ['رمز التقرير', 'المريض', 'الإجمالي (قروش)', 'على التأمين', 'على المريض', 'المدفوع', 'الحالة', 'التاريخ'],
      rows.map((o) => [String(o.report_code), (o.patient as Row).name as string, num(o.total_minor),
        num(o.insurance_minor), num(o.patient_minor), num(o.paid_minor), String(o.status), String(o.created_at)])));
  });

  // ---------- Patient result portal ----------
  app.post('/api/portal/:slug/results', async (req, res) => {
    if (!rateLimit(`portal:${req.ip}`, 20)) return res.status(429).json({ error: 'محاولات كثيرة — حاول لاحقًا' });
    const lab = one('SELECT * FROM labs WHERE slug=?', str(req.params.slug).toLowerCase());
    if (!lab) return res.status(404).json({ error: 'المختبر غير موجود' });
    const code = str(req.body?.code).toUpperCase();
    const phone = normalizePhone(str(req.body?.phone));
    const order = one(`SELECT o.* FROM orders o JOIN patients p ON p.id=o.patient_id
      WHERE o.lab_id=? AND o.report_code=? AND p.phone=?`, lab.id, code, phone);
    if (!order) return res.status(404).json({ error: 'لم نجد تقريرًا بهذا الرمز ورقم الهاتف' });
    const dec = decorateOrder(order);
    const qr = await QRCode.toDataURL(`/results/${lab.slug}`).catch(() => '');
    res.json({
      lab: { name: lab.name, slug: lab.slug, city: lab.city },
      patient: { name: (dec.patient as Row).name },
      reportCode: order.report_code, createdAt: order.created_at, status: order.status,
      items: (dec.items as Row[]).map((i) => ({
        testName: i.test_name, unit: i.unit,
        value: i.validated_at ? i.value : null,
        flagAr: i.validated_at ? i.flagAr : 'قيد الاعتماد',
        validated: Boolean(i.validated_at),
      })),
      qr,
      disclaimer: 'هذا التقرير سجل نتائج مخبرية فقط وليس تشخيصًا. راجع طبيبك لتفسير النتائج.',
    });
  });

  // ---------- Static client ----------
  const distClient = join(process.cwd(), 'dist-client');
  if (existsSync(distClient)) {
    app.use(express.static(distClient));
    app.get('*', (req, res, next) => {
      if (req.path.startsWith('/api/')) return next();
      res.sendFile(join(distClient, 'index.html'));
    });
  }
  app.use('/api', (_req, res) => res.status(404).json({ error: 'المسار غير موجود' }));
  return app;
}
