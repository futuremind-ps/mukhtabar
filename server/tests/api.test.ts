import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import type { AddressInfo } from 'node:net';
import { createApp } from '../src/app.js';
import { openDb } from '../src/db.js';
import { seedDemo } from '../src/seed.js';

const db = openDb(':memory:');
seedDemo(db);
const server = createApp(db).listen(0);
let base = '';
before(() => { base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`; });
after(() => server.close());

async function call(path: string, opts: { method?: string; token?: string; body?: unknown } = {}) {
  const res = await fetch(`${base}${path}`, {
    method: opts.method ?? 'GET',
    headers: { 'Content-Type': 'application/json', ...(opts.token ? { Authorization: `Bearer ${opts.token}` } : {}) },
    body: opts.body ? JSON.stringify(opts.body) : undefined,
  });
  const text = await res.text();
  let data: Record<string, any> = {};
  try { data = JSON.parse(text); } catch { /* csv */ }
  return { status: res.status, data, text };
}
let token = ''; let orderId = 0; let itemIds: Record<string, number> = {}; let reportCode = '';

test('health', async () => {
  const r = await call('/api/health');
  assert.equal(r.status, 200); assert.equal(r.data.app, 'mukhtabar');
});
test('demo login + me', async () => {
  const r = await call('/api/auth/login', { method: 'POST', body: { email: 'demo@mukhtabar.app', password: 'demo1234' } });
  assert.equal(r.status, 200); token = r.data.token;
  assert.equal(r.data.tenant.slug, 'mukhtabar-demo');
});
test('unauthenticated blocked', async () => {
  assert.equal((await call('/api/orders')).status, 401);
});
test('seeded catalog with ranges and panels', async () => {
  const t = await call('/api/tests', { token });
  assert.ok(t.data.tests.length >= 10);
  const hgb = t.data.tests.find((x: any) => x.code === 'HGB');
  assert.ok(hgb.ranges.length >= 3);
  const p = await call('/api/panels', { token });
  assert.ok(p.data.panels.length >= 2);
  assert.ok(p.data.panels[0].pricing.totalMinor < p.data.panels[0].pricing.subtotalMinor);
});
test('create order with patient, insurance split, samples', async () => {
  const t = await call('/api/tests', { token });
  const ids = ['HGB', 'K'].map((c) => t.data.tests.find((x: any) => x.code === c).id);
  const r = await call('/api/orders', { method: 'POST', token, body: {
    patient: { name: 'مريضة اختبار', phone: '0599333444', sex: 'female', birthDate: '1990-05-01' },
    doctor: 'د. اختبار', testIds: ids, insurancePct: 80, paidMinor: 900 } });
  assert.equal(r.status, 201);
  orderId = r.data.order.id; reportCode = r.data.order.report_code;
  for (const i of r.data.order.items) itemIds[i.test_code] = i.id;
  assert.equal(r.data.order.total_minor, 4500);
  assert.equal(r.data.order.insurance_minor, 3600);
  assert.equal(r.data.order.patient_minor, 900);
  assert.equal(r.data.order.balanceMinor, 0);
  assert.equal(r.data.order.samples.length, 1);
  assert.ok(r.data.order.samples[0].code.startsWith('LAB-'));
});
test('order via panel applies discount', async () => {
  const p = await call('/api/panels', { token });
  const panel = p.data.panels.find((x: any) => x.name.includes('صورة دم'));
  const r = await call('/api/orders', { method: 'POST', token, body: {
    patient: { name: 'مريض حزمة', phone: '0599333555', sex: 'male', birthDate: '1985-01-01' },
    panelId: panel.id } });
  assert.equal(r.status, 201);
  assert.equal(r.data.order.discount_minor, 975);
  assert.equal(r.data.order.items.length, 3);
});
test('enter normal result flagged by age/sex range', async () => {
  const r = await call('/api/results', { method: 'POST', token, body: { itemId: itemIds.HGB, value: 13.1 } });
  assert.equal(r.status, 200);
  assert.equal(r.data.flag.flag, 'normal');
});
test('critical result creates alert + notification', async () => {
  const r = await call('/api/results', { method: 'POST', token, body: { itemId: itemIds.K, value: 6.9 } });
  assert.equal(r.data.flag.flag, 'critical_high');
  assert.ok(r.data.alert);
  const n = await call('/api/notifications', { token });
  assert.ok(n.data.notifications.some((x: any) => x.template === 'critical.value'));
});
test('critical validation blocked until acknowledged', async () => {
  const blocked = await call(`/api/results/${itemIds.K}/validate`, { method: 'POST', token, body: {} });
  assert.equal(blocked.status, 409);
  const ok = await call(`/api/results/${itemIds.K}/validate`, { method: 'POST', token,
    body: { acknowledge: true, acknowledgedBy: 'فنية الاختبار' } });
  assert.equal(ok.status, 200);
  const alerts = await call('/api/critical-alerts', { token });
  assert.ok(alerts.data.alerts.some((a: any) => a.acknowledged_by === 'فنية الاختبار'));
});
test('delta check vs previous result for same patient', async () => {
  const t = await call('/api/tests', { token });
  const hgbId = t.data.tests.find((x: any) => x.code === 'HGB').id;
  const o = await call('/api/orders', { method: 'POST', token, body: {
    patient: { name: 'مريضة اختبار', phone: '0599333444', sex: 'female', birthDate: '1990-05-01' },
    testIds: [hgbId] } });
  const itemId = o.data.order.items[0].id;
  const r = await call('/api/results', { method: 'POST', token, body: { itemId, value: 8.0 } });
  assert.ok(r.data.delta.flagged); // 13.1 -> 8.0 is -39%
  assert.equal(r.data.flag.flag, 'low');
});
test('sample lifecycle transitions enforced', async () => {
  const s = await call('/api/samples', { token });
  const sample = s.data.samples.find((x: any) => x.stage === 'collected');
  const bad = await call(`/api/samples/${sample.id}/stage`, { method: 'PATCH', token, body: { stage: 'reported' } });
  assert.equal(bad.status, 409);
  const ok = await call(`/api/samples/${sample.id}/stage`, { method: 'PATCH', token, body: { stage: 'received' } });
  assert.equal(ok.status, 200);
  assert.equal(ok.data.sample.stage, 'received');
});
test('QC run verdicts', async () => {
  const ok = await call('/api/qc', { method: 'POST', token, body: { testCode: 'GLU', level: 'normal', value: 101, mean: 100, sd: 3 } });
  assert.equal(ok.status, 201);
  assert.equal(ok.data.verdict.rejected, false);
  const bad = await call('/api/qc', { method: 'POST', token, body: { testCode: 'GLU', level: 'normal', value: 115, mean: 100, sd: 3 } });
  assert.ok(bad.data.verdict.rejected);
  const list = await call('/api/qc', { token });
  assert.ok(list.data.summaries.some((x: any) => x.testCode === 'GLU'));
});
test('dashboard stats', async () => {
  const r = await call('/api/dashboard', { token });
  assert.ok(r.data.tat.total >= 5);
  assert.ok(r.data.stageCounts.length === 7);
});
test('CSV export has BOM', async () => {
  const raw = await fetch(`${base}/api/reports/results.csv`, { headers: { Authorization: `Bearer ${token}` } });
  const bytes = new Uint8Array(await raw.arrayBuffer());
  assert.deepEqual([...bytes.slice(0, 3)], [0xef, 0xbb, 0xbf]);
});
test('patient portal: validated only, code+phone required', async () => {
  const ok = await call('/api/portal/mukhtabar-demo/results', { method: 'POST',
    body: { code: 'RPT-DEMO01', phone: '0599200301' } });
  assert.equal(ok.status, 200);
  assert.ok(ok.data.items.every((i: any) => i.validated));
  assert.ok(ok.data.disclaimer.includes('ليس تشخيصًا'));
  const wrongPhone = await call('/api/portal/mukhtabar-demo/results', { method: 'POST',
    body: { code: 'RPT-DEMO01', phone: '0599000000' } });
  assert.equal(wrongPhone.status, 404);
  const pending = await call('/api/portal/mukhtabar-demo/results', { method: 'POST',
    body: { code: 'RPT-DEMO03', phone: '0599200303' } });
  assert.ok(pending.data.items.every((i: any) => i.value === null));
});
test('tenant isolation', async () => {
  const reg = await call('/api/auth/register', { method: 'POST', body: {
    tenantName: 'مختبر آخر', slug: 'other-lab', name: 'مدير', email: 'boss@lab.example', password: 'password123' } });
  assert.equal(reg.status, 201);
  assert.equal((await call('/api/orders', { token: reg.data.token })).data.orders.length, 0);
  assert.equal((await call('/api/tests', { token: reg.data.token })).data.tests.length, 0);
});
test('audit log recorded', async () => {
  const r = await call('/api/audit', { token });
  assert.ok(r.data.audit.length >= 3);
});

test('create catalog test + duplicate code rejected', async () => {
  const body = { code: 'VITD', nameAr: 'فيتامين د', nameEn: 'Vitamin D', unit: 'ng/mL', priceMinor: 8000,
    ranges: [{ sex: 'any', ageMin: 0, ageMax: 120, low: 30, high: 100, criticalLow: null, criticalHigh: 150 }] };
  assert.equal((await call('/api/tests', { method: 'POST', token, body })).status, 201);
  assert.equal((await call('/api/tests', { method: 'POST', token, body })).status, 409);
});
test('pay order reduces balance', async () => {
  const t = await call('/api/tests', { token });
  const glu = t.data.tests.find((x: any) => x.code === 'GLU').id;
  const o = await call('/api/orders', { method: 'POST', token, body: {
    patient: { name: 'مريض دفع', phone: '0599333666', sex: 'male', birthDate: '1970-01-01' }, testIds: [glu] } });
  assert.equal(o.data.order.balanceMinor, 1500);
  const paid = await call(`/api/orders/${o.data.order.id}/pay`, { method: 'PATCH', token, body: { amountMinor: 1500 } });
  assert.equal(paid.data.order.balanceMinor, 0);
});
