import { dayNumber, fmtDate, fmtInt, fmtMoney, fmtOne, type Lease, type LeaseStats, type Reading } from '../lib/lease';
import { STATUS } from '../lib/status';
import { IconAlert, IconCheck } from './Icons';
import { MileageChart } from './MileageChart';

interface Props {
  lease: Lease;
  readings: Reading[];
  stats: LeaseStats;
  today: string;
  onLog: () => void;
}

function Meter({ value, color, marker }: { value: number; color: string; marker?: number }) {
  const v = Math.min(Math.max(value, 0), 1);
  return (
    <div className="meter" aria-hidden="true">
      <div className="meter-fill" style={{ width: `${v * 100}%`, background: color }} />
      {marker !== undefined && <div className="meter-mark" style={{ left: `${Math.min(Math.max(marker, 0), 1) * 100}%` }} />}
    </div>
  );
}

export function Dashboard({ lease, readings, stats: s, today, onLog }: Props) {
  const staleDays = s.latest ? dayNumber(today) - dayNumber(s.latest.date) : null;
  const leaseOver = s.daysLeft === 0;
  const overColor = s.milesPct > s.timePct + 0.02 ? STATUS.critical : s.milesPct > s.timePct ? STATUS.warning : STATUS.good;

  return (
    <div className="stack">
      {!s.hasReadings && (
        <section className="card callout">
          <h2>Log your first reading</h2>
          <p>Read the odometer on your dash and add it. Everything below updates instantly.</p>
          <button className="btn btn-primary" onClick={onLog}>Log odometer</button>
        </section>
      )}
      {staleDays !== null && staleDays >= 14 && !leaseOver && (
        <button className="card nudge" onClick={onLog}>
          <IconAlert width={18} height={18} />
          <span>Last reading was {staleDays} days ago. Log a fresh one for an accurate projection.</span>
        </button>
      )}

      <div className="grid2">
        <section className="card stat">
          <span className="label">Miles used</span>
          <span className="value">{fmtInt(s.milesDriven)}</span>
          <span className="sub">of {fmtInt(s.totalAllowance)} · {Math.round(s.milesPct * 100)}%</span>
          <Meter value={s.milesPct} color={overColor} marker={s.timePct} />
        </section>
        <section className="card stat">
          <span className="label">Lease time</span>
          <span className="value">{fmtInt(s.daysLeft)}<small> days left</small></span>
          <span className="sub">ends {fmtDate(s.endDate)}</span>
          <Meter value={s.timePct} color="#8a93a3" />
        </section>
      </div>

      {!leaseOver && (
        <section className="card">
          <div className="card-head">
            <h2>Your mileage budget</h2>
            <span className="muted">to finish on {fmtInt(s.totalAllowance)}</span>
          </div>
          {s.milesRemaining > 0 ? (
            <div className="budget">
              <div><span className="value">{fmtInt(s.budgetPerDay)}</span><span className="label">per day</span></div>
              <div><span className="value">{fmtInt(s.budgetPerWeek)}</span><span className="label">per week</span></div>
              <div><span className="value">{fmtInt(s.budgetPerMonth)}</span><span className="label">per month</span></div>
            </div>
          ) : (
            <p className="issue issue-error"><IconAlert width={16} height={16} /> You've used your full allowance. Every mile from here costs ${lease.overageRate.toFixed(2)}.</p>
          )}
          <p className="fine">
            {fmtInt(Math.max(0, s.milesRemaining))} miles left over {fmtInt(s.daysLeft)} days. Your allowance averages {fmtOne(s.allowedPerDay)} mi/day.
          </p>
        </section>
      )}

      <section className="card">
        <div className="card-head">
          <h2>{leaseOver ? 'Lease result' : 'At lease end'}</h2>
          <span className="muted">at your average pace</span>
        </div>
        <div className="proj">
          <div>
            <span className="label">Projected miles</span>
            <span className="value">{fmtInt(s.projectedTotal)}</span>
          </div>
          <div>
            <span className="label">Projected overage cost</span>
            {s.projectedOverMiles > 0 ? (
              <span className="value" style={{ color: STATUS.critical }}>
                {fmtMoney(s.projectedOverCost)}
              </span>
            ) : (
              <span className="value">$0</span>
            )}
          </div>
        </div>
        {s.projectedOverMiles > 0 ? (
          <p className="pill pill-critical"><IconAlert width={16} height={16} /> {fmtInt(s.projectedOverMiles)} mi over at ${lease.overageRate.toFixed(2)}/mi{s.runOutDate ? ` · allowance runs out ${fmtDate(s.runOutDate)}` : ''}</p>
        ) : s.hasReadings ? (
          <p className="pill pill-good"><IconCheck width={16} height={16} /> On course to finish {fmtInt(s.totalAllowance - s.projectedTotal)} mi under</p>
        ) : null}
        <dl className="paces">
          <div><dt>Your average</dt><dd>{fmtOne(s.avgPerDay)} mi/day</dd></div>
          <div><dt>Last ~30 days</dt><dd>{s.recentPerDay === null ? '—' : `${fmtOne(s.recentPerDay)} mi/day`}</dd></div>
          <div><dt>Allowance pace</dt><dd>{fmtOne(s.allowedPerDay)} mi/day</dd></div>
        </dl>
      </section>

      <section className="card">
        <div className="card-head">
          <h2>Miles over the lease</h2>
          <span className="muted">tap the chart</span>
        </div>
        <MileageChart lease={lease} readings={readings} stats={s} today={today} />
      </section>
    </div>
  );
}
