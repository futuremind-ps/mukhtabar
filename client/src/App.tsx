import { useCallback, useEffect, useState } from 'react';
import { api, downloadCsv, getToken, money, setToken, toMinor, type Any } from './api';
import { Badge, Empty, ErrorState, Field, Modal, Spinner, Stat, ToastProvider, useToast } from './ui';
import Portal from './Portal';

function useLoad<T = Any>(path: string, deps: unknown[] = []) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState('');
  const reload = useCallback(() => {
    setError('');
    api<T>(path).then(setData).catch((e) => setError(e.message));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [path, ...deps]);
  useEffect(reload, [reload]);
  return { data, error, reload };
}

function Auth({ onDone }: { onDone: (tenant: Any) => void }) {
  const toast = useToast();
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [f, setF] = useState({ tenantName: '', slug: '', city: '', name: '', email: 'demo@mukhtabar.app', password: 'demo1234' });
  const set = (k: string) => (e: Any) => setF({ ...f, [k]: e.target.value });
  const submit = async () => {
    try {
      const r = await api(mode === 'login' ? '/api/auth/login' : '/api/auth/register', { method: 'POST', body: f });
      setToken(r.token); onDone(r.tenant);
    } catch (e: Any) { toast(e.message, 'err'); }
  };
  return (
    <div className="auth-wrap"><div className="card">
      <h2>{mode === 'login' ? 'تسجيل الدخول' : 'إنشاء حساب مختبر'}</h2>
      {mode === 'register' && <>
        <Field label="اسم المختبر"><input value={f.tenantName} onChange={set('tenantName')} /></Field>
        <Field label="رابط بوابة النتائج (إنجليزي)"><input value={f.slug} onChange={set('slug')} placeholder="my-lab" /></Field>
        <Field label="المدينة"><input value={f.city} onChange={set('city')} /></Field>
        <Field label="اسمك"><input value={f.name} onChange={set('name')} /></Field>
      </>}
      <Field label="البريد الإلكتروني"><input value={f.email} onChange={set('email')} /></Field>
      <Field label="كلمة المرور"><input type="password" value={f.password} onChange={set('password')} /></Field>
      <button className="btn" style={{ width: '100%', justifyContent: 'center', marginTop: '.6rem' }} onClick={submit}>
        {mode === 'login' ? 'دخول' : 'إنشاء الحساب'}
      </button>
      <button className="btn ghost" style={{ width: '100%', justifyContent: 'center', marginTop: '.4rem' }}
        onClick={() => setMode(mode === 'login' ? 'register' : 'login')}>
        {mode === 'login' ? 'مختبر جديد؟ أنشئ حسابًا' : 'لديك حساب؟ سجّل الدخول'}
      </button>
      <p className="muted" style={{ fontSize: '.82rem' }}>حساب تجريبي: demo@mukhtabar.app / demo1234 — مختبر وهمي ببيانات خيالية.</p>
    </div></div>
  );
}

function Landing({ onStart }: { onStart: () => void }) {
  return (
    <div className="hero">
      <h1>مختبر <span>Mukhtabar</span></h1>
      <p>نظام مختبر طبي بالعربية أولًا: عينات بأكواد، نتائج بأعلام مرجعية حسب العمر والجنس، تنبيه قيم حرجة، ضبط جودة Westgard، وبوابة نتائج للمريض. سجلّ نتائج فقط — ليس تشخيصًا.</p>
      <div className="actions">
        <button className="btn" onClick={onStart}>ابدأ الآن</button>
        <a className="btn ghost" href="/results/mukhtabar-demo">بوابة نتائج تجريبية</a>
      </div>
      <div className="grid">
        {[['🚨', 'قيم حرجة', 'كشف فوري وسجل تصعيد — لا اعتماد قبل تأكيد تبليغ الطبيب.'],
          ['📊', 'نطاقات حسب العمر/الجنس', 'أعلام منخفض/مرتفع/حرج وفحص دلتا مقابل النتيجة السابقة.'],
          ['🧪', 'ضبط جودة Westgard', 'قواعد 1-3s و2-2s وR-4s و4-1s و10x على قراءات QC.'],
          ['⏱️', 'زمن إنجاز', 'متوسط ووسيط زمن التقرير ونسبة الرفض والعينات المتأخرة.']].map(([icon, t, d]) => (
          <div className="card feature" key={t}><div className="icon">{icon}</div><h3>{t}</h3><p className="muted">{d}</p></div>
        ))}
      </div>
    </div>
  );
}

function Dashboard({ tenant, go }: Any) {
  const { data, error, reload } = useLoad('/api/dashboard');
  const alerts = useLoad('/api/critical-alerts');
  if (error) return <ErrorState text={error} retry={reload} />;
  if (!data) return <Spinner />;
  const t = data.tat;
  return (<>
    <div className="page-head"><h2>لوحة المختبر</h2>
      <button className="btn" onClick={() => go('orders')}>طلب جديد</button></div>
    {data.openCritical > 0 && (
      <div className="card result-err" style={{ marginBottom: '1rem' }}>
        🚨 <b>{data.openCritical} قيمة حرجة</b> بانتظار تأكيد التبليغ
      </div>)}
    <div className="grid">
      <Stat label="طلبات اليوم" value={data.ordersToday} />
      <Stat label="طلبات مفتوحة" value={data.openOrders} />
      <Stat label="عينات قيد العمل" value={t.pending} hint={`${t.overduePending} متأخرة +24 ساعة`} />
      <Stat label="متوسط زمن التقرير" value={t.avgHours === null ? '—' : `${t.avgHours} ساعة`} hint={t.within24Pct === null ? '' : `${t.within24Pct}% خلال 24 ساعة`} />
      <Stat label="نسبة رفض العينات" value={`${t.rejectionPct}%`} />
      <Stat label="مستحق على المرضى" value={money(data.patientDueMinor, tenant.currency)} />
    </div>
    <div className="grid2" style={{ marginTop: '1rem' }}>
      <div className="card"><h3>العينات حسب المرحلة</h3>
        {data.stageCounts.map((s: Any) => (
          <div key={s.stage} style={{ marginBottom: '.5rem' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between' }}><span>{s.label}</span><b>{s.count}</b></div>
            <div className="progress"><div style={{ width: `${t.total ? (s.count / t.total) * 100 : 0}%` }} /></div>
          </div>))}
      </div>
      <div className="card"><h3>سجل القيم الحرجة</h3>
        {(alerts.data?.alerts ?? []).length === 0 ? <Empty text="لا قيم حرجة" /> :
          alerts.data.alerts.slice(0, 6).map((a: Any) => (
            <p key={a.id} className="muted">🚨 {a.patient_name} — {a.test_name} = {a.value}{' '}
              {a.acknowledged_at ? `✅ بُلّغ (${a.acknowledged_by})` : '⏳ بانتظار التبليغ'}</p>))}
      </div>
    </div>
  </>);
}

function Orders({ tenant }: Any) {
  const toast = useToast();
  const { data, error, reload } = useLoad('/api/orders');
  const tests = useLoad('/api/tests');
  const panels = useLoad('/api/panels');
  const [detail, setDetail] = useState<Any>(null);
  const [form, setForm] = useState<Any>(null);
  if (error) return <ErrorState text={error} retry={reload} />;
  const toggleTest = (id: number) => {
    const ids: number[] = form.testIds.includes(id) ? form.testIds.filter((x: number) => x !== id) : [...form.testIds, id];
    setForm({ ...form, testIds: ids });
  };
  const create = async () => {
    try {
      const r = await api('/api/orders', { method: 'POST', body: {
        patient: { name: form.name, phone: form.phone, sex: form.sex, birthDate: form.birthDate },
        doctor: form.doctor, testIds: form.testIds, panelId: form.panelId ? Number(form.panelId) : undefined,
        insurancePct: Number(form.insurancePct) || 0, paidMinor: toMinor(form.paid || ''),
      } });
      toast(`أُنشئ الطلب — رمز التقرير ${r.order.report_code}`);
      setForm(null); setDetail(r.order); reload();
    } catch (e: Any) { toast(e.message, 'err'); }
  };
  return (<>
    <div className="page-head"><h2>طلبات التحليل</h2>
      <button className="btn" onClick={() => setForm({ name: '', phone: '', sex: 'female', birthDate: '', doctor: '', testIds: [], panelId: '', insurancePct: 0, paid: '' })}>+ طلب جديد</button></div>
    {!data ? <Spinner /> : data.orders.length === 0 ? <Empty text="لا طلبات بعد" /> : (
      <div className="table-wrap"><table>
        <thead><tr><th>رمز التقرير</th><th>المريض</th><th>التحاليل</th><th>العينات</th><th>الإجمالي</th><th>المتبقي</th><th>الحالة</th><th /></tr></thead>
        <tbody>{data.orders.map((o: Any) => (
          <tr key={o.id}>
            <td><b>{o.report_code}</b>{o.hasCritical && ' 🚨'}</td>
            <td>{o.patient.name}<div className="muted">{o.patient.phone}</div></td>
            <td>{o.items.map((i: Any) => i.test_name).join('، ')}</td>
            <td>{o.samples.map((s: Any) => <span key={s.id} className="badge muted" style={{ marginInlineEnd: 4 }}>{s.code} · {s.stageAr}</span>)}</td>
            <td>{money(o.total_minor, tenant.currency)}</td>
            <td>{money(o.balanceMinor, tenant.currency)}</td>
            <td><Badge status={o.status} /></td>
            <td><button className="btn ghost small" onClick={() => setDetail(o)}>فتح</button></td>
          </tr>))}
        </tbody></table></div>)}
    {form && (
      <Modal title="طلب تحليل جديد" onClose={() => setForm(null)}>
        <div className="form-grid">
          <Field label="اسم المريض *"><input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} /></Field>
          <Field label="الهاتف *"><input value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} /></Field>
          <Field label="الجنس"><select value={form.sex} onChange={(e) => setForm({ ...form, sex: e.target.value })}>
            <option value="female">أنثى</option><option value="male">ذكر</option></select></Field>
          <Field label="تاريخ الولادة"><input type="date" value={form.birthDate} onChange={(e) => setForm({ ...form, birthDate: e.target.value })} /></Field>
          <Field label="الطبيب المحوِّل"><input value={form.doctor} onChange={(e) => setForm({ ...form, doctor: e.target.value })} /></Field>
          <Field label="نسبة التأمين %"><input type="number" min={0} max={100} value={form.insurancePct} onChange={(e) => setForm({ ...form, insurancePct: e.target.value })} /></Field>
          <Field label="حزمة (اختياري)"><select value={form.panelId} onChange={(e) => setForm({ ...form, panelId: e.target.value })}>
            <option value="">بدون حزمة</option>
            {(panels.data?.panels ?? []).map((p: Any) => <option key={p.id} value={p.id}>{p.name} (-{p.discount_pct}%)</option>)}
          </select></Field>
          <Field label="المدفوع الآن"><input type="number" value={form.paid} onChange={(e) => setForm({ ...form, paid: e.target.value })} /></Field>
        </div>
        <h3>التحاليل</h3>
        <div className="grid" style={{ gridTemplateColumns: 'repeat(auto-fill,minmax(170px,1fr))' }}>
          {(tests.data?.tests ?? []).filter((t: Any) => t.active).map((t: Any) => (
            <label key={t.id} className="card" style={{ cursor: 'pointer', padding: '.6rem' }}>
              <input type="checkbox" style={{ width: 'auto' }} checked={form.testIds.includes(t.id)} onChange={() => toggleTest(t.id)} />{' '}
              <b>{t.name_ar}</b> <span className="muted">({t.code})</span>
              <div className="muted">{money(t.price_minor, tenant.currency)}</div>
            </label>))}
        </div>
        <button className="btn" style={{ marginTop: '.8rem' }} onClick={create}>إنشاء الطلب وسحب العينة</button>
      </Modal>)}
    {detail && <OrderDetail order={detail} tenant={tenant} onClose={() => setDetail(null)} reload={reload} setDetail={setDetail} />}
  </>);
}

function OrderDetail({ order, tenant, onClose, reload, setDetail }: Any) {
  const toast = useToast();
  const [values, setValues] = useState<Record<number, string>>({});
  const [pay, setPay] = useState('');
  const refresh = async () => {
    const r = await api('/api/orders');
    setDetail(r.orders.find((o: Any) => o.id === order.id) ?? null);
    reload();
  };
  const enterResult = async (item: Any) => {
    try {
      const r = await api('/api/results', { method: 'POST', body: { itemId: item.id, value: Number(values[item.id]) } });
      toast(`${item.test_name}: ${r.flag.message}${r.delta.flagged ? ' · ' + r.delta.message : ''}`, r.flag.critical ? 'err' : 'ok');
      refresh();
    } catch (e: Any) { toast(e.message, 'err'); }
  };
  const validate = async (item: Any) => {
    try {
      await api(`/api/results/${item.id}/validate`, { method: 'POST', body: {} });
      toast('اعتُمدت النتيجة'); refresh();
    } catch (e: Any) {
      if (String(e.message).includes('حرجة') && window.confirm('قيمة حرجة — هل بُلّغ الطبيب؟ اضغط موافق لتأكيد التبليغ والاعتماد')) {
        await api(`/api/results/${item.id}/validate`, { method: 'POST', body: { acknowledge: true, acknowledgedBy: 'الطاقم' } });
        toast('سُجّل التبليغ واعتُمدت النتيجة'); refresh();
      } else toast(e.message, 'err');
    }
  };
  const moveSample = async (sample: Any, stage: string) => {
    const reason = stage === 'rejected' ? window.prompt('سبب رفض العينة:') ?? '' : '';
    try {
      await api(`/api/samples/${sample.id}/stage`, { method: 'PATCH', body: { stage, reason } });
      toast('حُدّثت مرحلة العينة'); refresh();
    } catch (e: Any) { toast(e.message, 'err'); }
  };
  const NEXT: Record<string, [string, string][]> = {
    collected: [['received', 'استلام'], ['rejected', 'رفض']],
    received: [['in_progress', 'بدء التحليل'], ['rejected', 'رفض']],
    in_progress: [['resulted', 'إنهاء الإدخال']],
    resulted: [['validated', 'اعتماد العينة']],
    validated: [['reported', 'إصدار التقرير']],
  };
  return (
    <Modal title={`طلب ${order.report_code} — ${order.patient.name}`} onClose={onClose}>
      <p className="muted">📞 {order.patient.phone} · الطبيب: {order.doctor || '—'} · تأمين {order.insurance_pct}%</p>
      <p>الإجمالي {money(order.total_minor, tenant.currency)} · على التأمين {money(order.insurance_minor, tenant.currency)} ·
        على المريض {money(order.patient_minor, tenant.currency)} · المتبقي <b>{money(order.balanceMinor, tenant.currency)}</b></p>
      <div className="row-actions">
        <input style={{ maxWidth: 140 }} type="number" placeholder="دفعة" value={pay} onChange={(e) => setPay(e.target.value)} />
        <button className="btn ghost small" onClick={async () => {
          await api(`/api/orders/${order.id}/pay`, { method: 'PATCH', body: { amountMinor: toMinor(pay) } });
          toast('سُجّلت الدفعة'); refresh();
        }}>تسجيل دفعة</button>
        <a className="btn ghost small" href={`/results/${tenant.slug}`} target="_blank" rel="noreferrer">بوابة المريض ↗</a>
      </div>
      <h3 style={{ marginTop: '1rem' }}>العينات</h3>
      {order.samples.map((s: Any) => (
        <p key={s.id}><b>{s.code}</b> ({s.sample_type}) — <Badge status={s.stage} />{' '}
          {(NEXT[s.stage] ?? []).map(([stage, label]) => (
            <button key={stage} className="btn ghost small" onClick={() => moveSample(s, stage)}>{label}</button>))}
          {s.reject_reason && <span className="muted"> سبب الرفض: {s.reject_reason}</span>}
        </p>))}
      <h3 style={{ marginTop: '1rem' }}>النتائج</h3>
      <div className="table-wrap"><table>
        <thead><tr><th>التحليل</th><th>القيمة</th><th>العلم</th><th>إدخال</th><th /></tr></thead>
        <tbody>{order.items.map((i: Any) => (
          <tr key={i.id}>
            <td><b>{i.test_name}</b><div className="muted">{i.test_code} · {i.unit}</div></td>
            <td>{i.value === null ? '—' : i.value}{i.delta_flag ? ' ⚠️ دلتا' : ''}</td>
            <td>{i.flag ? <Badge status={i.flag} /> : '—'}{i.validated_at ? ' ✅' : ''}</td>
            <td><input style={{ maxWidth: 110 }} type="number" step="any" value={values[i.id] ?? ''}
              onChange={(e) => setValues({ ...values, [i.id]: e.target.value })} /></td>
            <td><div className="row-actions">
              <button className="btn small" onClick={() => enterResult(i)}>حفظ</button>
              {i.value !== null && !i.validated_at &&
                <button className="btn ghost small" onClick={() => validate(i)}>اعتماد</button>}
            </div></td>
          </tr>))}
        </tbody></table></div>
      <p className="muted" style={{ fontSize: '.82rem' }}>الأعلام إرشادية لدعم مراجعة الطاقم وليست تشخيصًا. القيم الحرجة تتطلب تبليغ الطبيب وتسجيل التصعيد قبل الاعتماد.</p>
    </Modal>
  );
}

function Catalog({ tenant }: Any) {
  const toast = useToast();
  const [q, setQ] = useState('');
  const { data, error, reload } = useLoad(`/api/tests?q=${encodeURIComponent(q)}`, [q]);
  const panels = useLoad('/api/panels');
  const [form, setForm] = useState<Any>(null);
  const [panel, setPanel] = useState<Any>(null);
  if (error) return <ErrorState text={error} retry={reload} />;
  const save = async () => {
    try {
      const ranges = form.rangesText ? JSON.parse(form.rangesText) : [];
      const body = { ...form, priceMinor: toMinor(form.price || ''), turnaroundHours: Number(form.turnaroundHours) || 24, ranges };
      if (form.id) await api(`/api/tests/${form.id}`, { method: 'PATCH', body: { ...body, nameAr: form.nameAr } });
      else await api('/api/tests', { method: 'POST', body });
      toast('حُفظ التحليل'); setForm(null); reload();
    } catch (e: Any) { toast(e.message, 'err'); }
  };
  return (<>
    <div className="page-head"><h2>دليل التحاليل والحزم</h2>
      <div className="row-actions">
        <button className="btn ghost" onClick={() => setPanel({ name: '', discountPct: 10, testIds: [] })}>+ حزمة</button>
        <button className="btn" onClick={() => setForm({ code: '', nameAr: '', nameEn: '', unit: '', sampleType: 'دم', price: '', turnaroundHours: 24, rangesText: '[{"sex":"any","ageMin":0,"ageMax":120,"low":null,"high":null,"criticalLow":null,"criticalHigh":null}]' })}>+ تحليل</button>
      </div></div>
    <div className="toolbar"><input placeholder="بحث…" value={q} onChange={(e) => setQ(e.target.value)} /></div>
    {!data ? <Spinner /> : (
      <div className="table-wrap"><table>
        <thead><tr><th>الرمز</th><th>التحليل</th><th>الوحدة</th><th>السعر</th><th>النطاقات المرجعية</th><th /></tr></thead>
        <tbody>{data.tests.map((t: Any) => (
          <tr key={t.id}><td><b>{t.code}</b></td><td>{t.name_ar}<div className="muted">{t.name_en}</div></td>
            <td>{t.unit}</td><td>{money(t.price_minor, tenant.currency)}</td>
            <td className="muted">{t.ranges.map((r: Any) =>
              `${r.sex === 'any' ? 'الكل' : r.sex === 'male' ? 'ذكر' : 'أنثى'} ${r.ageMin}-${r.ageMax}: ${r.low ?? '—'}–${r.high ?? '—'}${r.criticalHigh ? ` (حرج ≥${r.criticalHigh})` : ''}`).join(' · ')}</td>
            <td><button className="btn ghost small" onClick={() => setForm({ ...t, nameAr: t.name_ar, nameEn: t.name_en,
              sampleType: t.sample_type, price: String(t.price_minor / 100), turnaroundHours: t.turnaround_hours,
              rangesText: JSON.stringify(t.ranges) })}>تعديل</button></td></tr>))}
        </tbody></table></div>)}
    <h3 style={{ marginTop: '1rem' }}>الحزم</h3>
    <div className="grid">{(panels.data?.panels ?? []).map((p: Any) => (
      <div className="card" key={p.id}><h3>{p.name}</h3>
        <p className="muted">{p.tests.map((t: Any) => t.name_ar).join('، ')}</p>
        <p>قبل الخصم {money(p.pricing.subtotalMinor, tenant.currency)} · خصم {p.discount_pct}% · <b>{money(p.pricing.totalMinor, tenant.currency)}</b></p>
      </div>))}
    </div>
    {form && (
      <Modal title={form.id ? 'تعديل تحليل' : 'تحليل جديد'} onClose={() => setForm(null)}>
        <div className="form-grid">
          {!form.id && <Field label="الرمز *"><input value={form.code} onChange={(e) => setForm({ ...form, code: e.target.value })} placeholder="HGB" /></Field>}
          <Field label="الاسم بالعربية *"><input value={form.nameAr} onChange={(e) => setForm({ ...form, nameAr: e.target.value })} /></Field>
          <Field label="الاسم بالإنجليزية"><input value={form.nameEn} onChange={(e) => setForm({ ...form, nameEn: e.target.value })} /></Field>
          <Field label="الوحدة"><input value={form.unit} onChange={(e) => setForm({ ...form, unit: e.target.value })} /></Field>
          <Field label="نوع العينة"><input value={form.sampleType} onChange={(e) => setForm({ ...form, sampleType: e.target.value })} /></Field>
          <Field label="السعر"><input type="number" value={form.price} onChange={(e) => setForm({ ...form, price: e.target.value })} /></Field>
          <Field label="زمن الإنجاز (ساعة)"><input type="number" value={form.turnaroundHours} onChange={(e) => setForm({ ...form, turnaroundHours: e.target.value })} /></Field>
        </div>
        <Field label="النطاقات المرجعية (JSON: sex, ageMin, ageMax, low, high, criticalLow, criticalHigh)">
          <textarea rows={4} dir="ltr" value={form.rangesText} onChange={(e) => setForm({ ...form, rangesText: e.target.value })} /></Field>
        <p className="muted" style={{ fontSize: '.82rem' }}>⚠️ على كل مختبر ضبط نطاقاته المرجعية المعتمدة بنفسه؛ القيم التجريبية للعرض فقط.</p>
        <button className="btn" onClick={save}>حفظ</button>
      </Modal>)}
    {panel && (
      <Modal title="حزمة جديدة" onClose={() => setPanel(null)}>
        <Field label="اسم الحزمة"><input value={panel.name} onChange={(e) => setPanel({ ...panel, name: e.target.value })} /></Field>
        <Field label="خصم الحزمة %"><input type="number" value={panel.discountPct} onChange={(e) => setPanel({ ...panel, discountPct: e.target.value })} /></Field>
        <div className="grid" style={{ gridTemplateColumns: 'repeat(auto-fill,minmax(150px,1fr))' }}>
          {(data?.tests ?? []).map((t: Any) => (
            <label key={t.id} className="card" style={{ cursor: 'pointer', padding: '.5rem' }}>
              <input type="checkbox" style={{ width: 'auto' }} checked={panel.testIds.includes(t.id)}
                onChange={() => setPanel({ ...panel, testIds: panel.testIds.includes(t.id)
                  ? panel.testIds.filter((x: number) => x !== t.id) : [...panel.testIds, t.id] })} /> {t.name_ar}
            </label>))}
        </div>
        <button className="btn" style={{ marginTop: '.8rem' }} onClick={async () => {
          await api('/api/panels', { method: 'POST', body: { ...panel, discountPct: Number(panel.discountPct) || 0 } });
          toast('حُفظت الحزمة'); setPanel(null); panels.reload();
        }}>حفظ الحزمة</button>
      </Modal>)}
  </>);
}

function Qc() {
  const toast = useToast();
  const { data, error, reload } = useLoad('/api/qc');
  const [f, setF] = useState({ testCode: 'GLU', level: 'normal', value: '', mean: '100', sd: '3' });
  if (error) return <ErrorState text={error} retry={reload} />;
  return (<>
    <div className="page-head"><h2>ضبط الجودة (Westgard-lite)</h2></div>
    <div className="card" style={{ marginBottom: '1rem' }}>
      <div className="form-grid">
        <Field label="رمز التحليل"><input value={f.testCode} onChange={(e) => setF({ ...f, testCode: e.target.value })} /></Field>
        <Field label="المستوى"><select value={f.level} onChange={(e) => setF({ ...f, level: e.target.value })}>
          <option value="low">منخفض</option><option value="normal">طبيعي</option><option value="high">مرتفع</option></select></Field>
        <Field label="القيمة المقاسة"><input type="number" step="any" value={f.value} onChange={(e) => setF({ ...f, value: e.target.value })} /></Field>
        <Field label="المتوسط المستهدف"><input type="number" step="any" value={f.mean} onChange={(e) => setF({ ...f, mean: e.target.value })} /></Field>
        <Field label="الانحراف المعياري"><input type="number" step="any" value={f.sd} onChange={(e) => setF({ ...f, sd: e.target.value })} /></Field>
      </div>
      <button className="btn" onClick={async () => {
        try {
          const r = await api('/api/qc', { method: 'POST', body: { ...f, value: Number(f.value), mean: Number(f.mean), sd: Number(f.sd) } });
          toast(r.verdict.message, r.verdict.rejected ? 'err' : 'ok'); reload();
        } catch (e: Any) { toast(e.message, 'err'); }
      }}>تسجيل قراءة QC</button>
    </div>
    {!data ? <Spinner /> : (<>
      <div className="grid">{data.summaries.map((s: Any) => (
        <div className={`card ${s.rejected ? 'result-err' : 'result-ok'}`} key={`${s.testCode}-${s.level}`}>
          <h3>{s.testCode} · {s.level}</h3>
          <p className="muted">{s.points} قراءة</p>
          <p>{s.rejected ? '⛔' : '✅'} {s.message}</p>
        </div>))}
      </div>
      <div className="table-wrap" style={{ marginTop: '1rem' }}><table>
        <thead><tr><th>التحليل</th><th>المستوى</th><th>القيمة</th><th>z</th><th>الحكم</th><th>الوقت</th></tr></thead>
        <tbody>{data.runs.slice(0, 20).map((r: Any) => (
          <tr key={r.id}><td>{r.test_code}</td><td>{r.level}</td><td>{r.value}</td><td>{r.z}</td>
            <td className="muted">{r.verdict}</td><td className="muted">{r.created_at}</td></tr>))}
        </tbody></table></div>
    </>)}
  </>);
}

function Reports({ tenant, setTenant }: Any) {
  const toast = useToast();
  const notifs = useLoad('/api/notifications');
  const [f, setF] = useState({ name: tenant.name, city: tenant.city, currency: tenant.currency, about: tenant.about ?? '' });
  return (<>
    <div className="page-head"><h2>التقارير والإعدادات</h2></div>
    <div className="grid2">
      <div className="card"><h3>تصدير CSV (يدعم العربية في Excel)</h3>
        <div className="row-actions">
          <button className="btn ghost" onClick={() => downloadCsv('/api/reports/results.csv', 'mukhtabar-results.csv').catch((e) => toast(e.message, 'err'))}>النتائج</button>
          <button className="btn ghost" onClick={() => downloadCsv('/api/reports/orders.csv', 'mukhtabar-orders.csv').catch((e) => toast(e.message, 'err'))}>الطلبات</button>
        </div>
        <h3 style={{ marginTop: '1rem' }}>سجل الإشعارات (مسجلة فقط — لا تُرسل فعليًا)</h3>
        {(notifs.data?.notifications ?? []).slice(0, 8).map((n: Any) => (
          <p key={n.id} className="muted">{n.created_at} — {n.template}: {n.body}</p>))}
      </div>
      <div className="card"><h3>بيانات المختبر</h3>
        <Field label="الاسم"><input value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></Field>
        <Field label="المدينة"><input value={f.city} onChange={(e) => setF({ ...f, city: e.target.value })} /></Field>
        <Field label="العملة"><select value={f.currency} onChange={(e) => setF({ ...f, currency: e.target.value })}>
          <option value="ILS">شيكل ₪</option><option value="JOD">دينار</option><option value="EGP">جنيه</option><option value="USD">دولار</option></select></Field>
        <Field label="نبذة"><textarea rows={3} value={f.about} onChange={(e) => setF({ ...f, about: e.target.value })} /></Field>
        <button className="btn" onClick={async () => {
          const r = await api('/api/settings', { method: 'PATCH', body: f });
          setTenant(r.tenant); toast('حُفظت الإعدادات');
        }}>حفظ</button>
        <p className="muted">بوابة نتائج المرضى: <a href={`/results/${tenant.slug}`}>/results/{tenant.slug}</a></p>
      </div>
    </div>
  </>);
}

export default function App() {
  const [tenant, setTenant] = useState<Any>(null);
  const [page, setPage] = useState('dashboard');
  const [showAuth, setShowAuth] = useState(false);
  const portalMatch = window.location.pathname.match(/^\/results\/([a-z0-9-]+)/);

  useEffect(() => {
    if (getToken() && !portalMatch) api('/api/me').then((r) => setTenant(r.tenant)).catch(() => setToken(''));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  if (portalMatch) return <ToastProvider><Portal slug={portalMatch[1]} /></ToastProvider>;
  if (!tenant) return (
    <ToastProvider>{showAuth ? <Auth onDone={setTenant} /> : <Landing onStart={() => setShowAuth(true)} />}</ToastProvider>
  );
  const nav: [string, string][] = [['dashboard', '📊 اللوحة'], ['orders', '🧾 الطلبات والنتائج'],
    ['catalog', '🔬 دليل التحاليل'], ['qc', '🎯 ضبط الجودة'], ['reports', '⚙️ التقارير والإعدادات']];
  return (
    <ToastProvider>
      <div className="shell">
        <aside className="sidebar">
          <div className="brand">مختبر<small>{tenant.name}</small></div>
          {nav.map(([key, label]) => (
            <button key={key} className={`nav-btn ${page === key ? 'active' : ''}`} onClick={() => setPage(key)}>{label}</button>))}
          <div className="spacer" style={{ flex: 1 }} />
          <button className="nav-btn" onClick={() => { setToken(''); setTenant(null); }}>🚪 <span className="logout-label">خروج</span></button>
        </aside>
        <main className="main">
          {page === 'dashboard' && <Dashboard tenant={tenant} go={setPage} />}
          {page === 'orders' && <Orders tenant={tenant} />}
          {page === 'catalog' && <Catalog tenant={tenant} />}
          {page === 'qc' && <Qc />}
          {page === 'reports' && <Reports tenant={tenant} setTenant={setTenant} />}
        </main>
      </div>
    </ToastProvider>
  );
}
