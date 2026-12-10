import { describe, expect, it } from 'vitest';
import {
  addMonths,
  allowanceAt,
  computeStats,
  leaseEndDate,
  totalAllowance,
  validateReading,
  type Lease,
  type Reading,
} from './lease';

const lease: Lease = {
  vehicleName: 'Test',
  bodyStyle: 'suv',
  color: '#fff',
  startDate: '2025-01-01',
  termMonths: 36,
  startOdometer: 12,
  annualMiles: 12000,
  overageRate: 0.25,
};

const r = (date: string, odometer: number): Reading => ({ id: date, date, odometer });

describe('dates', () => {
  it('adds months and clamps to month end', () => {
    expect(addMonths('2025-01-31', 1)).toBe('2025-02-28');
    expect(addMonths('2024-01-31', 1)).toBe('2024-02-29');
    expect(addMonths('2025-11-15', 3)).toBe('2026-02-15');
    expect(leaseEndDate(lease)).toBe('2028-01-01');
  });
});

describe('allowance', () => {
  it('totals by term', () => {
    expect(totalAllowance(lease)).toBe(36000);
    expect(totalAllowance({ ...lease, termMonths: 39, annualMiles: 10000 })).toBe(32500);
  });

  it('prorates by day and clamps', () => {
    expect(allowanceAt(lease, '2025-01-01')).toBe(0);
    expect(allowanceAt(lease, '2028-01-01')).toBe(36000);
    expect(allowanceAt(lease, '2030-01-01')).toBe(36000);
    expect(allowanceAt(lease, '2024-01-01')).toBe(0);
    // 2025 has 365 days, lease is 1095 days → exactly one third
    expect(allowanceAt(lease, '2026-01-01')).toBeCloseTo(12000, 6);
  });
});

describe('computeStats', () => {
  it('handles no readings', () => {
    const s = computeStats(lease, [], '2025-06-01');
    expect(s.milesDriven).toBe(0);
    expect(s.hasReadings).toBe(false);
    expect(s.projectedOverMiles).toBe(0);
    expect(s.daysElapsed).toBe(151);
  });

  it('measures variance at the reading date, not today', () => {
    // exactly on allowance at 2026-01-01
    const s = computeStats(lease, [r('2026-01-01', 12012)], '2026-03-01');
    expect(s.milesDriven).toBe(12000);
    expect(s.variance).toBeCloseTo(0, 6);
    expect(s.status).toBe('on-track');
    expect(s.projectedTotal).toBeCloseTo(36000, 0);
    expect(s.projectedOverCost).toBeCloseTo(0, 0);
  });

  it('projects overage at the average pace', () => {
    // 15,000 miles in the first 365 days → 45,000 over 1095 days
    const s = computeStats(lease, [r('2026-01-01', 15012)], '2026-01-01');
    expect(s.status).toBe('over');
    expect(s.variance).toBeCloseTo(3000, 6);
    expect(s.projectedTotal).toBeCloseTo(45000, 6);
    expect(s.projectedOverMiles).toBeCloseTo(9000, 6);
    expect(s.projectedOverCost).toBeCloseTo(2250, 6);
    expect(s.runOutDate).toBe('2027-05-27'); // 21,000 mi left / 41.096 mi/day ≈ 511 days
    // 21,000 miles across the remaining 730 days
    expect(s.budgetPerDay).toBeCloseTo(21000 / 730, 6);
  });

  it('uses the latest reading regardless of input order', () => {
    const s = computeStats(lease, [r('2025-06-01', 5000), r('2025-03-01', 2000)], '2025-06-01');
    expect(s.currentOdometer).toBe(5000);
  });

  it('computes a recent 30-day pace', () => {
    const s = computeStats(
      lease,
      [r('2025-03-01', 2000), r('2025-03-31', 3500), r('2025-04-10', 3900)],
      '2025-04-10',
    );
    // base = 2025-03-11? no reading; closest to 30 days old (≥14) is 2025-03-01 (40d) vs 2025-03-31 (10d, too new)
    expect(s.recentPerDay).toBeCloseTo((3900 - 2000) / 40, 6);
  });

  it('reports overage already incurred', () => {
    const s = computeStats(lease, [r('2027-12-01', 37012)], '2027-12-01');
    expect(s.milesRemaining).toBe(-1000);
    expect(s.overNowMiles).toBe(1000);
    expect(s.budgetPerDay).toBe(0);
    expect(s.runOutDate).toBe('2027-12-01');
  });
});

describe('validateReading', () => {
  const readings = [r('2025-03-01', 2000), r('2025-05-01', 4000)];
  it('rejects going backwards', () => {
    const issues = validateReading(lease, readings, { date: '2025-06-01', odometer: 3500 }, '2025-07-01');
    expect(issues.some((i) => i.level === 'error')).toBe(true);
  });
  it('rejects readings above a later one', () => {
    const issues = validateReading(lease, readings, { date: '2025-04-01', odometer: 4500 }, '2025-07-01');
    expect(issues.some((i) => i.level === 'error')).toBe(true);
  });
  it('accepts a sensible reading', () => {
    const issues = validateReading(lease, readings, { date: '2025-06-01', odometer: 5000 }, '2025-07-01');
    expect(issues).toEqual([]);
  });
  it('rejects future dates', () => {
    const issues = validateReading(lease, readings, { date: '2025-08-01', odometer: 5000 }, '2025-07-01');
    expect(issues.some((i) => i.level === 'error')).toBe(true);
  });
  it('allows editing a reading in place', () => {
    const issues = validateReading(lease, readings, { id: '2025-05-01', date: '2025-05-01', odometer: 4100 }, '2025-07-01');
    expect(issues).toEqual([]);
  });
});
