import { useState } from 'react';
import { fmtDate, fmtInt, leaseEndDate, todayISO, totalAllowance, type BodyStyle, type Lease } from '../lib/lease';

export const PAINTS = [
  { name: 'Pearl White', hex: '#e9ebee' },
  { name: 'Midnight Black', hex: '#15171b' },
  { name: 'Steel Gray', hex: '#6b7079' },
  { name: 'Silver', hex: '#b8bdc4' },
  { name: 'Crimson Red', hex: '#b5121b' },
  { name: 'Deep Blue', hex: '#1d3f8a' },
  { name: 'Forest Green', hex: '#2f4a3a' },
  { name: 'Desert Sand', hex: '#b9a383' },
];

const MODELS: { name: string; style: BodyStyle }[] = [
  { name: 'Kia Sportage', style: 'suv' },
  { name: 'Kia Sorento', style: 'suv' },
  { name: 'Kia Telluride', style: 'suv' },
  { name: 'Kia Seltos', style: 'suv' },
  { name: 'Kia Niro', style: 'suv' },
  { name: 'Kia EV6', style: 'suv' },
  { name: 'Kia EV9', style: 'suv' },
  { name: 'Kia Carnival', style: 'suv' },
  { name: 'Kia Soul', style: 'suv' },
  { name: 'Kia K5', style: 'sedan' },
  { name: 'Kia K4', style: 'sedan' },
  { name: 'Kia Forte', style: 'sedan' },
];

const TERMS = [24, 36, 39, 48];
const MILEAGES = [7500, 10000, 12000, 15000];

export const defaultLease = (): Lease => ({
  vehicleName: 'Kia Sportage',
  bodyStyle: 'suv',
  color: PAINTS[4].hex,
  startDate: todayISO(),
  termMonths: 36,
  startOdometer: 10,
  annualMiles: 12000,
  overageRate: 0.25,
});

interface Props {
  initial: Lease | null;
  onSave: (l: Lease) => void;
  onPreview?: (l: Lease) => void;
  submitLabel: string;
}

export function LeaseForm({ initial, onSave, onPreview, submitLabel }: Props) {
  const [l, setL] = useState<Lease>(initial ?? defaultLease());
  const [customTerm, setCustomTerm] = useState(!TERMS.includes(l.termMonths));
  const [customMiles, setCustomMiles] = useState(!MILEAGES.includes(l.annualMiles));
  const [rateText, setRateText] = useState(String(l.overageRate));

  const set = <K extends keyof Lease>(k: K, v: Lease[K]) => {
    const next = { ...l, [k]: v };
    setL(next);
    onPreview?.(next);
  };

  const valid = l.startDate && l.termMonths > 0 && l.annualMiles > 0 && l.startOdometer >= 0 && l.vehicleName.trim();

  return (
    <form
      className="lease-form"
      onSubmit={(e) => {
        e.preventDefault();
        if (valid) onSave({ ...l, vehicleName: l.vehicleName.trim() });
      }}
    >
      <fieldset>
        <legend>Your car</legend>
        <label className="field">
          <span>Model</span>
          <input
            list="kia-models"
            value={l.vehicleName}
            onChange={(e) => {
              const name = e.target.value;
              const match = MODELS.find((m) => m.name.toLowerCase() === name.toLowerCase());
              const next = { ...l, vehicleName: name, bodyStyle: match ? match.style : l.bodyStyle };
              setL(next);
              onPreview?.(next);
            }}
            required
          />
          <datalist id="kia-models">
            {MODELS.map((m) => <option key={m.name} value={m.name} />)}
          </datalist>
        </label>
        <div className="field">
          <span>Shape</span>
          <div className="seg" role="radiogroup" aria-label="Body shape">
            {(['suv', 'sedan'] as const).map((s) => (
              <button type="button" key={s} role="radio" aria-checked={l.bodyStyle === s} className={l.bodyStyle === s ? 'on' : ''} onClick={() => set('bodyStyle', s)}>
                {s === 'suv' ? 'SUV / Crossover' : 'Sedan'}
              </button>
            ))}
          </div>
        </div>
        <div className="field">
          <span>Color</span>
          <div className="swatches" role="radiogroup" aria-label="Paint color">
            {PAINTS.map((p) => (
              <button
                type="button"
                key={p.hex}
                role="radio"
                aria-checked={l.color === p.hex}
                aria-label={p.name}
                title={p.name}
                className={`swatch ${l.color === p.hex ? 'on' : ''}`}
                style={{ background: p.hex }}
                onClick={() => set('color', p.hex)}
              />
            ))}
            <label className="swatch swatch-custom" title="Custom color">
              <input type="color" value={l.color} onChange={(e) => set('color', e.target.value)} aria-label="Custom color" />
            </label>
          </div>
        </div>
      </fieldset>

      <fieldset>
        <legend>Lease terms</legend>
        <div className="row2">
          <label className="field">
            <span>Lease start date</span>
            <input type="date" value={l.startDate} onChange={(e) => set('startDate', e.target.value)} required />
          </label>
          <label className="field">
            <span>Odometer at delivery</span>
            <input
              inputMode="numeric"
              value={fmtInt(l.startOdometer)}
              onChange={(e) => set('startOdometer', Number(e.target.value.replace(/[^\d]/g, '')) || 0)}
            />
          </label>
        </div>

        <div className="field">
          <span>Length (months)</span>
          <div className="chips">
            {TERMS.map((t) => (
              <button type="button" key={t} className={!customTerm && l.termMonths === t ? 'chip on' : 'chip'} onClick={() => { setCustomTerm(false); set('termMonths', t); }}>
                {t}
              </button>
            ))}
            <button type="button" className={customTerm ? 'chip on' : 'chip'} onClick={() => setCustomTerm(true)}>Other</button>
          </div>
          {customTerm && (
            <input inputMode="numeric" aria-label="Lease length in months" value={l.termMonths || ''} onChange={(e) => set('termMonths', Math.min(120, Number(e.target.value.replace(/\D/g, '')) || 0))} />
          )}
        </div>

        <div className="field">
          <span>Miles per year</span>
          <div className="chips">
            {MILEAGES.map((m) => (
              <button type="button" key={m} className={!customMiles && l.annualMiles === m ? 'chip on' : 'chip'} onClick={() => { setCustomMiles(false); set('annualMiles', m); }}>
                {m >= 1000 ? `${m / 1000}k` : m}
              </button>
            ))}
            <button type="button" className={customMiles ? 'chip on' : 'chip'} onClick={() => setCustomMiles(true)}>Other</button>
          </div>
          {customMiles && (
            <input inputMode="numeric" aria-label="Miles per year" value={l.annualMiles ? fmtInt(l.annualMiles) : ''} onChange={(e) => set('annualMiles', Number(e.target.value.replace(/\D/g, '')) || 0)} />
          )}
        </div>

        <label className="field">
          <span>Overage charge (per mile)</span>
          <div className="money">
            <span>$</span>
            <input
              inputMode="decimal"
              value={rateText}
              onChange={(e) => {
                const v = e.target.value.replace(/[^\d.]/g, '').replace(/(\..*)\./g, '$1');
                setRateText(v);
                set('overageRate', Number(v) || 0);
              }}
            />
          </div>
          <small className="muted">Check your contract — it's usually $0.15–$0.30.</small>
        </label>
      </fieldset>

      {valid && (
        <p className="summary">
          {fmtInt(totalAllowance(l))} miles total · ends {fmtDate(leaseEndDate(l))}
        </p>
      )}
      <button className="btn btn-primary btn-block" type="submit" disabled={!valid}>
        {submitLabel}
      </button>
    </form>
  );
}
