// Core lease-mileage math. Everything here is pure so it can be unit tested.

export type BodyStyle = 'suv' | 'sedan';

export interface Lease {
  vehicleName: string;
  bodyStyle: BodyStyle;
  color: string;
  /** Lease start (delivery) date, YYYY-MM-DD */
  startDate: string;
  /** Lease length in months, e.g. 36 */
  termMonths: number;
  /** Odometer at delivery */
  startOdometer: number;
  /** Miles allowed per year, e.g. 10000 / 12000 / 15000 */
  annualMiles: number;
  /** Charge per mile over the allowance, in dollars */
  overageRate: number;
}

export interface Reading {
  id: string;
  /** YYYY-MM-DD */
  date: string;
  odometer: number;
  note?: string;
}

const DAY_MS = 86_400_000;
export const AVG_DAYS_PER_MONTH = 365.2425 / 12;

/** Parse YYYY-MM-DD to a UTC day number (DST/time-zone safe). */
export function dayNumber(iso: string): number {
  const [y, m, d] = iso.split('-').map(Number);
  return Math.round(Date.UTC(y, m - 1, d) / DAY_MS);
}

export function fromDayNumber(n: number): string {
  return new Date(n * DAY_MS).toISOString().slice(0, 10);
}

/** Today's date in the user's local time zone as YYYY-MM-DD. */
export function todayISO(now: Date = new Date()): string {
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

/** Add calendar months, clamping to the end of the month (Jan 31 + 1 mo = Feb 28/29). */
export function addMonths(iso: string, months: number): string {
  const [y, m, d] = iso.split('-').map(Number);
  const totalMonths = y * 12 + (m - 1) + months;
  const ny = Math.floor(totalMonths / 12);
  const nm = totalMonths % 12;
  const lastDay = new Date(Date.UTC(ny, nm + 1, 0)).getUTCDate();
  const nd = Math.min(d, lastDay);
  return `${ny}-${String(nm + 1).padStart(2, '0')}-${String(nd).padStart(2, '0')}`;
}

export function leaseEndDate(lease: Lease): string {
  return addMonths(lease.startDate, lease.termMonths);
}

export function totalAllowance(lease: Lease): number {
  return Math.round((lease.annualMiles * lease.termMonths) / 12);
}

/** Readings sorted oldest → newest (date, then odometer). */
export function sortReadings(readings: Reading[]): Reading[] {
  return [...readings].sort(
    (a, b) => dayNumber(a.date) - dayNumber(b.date) || a.odometer - b.odometer,
  );
}

/** Allowance that has been "earned" by a given date (linear proration by day). */
export function allowanceAt(lease: Lease, iso: string): number {
  const start = dayNumber(lease.startDate);
  const end = dayNumber(leaseEndDate(lease));
  const span = Math.max(1, end - start);
  const t = Math.min(Math.max(dayNumber(iso) - start, 0), span);
  return (totalAllowance(lease) * t) / span;
}

export type PaceStatus = 'under' | 'on-track' | 'over';

export interface LeaseStats {
  endDate: string;
  totalDays: number;
  /** Days from start to `asOf` (today), clamped to the lease. */
  daysElapsed: number;
  daysLeft: number;
  timePct: number;

  totalAllowance: number;
  hasReadings: boolean;
  latest: Reading | null;
  /** Date the mileage figures are measured at (latest reading, or start). */
  measuredOn: string;
  currentOdometer: number;
  milesDriven: number;
  milesPct: number;
  milesRemaining: number;

  /** Allowance earned as of the latest reading's date. */
  allowedToDate: number;
  /** milesDriven - allowedToDate. Positive = ahead of (over) the allowance. */
  variance: number;
  status: PaceStatus;

  /** Average miles/day since lease start. */
  avgPerDay: number;
  /** Miles/day over roughly the last 30 days of readings (null if not enough data). */
  recentPerDay: number | null;
  /** Miles/day the allowance permits over the whole lease. */
  allowedPerDay: number;

  projectedTotal: number;
  projectedOverMiles: number;
  projectedOverCost: number;
  /** Date at which the allowance runs out at the current pace (null if never). */
  runOutDate: string | null;

  /** Miles per day/week/month you can drive from today and still finish at the allowance. */
  budgetPerDay: number;
  budgetPerWeek: number;
  budgetPerMonth: number;

  /** Current overage cost if the lease ended at the latest reading with no more allowance. */
  overNowMiles: number;
}

/** A variance within this many miles (or 1% of allowance) counts as on track. */
function onTrackBand(total: number): number {
  return Math.max(100, total * 0.01);
}

export function computeStats(lease: Lease, readings: Reading[], asOf: string = todayISO()): LeaseStats {
  const start = dayNumber(lease.startDate);
  const endDate = leaseEndDate(lease);
  const end = dayNumber(endDate);
  const totalDays = Math.max(1, end - start);
  const today = dayNumber(asOf);
  const daysElapsed = Math.min(Math.max(today - start, 0), totalDays);
  const daysLeft = totalDays - daysElapsed;
  const total = totalAllowance(lease);

  const sorted = sortReadings(readings);
  const latest = sorted.length ? sorted[sorted.length - 1] : null;
  const measuredOn = latest ? latest.date : lease.startDate;
  const currentOdometer = latest ? latest.odometer : lease.startOdometer;
  const milesDriven = Math.max(0, currentOdometer - lease.startOdometer);
  const milesRemaining = total - milesDriven;

  const measuredDay = Math.min(Math.max(dayNumber(measuredOn) - start, 0), totalDays);
  const allowedToDate = allowanceAt(lease, measuredOn);
  const variance = milesDriven - allowedToDate;
  const band = onTrackBand(total);
  const status: PaceStatus = variance > band ? 'over' : variance < -band ? 'under' : 'on-track';

  const allowedPerDay = total / totalDays;
  // Average since start. With less than a week of data, blend toward the allowed
  // pace so one early road trip doesn't produce a wild projection.
  let avgPerDay: number;
  if (measuredDay <= 0) {
    avgPerDay = allowedPerDay;
  } else if (measuredDay < 7) {
    const w = measuredDay / 7;
    avgPerDay = (milesDriven / measuredDay) * w + allowedPerDay * (1 - w);
  } else {
    avgPerDay = milesDriven / measuredDay;
  }

  const recentPerDay = recentPace(sorted, lease);

  const daysAfterMeasure = totalDays - measuredDay;
  const projectedTotal = milesDriven + avgPerDay * daysAfterMeasure;
  const projectedOverMiles = Math.max(0, Math.round((projectedTotal - total) * 1000) / 1000);
  const projectedOverCost = projectedOverMiles * lease.overageRate;

  let runOutDate: string | null = null;
  if (milesRemaining <= 0) {
    runOutDate = measuredOn;
  } else if (avgPerDay > 0) {
    const d = start + measuredDay + Math.ceil(milesRemaining / avgPerDay - 1e-9);
    if (d < end) runOutDate = fromDayNumber(d);
  }

  // Budget from *today* (not from the reading date) through the end of the lease.
  const budgetDays = Math.max(1, end - Math.max(today, start));
  const budgetPerDay = Math.max(0, milesRemaining) / budgetDays;

  return {
    endDate,
    totalDays,
    daysElapsed,
    daysLeft,
    timePct: daysElapsed / totalDays,
    totalAllowance: total,
    hasReadings: sorted.length > 0,
    latest,
    measuredOn,
    currentOdometer,
    milesDriven,
    milesPct: total > 0 ? milesDriven / total : 0,
    milesRemaining,
    allowedToDate,
    variance,
    status,
    avgPerDay,
    recentPerDay,
    allowedPerDay,
    projectedTotal,
    projectedOverMiles,
    projectedOverCost,
    runOutDate,
    budgetPerDay,
    budgetPerWeek: budgetPerDay * 7,
    budgetPerMonth: budgetPerDay * AVG_DAYS_PER_MONTH,
    overNowMiles: Math.max(0, -milesRemaining),
  };
}

/** Pace over the most recent ~30 days, using the reading closest to 30 days before the latest. */
function recentPace(sorted: Reading[], lease: Lease): number | null {
  if (!sorted.length) return null;
  const latest = sorted[sorted.length - 1];
  const latestDay = dayNumber(latest.date);
  const points = [{ date: lease.startDate, odometer: lease.startOdometer }, ...sorted];
  // Among points at least 14 days older than the latest, use the one closest to 30 days old.
  let base: { date: string; odometer: number } | null = null;
  let bestGap = Infinity;
  for (const p of points) {
    const age = latestDay - dayNumber(p.date);
    if (age < 14) continue;
    const gap = Math.abs(age - 30);
    if (gap < bestGap) {
      bestGap = gap;
      base = p;
    }
  }
  if (!base) return null;
  const days = latestDay - dayNumber(base.date);
  if (days <= 0) return null;
  return Math.max(0, (latest.odometer - base.odometer) / days);
}

export interface ReadingIssue {
  level: 'error' | 'warning';
  message: string;
}

/** Validate a candidate reading against the lease and existing readings. */
export function validateReading(
  lease: Lease,
  readings: Reading[],
  candidate: { id?: string; date: string; odometer: number },
  asOf: string = todayISO(),
): ReadingIssue[] {
  const issues: ReadingIssue[] = [];
  if (!candidate.date) issues.push({ level: 'error', message: 'Pick a date.' });
  if (!Number.isFinite(candidate.odometer) || candidate.odometer <= 0) {
    issues.push({ level: 'error', message: 'Enter the odometer reading.' });
    return issues;
  }
  if (candidate.odometer < lease.startOdometer) {
    issues.push({
      level: 'error',
      message: `That's below your starting odometer (${fmtInt(lease.startOdometer)}).`,
    });
  }
  if (candidate.date && dayNumber(candidate.date) > dayNumber(asOf)) {
    issues.push({ level: 'error', message: "That date is in the future." });
  }
  if (candidate.date && dayNumber(candidate.date) < dayNumber(lease.startDate)) {
    issues.push({ level: 'warning', message: 'That date is before your lease started.' });
  }
  const others = sortReadings(readings.filter((r) => r.id !== candidate.id));
  const cd = candidate.date ? dayNumber(candidate.date) : 0;
  const before = [...others].reverse().find((r) => dayNumber(r.date) <= cd);
  const after = others.find((r) => dayNumber(r.date) > cd);
  if (before && candidate.odometer < before.odometer) {
    issues.push({
      level: 'error',
      message: `Odometers only go up — you logged ${fmtInt(before.odometer)} on ${fmtDate(before.date)}.`,
    });
  }
  if (after && candidate.odometer > after.odometer) {
    issues.push({
      level: 'error',
      message: `That's higher than your ${fmtDate(after.date)} reading (${fmtInt(after.odometer)}).`,
    });
  }
  if (before && candidate.odometer >= before.odometer) {
    const days = Math.max(1, cd - dayNumber(before.date));
    const perDay = (candidate.odometer - before.odometer) / days;
    if (perDay > 1000) {
      issues.push({
        level: 'warning',
        message: `That's ${fmtInt(perDay)} mi/day since your last reading — double-check for a typo.`,
      });
    }
  }
  return issues;
}

// ---------- formatting ----------

const intFmt = new Intl.NumberFormat('en-US', { maximumFractionDigits: 0 });
const moneyFmt = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 });

export const fmtInt = (n: number) => intFmt.format(Math.round(n));
export const fmtMoney = (n: number) => moneyFmt.format(Math.round(n));
export const fmtOne = (n: number) => (Math.round(n * 10) / 10).toLocaleString('en-US');

export function fmtDate(iso: string, opts: Intl.DateTimeFormatOptions = { month: 'short', day: 'numeric', year: 'numeric' }): string {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(y, m - 1, d).toLocaleDateString('en-US', opts);
}

export function newId(): string {
  return typeof crypto !== 'undefined' && 'randomUUID' in crypto
    ? crypto.randomUUID()
    : Math.random().toString(36).slice(2) + Date.now().toString(36);
}
