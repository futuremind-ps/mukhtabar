import type { Db } from './db.js';
import { hashPassword } from './auth.js';
import { searchKey, type RefRange } from './domain.js';

// Fictional demo data only. Reference ranges below are typical textbook values
// for demonstration — a real lab MUST configure its own validated ranges.
const R = (sex: RefRange['sex'], ageMin: number, ageMax: number, low: number | null, high: number | null,
  criticalLow: number | null = null, criticalHigh: number | null = null): RefRange =>
  ({ sex, ageMin, ageMax, low, high, criticalLow, criticalHigh });

export function seedDemo(db: Db): boolean {
  const existing = db.prepare('SELECT COUNT(*) AS c FROM labs').get() as { c: number };
  if (existing.c > 0) return false;
  const run = (sql: string, ...p: unknown[]) => db.prepare(sql).run(...(p as never[]));
  const lab = run('INSERT INTO labs (name, slug, city, currency, about) VALUES (?,?,?,?,?)',
    'مختبر الشفاء (تجريبي)', 'mukhtabar-demo', 'الخليل', 'ILS',
    'مختبر تجريبي خيالي لعرض نظام مختبر — كل البيانات والنطاقات هنا للعرض فقط.');
  const labId = Number(lab.lastInsertRowid);
  run('INSERT INTO users (lab_id, name, email, password_hash) VALUES (?,?,?,?)',
    labId, 'مديرة المختبر', 'demo@mukhtabar.app', hashPassword('demo1234'));

  const catalog: [string, string, string, string, number, RefRange[]][] = [
    ['HGB', 'الهيموغلوبين', 'Hemoglobin', 'g/dL', 2500, [
      R('female', 12, 120, 12, 15.5, 7, 20), R('male', 12, 120, 13.5, 17.5, 7, 20), R('any', 0, 11, 11.5, 15.5, 7, 20)]],
    ['WBC', 'كريات الدم البيضاء', 'WBC', '10^9/L', 2000, [R('any', 12, 120, 4, 11, 2, 30), R('any', 0, 11, 5, 15, 2, 30)]],
    ['PLT', 'الصفائح الدموية', 'Platelets', '10^9/L', 2000, [R('any', 0, 120, 150, 400, 50, 1000)]],
    ['GLU', 'سكر الدم الصائم', 'Fasting Glucose', 'mg/dL', 1500, [R('any', 0, 120, 70, 99, 40, 500)]],
    ['CRE', 'الكرياتينين', 'Creatinine', 'mg/dL', 2000, [
      R('female', 12, 120, 0.5, 1.1, null, 5), R('male', 12, 120, 0.7, 1.3, null, 5), R('any', 0, 11, 0.3, 0.7, null, 3)]],
    ['K', 'البوتاسيوم', 'Potassium', 'mmol/L', 2000, [R('any', 0, 120, 3.5, 5.1, 2.8, 6.5)]],
    ['NA', 'الصوديوم', 'Sodium', 'mmol/L', 2000, [R('any', 0, 120, 136, 145, 120, 160)]],
    ['CRP', 'بروتين سي التفاعلي', 'CRP', 'mg/L', 3500, [R('any', 0, 120, 0, 10, null, 300)]],
    ['TSH', 'هرمون الغدة الدرقية', 'TSH', 'mIU/L', 6000, [R('any', 12, 120, 0.4, 4.2, null, 50), R('any', 0, 11, 0.7, 6.4, null, 50)]],
    ['HBA1C', 'السكر التراكمي', 'HbA1c', '%', 5000, [R('any', 0, 120, 4, 5.6, null, 15)]],
  ];
  const testIds: Record<string, number> = {};
  for (const [code, ar, en, unit, price, ranges] of catalog) {
    testIds[code] = Number(run(
      `INSERT INTO tests_catalog (lab_id,code,name_ar,name_en,unit,sample_type,price_minor,turnaround_hours,ranges,search_key)
       VALUES (?,?,?,?,?,?,?,?,?,?)`,
      labId, code, ar, en, unit, 'دم', price, 6, JSON.stringify(ranges), searchKey(code, ar, en)).lastInsertRowid);
  }
  run('INSERT INTO panels (lab_id,name,test_ids,discount_pct) VALUES (?,?,?,?)',
    labId, 'صورة دم كاملة (تجريبية)', JSON.stringify([testIds.HGB, testIds.WBC, testIds.PLT]), 15);
  run('INSERT INTO panels (lab_id,name,test_ids,discount_pct) VALUES (?,?,?,?)',
    labId, 'فحص سكري (تجريبي)', JSON.stringify([testIds.GLU, testIds.HBA1C]), 10);

  const patients: [string, string, string, string][] = [
    ['أم سامي الحلبي', '0599200301', 'female', '1978-04-12'],
    ['أبو كريم النجار', '0599200302', 'male', '1965-09-03'],
    ['سارة عبد الله', '0599200303', 'female', '1999-01-25'],
    ['الطفل يزن عمر', '0599200304', 'male', '2018-06-15'],
  ];
  const patientIds = patients.map(([name, phone, sex, birth]) => Number(run(
    'INSERT INTO patients (lab_id,name,phone,sex,birth_date,search_key) VALUES (?,?,?,?,?,?)',
    labId, name, `970${phone.slice(1)}`, sex, birth, searchKey(name, phone)).lastInsertRowid));

  // Order 1: reported, normal-ish results.
  const mkOrder = (patientIdx: number, codes: string[], insurancePct: number, reportCode: string,
    results: Record<string, [number, string]>, stage: string, paid: number) => {
    const items = codes.map((c) => catalog.find((x) => x[0] === c)!);
    const subtotal = items.reduce((s, t) => s + t[4], 0);
    const insurance = Math.round(subtotal * insurancePct / 100);
    const orderId = Number(run(
      `INSERT INTO orders (lab_id,patient_id,doctor,insurance_pct,subtotal_minor,discount_minor,total_minor,
        insurance_minor,patient_minor,paid_minor,report_code,status) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`,
      labId, patientIds[patientIdx], 'د. طبيب تجريبي', insurancePct, subtotal, 0, subtotal,
      insurance, subtotal - insurance, paid, reportCode, stage === 'reported' ? 'reported' : 'open').lastInsertRowid);
    for (const t of items) {
      const res = results[t[0]];
      run(`INSERT INTO order_items (lab_id,order_id,test_id,test_code,test_name,unit,price_minor,value,flag,resulted_at,validated_at)
           VALUES (?,?,?,?,?,?,?,?,?,?,?)`,
        labId, orderId, testIds[t[0]], t[0], t[1], t[3], t[4],
        res ? res[0] : null, res ? res[1] : '',
        res ? "datetime('now')" : null, res && stage !== 'in_progress' ? "datetime('now')" : null);
    }
    const sampleId = Number(run(
      'INSERT INTO samples (lab_id,order_id,code,sample_type,stage,reported_at) VALUES (?,?,?,?,?,?)',
      labId, orderId, `LAB-DEMO${orderId}`, 'دم', stage,
      stage === 'reported' ? new Date(Date.now() - 5 * 3600000).toISOString() : null).lastInsertRowid);
    run('INSERT INTO sample_events (lab_id,sample_id,from_stage,to_stage) VALUES (?,?,?,?)', labId, sampleId, '', stage);
    return orderId;
  };
  mkOrder(0, ['HGB', 'WBC', 'PLT', 'GLU'], 80, 'RPT-DEMO01',
    { HGB: [11.2, 'low'], WBC: [7.4, 'normal'], PLT: [260, 'normal'], GLU: [118, 'high'] }, 'reported', 1700);
  mkOrder(1, ['CRE', 'K', 'NA'], 0, 'RPT-DEMO02',
    { CRE: [1.9, 'high'], K: [6.8, 'critical_high'], NA: [138, 'normal'] }, 'validated', 6000);
  mkOrder(2, ['TSH', 'HBA1C'], 50, 'RPT-DEMO03', {}, 'in_progress', 0);
  mkOrder(3, ['HGB', 'CRP'], 0, 'RPT-DEMO04', { HGB: [12.8, 'normal'] }, 'resulted', 6000);

  // Critical alert for the K result, already acknowledged (demo).
  const kItem = db.prepare("SELECT id FROM order_items WHERE lab_id=? AND test_code='K'").get(labId) as { id: number };
  run(`INSERT INTO critical_alerts (lab_id,order_item_id,patient_name,test_name,value,flag,acknowledged_by,acknowledged_at)
       VALUES (?,?,?,?,?,?,?,datetime('now'))`,
    labId, kItem.id, patients[1][0], 'البوتاسيوم', 6.8, 'critical_high', 'فنية المختبر (تجريبي)');

  // QC history: mostly in control.
  const qc: [string, number][] = [['GLU', 98], ['GLU', 101], ['GLU', 99], ['GLU', 103], ['GLU', 100], ['HGB', 13.1], ['HGB', 12.9], ['HGB', 13.2]];
  for (const [code, value] of qc) {
    const mean = code === 'GLU' ? 100 : 13;
    const sd = code === 'GLU' ? 3 : 0.4;
    const z = Math.round(((value - mean) / sd) * 100) / 100;
    run('INSERT INTO qc_runs (lab_id,test_code,level,value,mean,sd,z,verdict) VALUES (?,?,?,?,?,?,?,?)',
      labId, code, 'normal', value, mean, sd, z, 'ضبط الجودة ضمن الحدود');
  }
  run('INSERT INTO notifications (lab_id,channel,recipient,template,body,status) VALUES (?,?,?,?,?,?)',
    labId, 'log', '970599200301', 'report.ready', 'تقريرك جاهز (بيانات تجريبية، مسجلة فقط)', 'logged');
  run('INSERT INTO audit_log (lab_id,user_id,action,entity,entity_id,detail) VALUES (?,?,?,?,?,?)',
    labId, null, 'seed.demo', 'lab', labId, 'Fictional demo seed');
  return true;
}
