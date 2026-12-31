import { useState } from 'react';
import { api, type Any } from './api';
import { ErrorState, Field, Spinner, useToast } from './ui';

// Patient result portal: /results/:slug — report code + phone, validated results only.
export default function Portal({ slug }: { slug: string }) {
  const toast = useToast();
  const [form, setForm] = useState({ code: 'RPT-DEMO01', phone: '0599200301' });
  const [data, setData] = useState<Any>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const lookup = async () => {
    setLoading(true); setError('');
    try {
      setData(await api(`/api/portal/${slug}/results`, { method: 'POST', body: form }));
    } catch (e: Any) { setError(e.message); toast(e.message, 'err'); }
    setLoading(false);
  };

  return (
    <div className="portal-wrap">
      <header style={{ textAlign: 'center', marginBottom: '1.5rem' }}>
        <h1>🔬 نتائج المختبر</h1>
        <p className="muted">أدخل رمز التقرير ورقم هاتفك لعرض نتائجك المعتمدة</p>
      </header>
      <div className="card no-print">
        <div className="form-grid">
          <Field label="رمز التقرير"><input value={form.code} onChange={(e) => setForm({ ...form, code: e.target.value })} placeholder="RPT-XXXXXX" /></Field>
          <Field label="رقم الهاتف"><input value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} placeholder="0599xxxxxx" /></Field>
        </div>
        <button className="btn" onClick={lookup} disabled={loading}>عرض النتائج</button>
        <p className="muted" style={{ fontSize: '.82rem' }}>للتجربة: RPT-DEMO01 مع 0599200301 (بيانات وهمية).</p>
      </div>
      {loading && <Spinner />}
      {error && <ErrorState text={error} />}
      {data && (
        <div className="print-area" style={{ marginTop: '1rem', textAlign: 'start' }}>
          <div style={{ textAlign: 'center' }}>
            <div className="gym-name">{data.lab.name}</div>
            <div>{data.lab.city}</div>
            {data.qr && <img src={data.qr} alt="QR" style={{ width: 90, height: 90 }} />}
          </div>
          <p><b>المريض:</b> {data.patient.name} · <b>رمز التقرير:</b> <span className="code">{data.reportCode}</span></p>
          <p><b>التاريخ:</b> {String(data.createdAt).slice(0, 16)}</p>
          <table>
            <thead><tr><th>التحليل</th><th>النتيجة</th><th>الوحدة</th><th>التقييم</th></tr></thead>
            <tbody>
              {data.items.map((i: Any, idx: number) => (
                <tr key={idx}>
                  <td>{i.testName}</td>
                  <td><b>{i.value === null ? '—' : i.value}</b></td>
                  <td>{i.unit}</td>
                  <td>{i.flagAr}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p style={{ fontSize: '.85rem' }}>{data.disclaimer}</p>
          <button className="btn no-print" onClick={() => window.print()}>🖨️ طباعة التقرير</button>
        </div>
      )}
      <p className="muted no-print" style={{ textAlign: 'center', marginTop: '2rem' }}>مدعوم بـ مختبر · Mukhtabar — مفتوح المصدر من FutureMind</p>
    </div>
  );
}
