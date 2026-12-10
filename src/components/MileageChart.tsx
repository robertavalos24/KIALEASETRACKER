import { useEffect, useMemo, useRef, useState } from 'react';
import { allowanceAt, dayNumber, fmtDate, fmtInt, fromDayNumber, type Lease, type LeaseStats, type Reading } from '../lib/lease';

interface Props {
  lease: Lease;
  readings: Reading[];
  stats: LeaseStats;
  today: string;
}

const H = 220;
const M = { top: 16, right: 14, bottom: 28, left: 46 };

export function MileageChart({ lease, readings, stats, today }: Props) {
  const wrap = useRef<HTMLDivElement>(null);
  const [w, setW] = useState(340);
  const [hover, setHover] = useState<number | null>(null);

  useEffect(() => {
    const el = wrap.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setW(Math.max(260, e.contentRect.width)));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const start = dayNumber(lease.startDate);
  const end = dayNumber(stats.endDate);
  const yStep = niceStep((Math.max(stats.totalAllowance, stats.projectedTotal, stats.milesDriven) * 1.04) / 4);
  const yMax = yStep * 4;
  const iw = w - M.left - M.right;
  const ih = H - M.top - M.bottom;
  const x = (day: number) => M.left + ((day - start) / (end - start)) * iw;
  const y = (mi: number) => M.top + ih - (mi / yMax) * ih;

  const points = useMemo(
    () => [
      { date: lease.startDate, miles: 0 },
      ...readings.map((r) => ({ date: r.date, miles: Math.max(0, r.odometer - lease.startOdometer) })),
    ],
    [readings, lease.startDate, lease.startOdometer],
  );

  const actualPath = points.map((p, i) => `${i ? 'L' : 'M'}${x(dayNumber(p.date)).toFixed(1)},${y(p.miles).toFixed(1)}`).join('');
  const last = points[points.length - 1];
  const showProjection = stats.hasReadings && dayNumber(last.date) < end;

  const yTicks = [0, 1, 2, 3, 4].map((i) => i * yStep);
  const years = Math.ceil(lease.termMonths / 12);
  const xTicks = Array.from({ length: years + 1 }, (_, i) => Math.min(end, dayNumber(addYears(lease.startDate, i)))).filter(
    (d, i, a) => a.indexOf(d) === i,
  );
  const todayDay = Math.min(Math.max(dayNumber(today), start), end);

  const onMove = (e: React.PointerEvent<SVGSVGElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const px = e.clientX - rect.left;
    let best = 0;
    let bestD = Infinity;
    points.forEach((p, i) => {
      const d = Math.abs(x(dayNumber(p.date)) - px);
      if (d < bestD) {
        bestD = d;
        best = i;
      }
    });
    setHover(best);
  };

  const hp = hover !== null ? points[hover] : null;
  const hAllowed = hp ? allowanceAt(lease, hp.date) : 0;
  const hx = hp ? x(dayNumber(hp.date)) : 0;

  return (
    <div className="chart" ref={wrap}>
      <div className="chart-legend" aria-hidden="true">
        <span><i className="sw sw-actual" />Your miles</span>
        <span><i className="sw sw-proj" />Projected</span>
        <span><i className="sw sw-allow" />Allowance pace</span>
      </div>
      <svg
        width={w}
        height={H}
        role="img"
        aria-label={`Miles driven over the lease: ${fmtInt(stats.milesDriven)} so far against ${fmtInt(stats.allowedToDate)} allowed to date; projected ${fmtInt(stats.projectedTotal)} of ${fmtInt(stats.totalAllowance)} at lease end.`}
        onPointerMove={onMove}
        onPointerDown={onMove}
        onPointerLeave={() => setHover(null)}
        style={{ touchAction: 'pan-y' }}
      >
        {yTicks.map((t) => (
          <g key={t}>
            <line x1={M.left} x2={w - M.right} y1={y(t)} y2={y(t)} className="grid" />
            <text x={M.left - 8} y={y(t)} className="tick" textAnchor="end" dominantBaseline="middle">
              {t >= 1000 ? `${+(t / 1000).toFixed(1)}k` : fmtInt(t)}
            </text>
          </g>
        ))}
        {xTicks.map((d) => (
          <text key={d} x={x(d)} y={H - 8} className="tick" textAnchor={d === start ? 'start' : d === end ? 'end' : 'middle'}>
            {`${fmtDate(fromDayNumber(d), { month: 'short' })} ’${fromDayNumber(d).slice(2, 4)}`}
          </text>
        ))}
        <line x1={M.left} x2={w - M.right} y1={y(0)} y2={y(0)} className="axis" />

        {/* allowance cap */}
        <line x1={M.left} x2={w - M.right} y1={y(stats.totalAllowance)} y2={y(stats.totalAllowance)} className="cap" />
        <text x={M.left + 4} y={y(stats.totalAllowance) - 6} className="tick">
          {fmtInt(stats.totalAllowance)} mi allowance
        </text>
        {/* allowance pace */}
        <line x1={x(start)} y1={y(0)} x2={x(end)} y2={y(stats.totalAllowance)} className="allow" />

        {/* today */}
        <line x1={x(todayDay)} x2={x(todayDay)} y1={M.top} y2={y(0)} className="today" />

        {showProjection && (
          <line
            x1={x(dayNumber(last.date))}
            y1={y(last.miles)}
            x2={x(end)}
            y2={y(stats.projectedTotal)}
            className="proj"
          />
        )}
        <path d={actualPath} className="actual" />
        {points.length <= 60 &&
          points.slice(1).map((p, i) => (
            <circle key={i} cx={x(dayNumber(p.date))} cy={y(p.miles)} r={4} className="dot" />
          ))}

        {hp && (
          <g pointerEvents="none">
            <line x1={hx} x2={hx} y1={M.top} y2={y(0)} className="crosshair" />
            <circle cx={hx} cy={y(hp.miles)} r={5.5} className="dot dot-hover" />
          </g>
        )}
      </svg>
      {hp && (
        <div
          className="tooltip"
          style={{ left: Math.min(Math.max(hx, 90), w - 90), top: 26 }}
          role="status"
        >
          <strong>{fmtDate(hp.date)}</strong>
          <span>{fmtInt(hp.miles)} mi driven</span>
          <span>{fmtInt(hAllowed)} mi allowed</span>
          <span className="muted">
            {hp.miles - hAllowed >= 0 ? '+' : '−'}
            {fmtInt(Math.abs(hp.miles - hAllowed))} {hp.miles - hAllowed >= 0 ? 'over pace' : 'under pace'}
          </span>
        </div>
      )}
    </div>
  );
}

function addYears(iso: string, n: number) {
  const [y, m, d] = iso.split('-').map(Number);
  return `${y + n}-${String(m).padStart(2, '0')}-${String(Math.min(d, 28)).padStart(2, '0')}`;
}

function niceStep(v: number) {
  const pow = 10 ** Math.floor(Math.log10(Math.max(v, 1)));
  for (const m of [1, 1.2, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10]) if (m * pow >= v) return m * pow;
  return 10 * pow;
}
