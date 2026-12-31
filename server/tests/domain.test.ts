import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  ageYears, canTransition, deltaCheck, flagResult, pickRange, priceOrder,
  turnaroundStats, westgardLite, zScore, type RefRange,
} from '../src/domain.js';

const R = (sex: RefRange['sex'], ageMin: number, ageMax: number, low: number | null, high: number | null,
  cl: number | null = null, ch: number | null = null): RefRange =>
  ({ sex, ageMin, ageMax, low, high, criticalLow: cl, criticalHigh: ch });

test('ageYears handles birthday boundary', () => {
  assert.equal(ageYears('2000-06-15', '2026-06-14'), 25);
  assert.equal(ageYears('2000-06-15', '2026-06-15'), 26);
  assert.equal(ageYears('bad', '2026-01-01'), 0);
});
test('pickRange prefers sex-specific and narrow age band', () => {
  const ranges = [R('any', 0, 120, 11, 16), R('female', 12, 120, 12, 15.5), R('any', 0, 11, 11.5, 15.5)];
  assert.equal(pickRange(ranges, 'female', 30)?.low, 12);
  assert.equal(pickRange(ranges, 'male', 8)?.low, 11.5);
  assert.equal(pickRange(ranges, 'male', 30)?.low, 11);
  assert.equal(pickRange([R('female', 12, 120, 12, 15)], 'male', 30), null);
});
test('flagResult normal/low/high', () => {
  const range = R('any', 0, 120, 70, 99, 40, 500);
  assert.equal(flagResult(85, range).flag, 'normal');
  assert.equal(flagResult(65, range).flag, 'low');
  assert.equal(flagResult(120, range).flag, 'high');
  assert.equal(flagResult(70, range).flag, 'normal');
  assert.equal(flagResult(99, range).flag, 'normal');
});
test('flagResult critical thresholds inclusive', () => {
  const range = R('any', 0, 120, 3.5, 5.1, 2.8, 6.5);
  assert.equal(flagResult(6.5, range).flag, 'critical_high');
  assert.equal(flagResult(2.8, range).flag, 'critical_low');
  assert.ok(flagResult(7.2, range).critical);
});
test('flagResult without range', () => {
  const f = flagResult(10, null);
  assert.equal(f.flag, 'no_range'); assert.equal(f.critical, false);
});
test('deltaCheck flags large change', () => {
  const d = deltaCheck(150, 100);
  assert.ok(d.flagged); assert.equal(d.changePct, 50);
});
test('deltaCheck small change and no previous', () => {
  assert.equal(deltaCheck(105, 100).flagged, false);
  assert.equal(deltaCheck(105, null).changePct, null);
  assert.equal(deltaCheck(105, 0).flagged, false);
});
test('deltaCheck respects custom threshold', () => {
  assert.ok(deltaCheck(115, 100, 10).flagged);
  assert.equal(deltaCheck(115, 100, 20).flagged, false);
});
test('sample lifecycle transitions', () => {
  assert.ok(canTransition('collected', 'received'));
  assert.ok(canTransition('resulted', 'in_progress'));
  assert.ok(canTransition('validated', 'reported'));
  assert.equal(canTransition('collected', 'reported'), false);
  assert.equal(canTransition('reported', 'received'), false);
  assert.equal(canTransition('rejected', 'received'), false);
});
test('turnaroundStats computes avg/median/within24/rejection', () => {
  const s = turnaroundStats([
    { collectedAt: '2026-01-01T08:00:00Z', reportedAt: '2026-01-01T14:00:00Z', stage: 'reported' },
    { collectedAt: '2026-01-01T08:00:00Z', reportedAt: '2026-01-03T08:00:00Z', stage: 'reported' },
    { collectedAt: '2026-01-01T08:00:00Z', reportedAt: null, stage: 'in_progress' },
    { collectedAt: '2026-01-01T08:00:00Z', reportedAt: null, stage: 'rejected' },
  ], '2026-01-03T12:00:00Z');
  assert.equal(s.avgHours, 27);
  assert.equal(s.medianHours, 27);
  assert.equal(s.within24Pct, 50);
  assert.equal(s.pending, 1);
  assert.equal(s.overduePending, 1);
  assert.equal(s.rejectionPct, 25);
});
test('turnaroundStats empty', () => {
  const s = turnaroundStats([], '2026-01-01T00:00:00Z');
  assert.equal(s.avgHours, null); assert.equal(s.total, 0);
});
test('priceOrder panel discount + insurance split', () => {
  const p = priceOrder([{ priceMinor: 2500 }, { priceMinor: 2000 }, { priceMinor: 2000 }], 15, 80);
  assert.equal(p.subtotalMinor, 6500);
  assert.equal(p.discountMinor, 975);
  assert.equal(p.totalMinor, 5525);
  assert.equal(p.insuranceMinor, 4420);
  assert.equal(p.patientMinor, 1105);
});
test('priceOrder clamps percentages', () => {
  const p = priceOrder([{ priceMinor: 1000 }], 150, -20);
  assert.equal(p.totalMinor, 0); assert.equal(p.patientMinor, 0);
});
test('zScore computation', () => {
  assert.equal(zScore(109, 100, 3), 3);
  assert.equal(zScore(100, 100, 0), 0);
});
test('westgard 1-3s rejects', () => {
  const v = westgardLite([0.5, 3.4]);
  assert.ok(v.rejected); assert.ok(v.violations[0].startsWith('1-3s'));
});
test('westgard 2-2s rejects same direction', () => {
  assert.ok(westgardLite([2.3, 2.5]).rejected);
  assert.equal(westgardLite([2.3, -2.5]).violations.some((x) => x.startsWith('2-2s')), false);
});
test('westgard R-4s rejects big swing', () => {
  const v = westgardLite([-2.2, 2.3]);
  assert.ok(v.violations.some((x) => x.startsWith('R-4s')));
});
test('westgard 4-1s and 10x trend rules', () => {
  assert.ok(westgardLite([1.2, 1.4, 1.1, 1.6]).violations.some((x) => x.startsWith('4-1s')));
  assert.ok(westgardLite(Array(10).fill(0.4)).violations.some((x) => x.startsWith('10x')));
});
test('westgard in-control and 1-2s warning', () => {
  assert.equal(westgardLite([0.2, -0.5, 0.8]).rejected, false);
  const w = westgardLite([0.2, 2.4]);
  assert.equal(w.rejected, false);
  assert.ok(w.message.includes('تحذير'));
  assert.equal(westgardLite([]).rejected, false);
});

test('flagResult one-sided range (CRP style)', () => {
  const range = R('any', 0, 120, 0, 10, null, 300);
  assert.equal(flagResult(5, range).flag, 'normal');
  assert.equal(flagResult(45, range).flag, 'high');
  assert.equal(flagResult(320, range).flag, 'critical_high');
});
test('pickRange child vs adult creatinine', () => {
  const ranges = [R('female', 12, 120, 0.5, 1.1), R('male', 12, 120, 0.7, 1.3), R('any', 0, 11, 0.3, 0.7)];
  assert.equal(pickRange(ranges, 'male', 7)?.high, 0.7);
  assert.equal(pickRange(ranges, 'female', 40)?.high, 1.1);
});
test('deltaCheck downward change flagged', () => {
  const d = deltaCheck(60, 100);
  assert.ok(d.flagged); assert.equal(d.changePct, -40);
});
test('westgard 4-1s below and 10x below', () => {
  assert.ok(westgardLite([-1.2, -1.3, -1.1, -1.5]).violations.some((x) => x.startsWith('4-1s')));
  assert.ok(westgardLite(Array(10).fill(-0.3)).violations.some((x) => x.startsWith('10x')));
});
test('priceOrder zero insurance and zero discount', () => {
  const p = priceOrder([{ priceMinor: 5000 }], 0, 0);
  assert.equal(p.patientMinor, 5000); assert.equal(p.insuranceMinor, 0);
});
