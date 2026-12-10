import { useState } from 'react';
import { allowanceAt, dayNumber, fmtDate, fmtInt, type Lease, type Reading } from '../lib/lease';
import { IconEdit, IconTrash } from './Icons';

interface Props {
  lease: Lease;
  readings: Reading[];
  onEdit: (r: Reading) => void;
  onDelete: (id: string) => void;
  onAdd: () => void;
}

export function History({ lease, readings, onEdit, onDelete, onAdd }: Props) {
  const [confirm, setConfirm] = useState<string | null>(null);

  if (!readings.length) {
    return (
      <section className="card empty">
        <h2>No readings yet</h2>
        <p>Check your dash and log the odometer. Once a week or so is plenty for an accurate projection.</p>
        <button className="btn btn-primary" onClick={onAdd}>Log first reading</button>
      </section>
    );
  }

  const rows = readings.map((r, i) => {
    const prev = i > 0 ? readings[i - 1] : { date: lease.startDate, odometer: lease.startOdometer };
    const delta = r.odometer - prev.odometer;
    const days = dayNumber(r.date) - dayNumber(prev.date);
    const driven = r.odometer - lease.startOdometer;
    const pace = driven - allowanceAt(lease, r.date);
    return { r, delta, days, driven, pace };
  });

  return (
    <section className="card">
      <div className="card-head">
        <h2>Reading history</h2>
        <span className="muted">{readings.length} logged</span>
      </div>
      <ul className="history">
        {[...rows].reverse().map(({ r, delta, days, driven, pace }) => (
          <li key={r.id}>
            <div className="h-main">
              <div className="h-odo">{fmtInt(r.odometer)} <small>mi</small></div>
              <div className="h-date">{fmtDate(r.date, { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' })}</div>
              {r.note && <div className="h-note">{r.note}</div>}
            </div>
            <div className="h-stats">
              <span>+{fmtInt(delta)} mi{days > 0 ? ` / ${days}d` : ''}</span>
              <span className="muted">{fmtInt(driven)} total</span>
              <span className={pace > 0 ? 'pace-over' : 'pace-under'}>
                {pace > 0 ? '▲' : '▼'} {fmtInt(Math.abs(pace))} {pace > 0 ? 'over' : 'under'}
              </span>
            </div>
            <div className="h-actions">
              {confirm === r.id ? (
                <>
                  <button className="btn btn-danger btn-sm" onClick={() => { onDelete(r.id); setConfirm(null); }}>Delete</button>
                  <button className="btn btn-ghost btn-sm" onClick={() => setConfirm(null)}>Cancel</button>
                </>
              ) : (
                <>
                  <button className="icon-btn" onClick={() => onEdit(r)} aria-label={`Edit reading from ${fmtDate(r.date)}`}><IconEdit width={18} height={18} /></button>
                  <button className="icon-btn" onClick={() => setConfirm(r.id)} aria-label={`Delete reading from ${fmtDate(r.date)}`}><IconTrash width={18} height={18} /></button>
                </>
              )}
            </div>
          </li>
        ))}
        <li className="h-start">
          <div className="h-main">
            <div className="h-odo">{fmtInt(lease.startOdometer)} <small>mi</small></div>
            <div className="h-date">Delivery · {fmtDate(lease.startDate)}</div>
          </div>
        </li>
      </ul>
    </section>
  );
}
