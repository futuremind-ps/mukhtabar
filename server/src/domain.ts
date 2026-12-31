// Mukhtabar domain engine — pure, dependency-free. Money is integer minor units.
// Record-keeping only: flags support lab staff review; this is NOT diagnosis or medical advice.

export const todayISO = (d = new Date()): string => d.toISOString().slice(0, 10);
const parse = (iso: string): number => Date.parse(`${iso.slice(0, 10)}T00:00:00Z`);
export const isDate = (s: unknown): s is string =>
  typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(parse(s));
export function addDays(iso: string, days: number): string {
  return new Date(parse(iso) + days * 86400000).toISOString().slice(0, 10);
}
export const diffDays = (from: string, to: string): number =>
  Math.round((parse(to) - parse(from)) / 86400000);
/** Add months, clamping to month end (Jan 31 + 1mo = Feb 28/29). */
export function addMonthsClamped(iso: string, months: number): string {
  const [y, m, d] = iso.split('-').map(Number);
  const total = (m - 1) + months;
  const ny = y + Math.floor(total / 12);
  const nm = ((total % 12) + 12) % 12;
  const lastDay = new Date(Date.UTC(ny, nm + 1, 0)).getUTCDate();
  const day = Math.min(d, lastDay);
  return `${ny}-${String(nm + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

// ---------- Arabic text & phone ----------
export function normalizeArabic(input: string): string {
  return (input || '')
    .replace(/[٠-٩]/g, (c) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(c)))
    .replace(/[۰-۹]/g, (c) => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(c)))
    .replace(/[ً-ٰٟ]/g, '') // diacritics
    .replace(/ـ/g, '') // tatweel
    .replace(/[إأآا]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/ى/g, 'ي')
    .replace(/ؤ/g, 'و')
    .replace(/ئ/g, 'ي')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}
export const searchKey = (...parts: (string | null | undefined)[]): string =>
  normalizeArabic(parts.filter(Boolean).join(' '));
export function normalizePhone(input: string): string {
  let p = normalizeArabic(input || '').replace(/[\s\-()]/g, '');
  if (p.startsWith('+')) p = p.slice(1);
  if (p.startsWith('00')) p = p.slice(2);
  if (/^0\d{8,9}$/.test(p)) p = `970${p.slice(1)}`; // local PS mobile -> intl
  return p;
}
export const isValidPhone = (input: string): boolean => /^\d{9,15}$/.test(normalizePhone(input));
export const isValidSlug = (s: string): boolean => /^[a-z0-9][a-z0-9-]{1,48}[a-z0-9]$/.test(s);
export function codeFrom(prefix: string, seed: number): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let n = Math.abs(seed) + 7919; let out = '';
  for (let i = 0; i < 6; i++) { out += chars[n % chars.length]; n = Math.floor(n / chars.length) + 31 * (i + 1); }
  return `${prefix}-${out}`;
}
export const csvCell = (v: string | number | null | undefined): string => {
  const s = String(v ?? '');
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};
export function buildCsv(headers: string[], rows: (string | number | null | undefined)[][]): string {
  return '\uFEFF' + [headers, ...rows].map((r) => r.map(csvCell).join(',')).join('\r\n') + '\r\n';
}
export const moneyAr = (minor: number, currency = 'ILS'): string => {
  const symbol = currency === 'ILS' ? '₪' : currency === 'JOD' ? 'د.أ' : currency === 'EGP' ? 'ج.م' : currency === 'USD' ? '$' : currency;
  return `${(minor / 100).toFixed(2)} ${symbol}`;
};
export const median = (xs: number[]): number => {
  if (!xs.length) return 0;
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : Math.round(((s[m - 1] + s[m]) / 2) * 10) / 10;
};

// ---------- Reference ranges by age/sex ----------
export interface RefRange {
  sex: 'any' | 'male' | 'female'; ageMin: number; ageMax: number; // years, inclusive
  low: number | null; high: number | null;
  criticalLow: number | null; criticalHigh: number | null;
}
export function ageYears(birthDate: string, onDate: string): number {
  if (!isDate(birthDate) || !isDate(onDate)) return 0;
  const [by, bm, bd] = birthDate.split('-').map(Number);
  const [oy, om, od] = onDate.split('-').map(Number);
  let age = oy - by;
  if (om < bm || (om === bm && od < bd)) age -= 1;
  return Math.max(0, age);
}
export function pickRange(ranges: RefRange[], sex: string, age: number): RefRange | null {
  const candidates = ranges.filter((r) =>
    (r.sex === 'any' || r.sex === sex) && age >= r.ageMin && age <= r.ageMax);
  if (!candidates.length) return null;
  // Prefer sex-specific, then narrowest age band.
  return candidates.sort((a, b) =>
    Number(b.sex !== 'any') - Number(a.sex !== 'any') ||
    (a.ageMax - a.ageMin) - (b.ageMax - b.ageMin))[0];
}
export type Flag = 'normal' | 'low' | 'high' | 'critical_low' | 'critical_high' | 'no_range';
export const FLAG_AR: Record<Flag, string> = {
  normal: 'طبيعي', low: 'منخفض', high: 'مرتفع',
  critical_low: 'حرج — منخفض جدًا', critical_high: 'حرج — مرتفع جدًا', no_range: 'لا نطاق مرجعي',
};
export function flagResult(value: number, range: RefRange | null): { flag: Flag; critical: boolean; message: string } {
  if (!range) return { flag: 'no_range', critical: false, message: 'لا يوجد نطاق مرجعي لهذا العمر/الجنس — راجع يدويًا' };
  if (range.criticalLow !== null && value <= range.criticalLow)
    return { flag: 'critical_low', critical: true, message: 'قيمة حرجة منخفضة — بلّغ الطبيب فورًا وسجّل التصعيد' };
  if (range.criticalHigh !== null && value >= range.criticalHigh)
    return { flag: 'critical_high', critical: true, message: 'قيمة حرجة مرتفعة — بلّغ الطبيب فورًا وسجّل التصعيد' };
  if (range.low !== null && value < range.low) return { flag: 'low', critical: false, message: 'أقل من النطاق المرجعي' };
  if (range.high !== null && value > range.high) return { flag: 'high', critical: false, message: 'أعلى من النطاق المرجعي' };
  return { flag: 'normal', critical: false, message: 'ضمن النطاق المرجعي' };
}

// ---------- Delta check vs previous result ----------
export function deltaCheck(current: number, previous: number | null, thresholdPct = 30):
  { flagged: boolean; changePct: number | null; message: string } {
  if (previous === null || previous === 0)
    return { flagged: false, changePct: null, message: 'لا نتيجة سابقة للمقارنة' };
  const changePct = Math.round(((current - previous) / Math.abs(previous)) * 1000) / 10;
  const flagged = Math.abs(changePct) >= thresholdPct;
  return {
    flagged, changePct,
    message: flagged
      ? `تغيّر ${changePct}% عن النتيجة السابقة (${previous}) — تحقق من العينة والهوية قبل الاعتماد`
      : `تغيّر ${changePct}% عن النتيجة السابقة — ضمن الحد المعتاد`,
  };
}

// ---------- Sample lifecycle & turnaround ----------
export const SAMPLE_STAGES = ['collected', 'received', 'in_progress', 'resulted', 'validated', 'reported', 'rejected'] as const;
export type SampleStage = (typeof SAMPLE_STAGES)[number];
export const SAMPLE_STAGE_AR: Record<SampleStage, string> = {
  collected: 'سُحبت', received: 'استُلمت', in_progress: 'قيد التحليل',
  resulted: 'أُدخلت النتائج', validated: 'اعتُمدت', reported: 'صدر التقرير', rejected: 'مرفوضة',
};
const NEXT: Record<string, string[]> = {
  collected: ['received', 'rejected'], received: ['in_progress', 'rejected'],
  in_progress: ['resulted', 'rejected'], resulted: ['validated', 'in_progress'],
  validated: ['reported'], reported: [], rejected: [],
};
export const canTransition = (from: string, to: string): boolean => (NEXT[from] ?? []).includes(to);
export function turnaroundStats(samples: { collectedAt: string; reportedAt: string | null; stage: string }[], nowIso: string) {
  const done = samples.filter((s) => s.reportedAt);
  const hours = done.map((s) => (Date.parse(s.reportedAt as string) - Date.parse(s.collectedAt)) / 3600000);
  const avgHours = hours.length ? Math.round((hours.reduce((a, b) => a + b, 0) / hours.length) * 10) / 10 : null;
  const medianHours = hours.length ? median(hours) : null;
  const within24Pct = hours.length ? Math.round((hours.filter((h) => h <= 24).length / hours.length) * 100) : null;
  const pending = samples.filter((s) => !['reported', 'rejected'].includes(s.stage));
  const overduePending = pending.filter((s) => (Date.parse(nowIso) - Date.parse(s.collectedAt)) / 3600000 > 24).length;
  const rejected = samples.filter((s) => s.stage === 'rejected').length;
  return {
    total: samples.length, reported: done.length, pending: pending.length, overduePending,
    rejected, rejectionPct: samples.length ? Math.round((rejected / samples.length) * 100) : 0,
    avgHours, medianHours, within24Pct,
  };
}

// ---------- Panel pricing & insurance split ----------
export function priceOrder(
  items: { priceMinor: number }[], panelDiscountPct: number, insurancePct: number,
): { subtotalMinor: number; discountMinor: number; totalMinor: number; insuranceMinor: number; patientMinor: number } {
  const subtotalMinor = items.reduce((s, i) => s + Math.max(0, i.priceMinor), 0);
  const discountMinor = Math.round(subtotalMinor * Math.min(100, Math.max(0, panelDiscountPct)) / 100);
  const totalMinor = subtotalMinor - discountMinor;
  const insuranceMinor = Math.round(totalMinor * Math.min(100, Math.max(0, insurancePct)) / 100);
  return { subtotalMinor, discountMinor, totalMinor, insuranceMinor, patientMinor: totalMinor - insuranceMinor };
}

// ---------- QC: Westgard-lite ----------
export interface QcVerdict { violations: string[]; rejected: boolean; message: string }
/** Simplified Westgard rules on z-scores: 1-3s, 2-2s, R-4s, 4-1s, 10x (warning 1-2s). */
export function westgardLite(zScores: number[]): QcVerdict {
  const violations: string[] = [];
  const z = zScores;
  const last = z[z.length - 1];
  if (last === undefined) return { violations, rejected: false, message: 'لا قراءات ضبط جودة بعد' };
  if (Math.abs(last) > 3) violations.push('1-3s: قراءة تتجاوز 3 انحرافات معيارية');
  const prev = z[z.length - 2];
  if (prev !== undefined && Math.abs(last) > 2 && Math.abs(prev) > 2 && Math.sign(last) === Math.sign(prev))
    violations.push('2-2s: قراءتان متتاليتان تتجاوزان 2SD بنفس الاتجاه');
  if (prev !== undefined && Math.abs(last - prev) > 4)
    violations.push('R-4s: الفرق بين قراءتين متتاليتين يتجاوز 4SD');
  const last4 = z.slice(-4);
  if (last4.length === 4 && last4.every((v) => v > 1)) violations.push('4-1s: أربع قراءات متتالية فوق +1SD');
  if (last4.length === 4 && last4.every((v) => v < -1)) violations.push('4-1s: أربع قراءات متتالية تحت -1SD');
  const last10 = z.slice(-10);
  if (last10.length === 10 && last10.every((v) => v > 0)) violations.push('10x: عشر قراءات متتالية فوق المتوسط');
  if (last10.length === 10 && last10.every((v) => v < 0)) violations.push('10x: عشر قراءات متتالية تحت المتوسط');
  const rejected = violations.length > 0;
  const warning = !rejected && Math.abs(last) > 2;
  return {
    violations, rejected,
    message: rejected ? `مرفوض — ${violations.join('؛ ')}. أوقف الإصدار وراجع الجهاز/الكواشف`
      : warning ? 'تحذير 1-2s: قراءة تتجاوز 2SD — راقب القراءة التالية'
      : 'ضبط الجودة ضمن الحدود',
  };
}
export const zScore = (value: number, mean: number, sd: number): number =>
  sd > 0 ? Math.round(((value - mean) / sd) * 100) / 100 : 0;

// ---------- Codes ----------
export const sampleCode = (seed: number): string => codeFrom('LAB', seed);
export const reportCode = (seed: number): string => codeFrom('RPT', seed + 4242);
export function isCriticalFlag(flag: string): boolean {
  return flag === 'critical_low' || flag === 'critical_high';
}
