import { useEffect, useRef, useState } from 'react';
import { dayNumber, fmtDate, fmtInt, newId, sortReadings, todayISO, validateReading, type Lease, type Reading } from '../lib/lease';
import { IconAlert, IconX } from './Icons';

interface Props {
  lease: Lease;
  readings: Reading[];
  editing: Reading | null;
  onSave: (r: Reading) => void;
  onClose: () => void;
}

export function LogSheet({ lease, readings, editing, onSave, onClose }: Props) {
  const today = todayISO();
  const [date, setDate] = useState(editing?.date ?? today);
  const [odo, setOdo] = useState(editing ? String(editing.odometer) : '');
  const [note, setNote] = useState(editing?.note ?? '');
  const [touched, setTouched] = useState(false);
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const t = setTimeout(() => input.current?.focus(), 250);
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => {
      clearTimeout(t);
      window.removeEventListener('keydown', onKey);
    };
  }, [onClose]);

  const odometer = Number(odo.replace(/[^\d.]/g, ''));
  const issues = validateReading(lease, readings, { id: editing?.id, date, odometer }, today);
  const errors = issues.filter((i) => i.level === 'error');
  const canSave = odo !== '' && errors.length === 0;

  const prior = [...sortReadings(readings.filter((r) => r.id !== editing?.id))]
    .reverse()
    .find((r) => dayNumber(r.date) <= dayNumber(date));
  const base = prior ?? { date: lease.startDate, odometer: lease.startOdometer };
  const since = Number.isFinite(odometer) && odometer >= base.odometer ? odometer - base.odometer : null;
  const days = Math.max(0, dayNumber(date) - dayNumber(base.date));

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    setTouched(true);
    if (!canSave) return;
    onSave({ id: editing?.id ?? newId(), date, odometer, note: note.trim() || undefined });
  };

  return (
    <div className="sheet-backdrop" onClick={onClose}>
      <form
        className="sheet"
        onClick={(e) => e.stopPropagation()}
        onSubmit={submit}
        role="dialog"
        aria-modal="true"
        aria-labelledby="log-title"
      >
        <div className="sheet-grip" aria-hidden="true" />
        <div className="sheet-head">
          <h2 id="log-title">{editing ? 'Edit reading' : 'Log odometer'}</h2>
          <button type="button" className="icon-btn" onClick={onClose} aria-label="Close">
            <IconX />
          </button>
        </div>

        <label className="odo-field">
          <span className="sr-only">Odometer reading in miles</span>
          <input
            ref={input}
            inputMode="numeric"
            pattern="[0-9,]*"
            autoComplete="off"
            placeholder={prior ? fmtInt(prior.odometer) : fmtInt(lease.startOdometer)}
            value={odo ? fmtInt(odometer) : ''}
            style={{ width: `${Math.max(5, (odo ? fmtInt(odometer) : fmtInt(prior?.odometer ?? lease.startOdometer)).length) + 0.6}ch` }}
            onChange={(e) => setOdo(e.target.value.replace(/[^\d]/g, '').slice(0, 7))}
            onBlur={() => setTouched(true)}
          />
          <span className="unit">mi</span>
        </label>

        <p className="since">
          {since !== null && odo ? (
            <>
              <strong>+{fmtInt(since)} mi</strong> since {prior ? fmtDate(base.date, { month: 'short', day: 'numeric' }) : 'delivery'}
              {days > 0 && <> · {fmtInt(since / days)} mi/day</>}
            </>
          ) : prior ? (
            <>Last reading: {fmtInt(prior.odometer)} mi on {fmtDate(prior.date)}</>
          ) : (
            <>Starting odometer: {fmtInt(lease.startOdometer)} mi</>
          )}
        </p>

        <div className="row2">
          <label className="field">
            <span>Date</span>
            <input type="date" value={date} max={today} onChange={(e) => setDate(e.target.value)} required />
          </label>
          <label className="field">
            <span>Note (optional)</span>
            <input value={note} onChange={(e) => setNote(e.target.value)} placeholder="Road trip, oil change…" maxLength={80} />
          </label>
        </div>

        {(touched || odo.length >= String(lease.startOdometer).length) &&
          issues.map((i) => (
            <p key={i.message} className={`issue issue-${i.level}`} role={i.level === 'error' ? 'alert' : undefined}>
              <IconAlert width={16} height={16} /> {i.message}
            </p>
          ))}

        <button className="btn btn-primary btn-block" type="submit" disabled={!canSave}>
          {editing ? 'Save changes' : 'Save reading'}
        </button>
      </form>
    </div>
  );
}
