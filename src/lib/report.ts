// Printable PDF lease report (loaded on demand so jsPDF isn't in the first download).
// Uses only characters in jsPDF's built-in fonts (no special minus signs etc.).

import { jsPDF } from 'jspdf';
import { allowanceAt, computeStats, dayNumber, fmtDate, fmtInt, fmtMoney, fmtOne, todayISO } from './lease';
import type { AppData } from './store';

const INK: [number, number, number] = [25, 25, 25];
const MUTED: [number, number, number] = [102, 102, 102];
const HAIR: [number, number, number] = [225, 225, 225];
const BLUE: [number, number, number] = [37, 125, 224];
const GOOD: [number, number, number] = [0, 108, 16];
const BAD: [number, number, number] = [196, 40, 41];

export function buildReportPdf(data: AppData): void {
  const lease = data.lease!;
  const today = todayISO();
  const s = computeStats(lease, data.readings, today);
  const doc = new jsPDF({ unit: 'pt', format: 'letter' });
  const W = doc.internal.pageSize.getWidth();
  const H = doc.internal.pageSize.getHeight();
  const M = 44;
  let y = 0;

  // Header band
  doc.setFillColor(13, 17, 24);
  doc.rect(0, 0, W, 86, 'F');
  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(20);
  doc.text('Lease Mileage Report', M, 42);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(10);
  doc.setTextColor(170, 178, 190);
  doc.text(`${lease.vehicleName}   |   Generated ${fmtDate(today)}`, M, 62);
  y = 118;

  // Status line
  const over = s.variance > 0;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(15);
  doc.setTextColor(...(s.hasReadings ? (over ? BAD : GOOD) : INK));
  doc.text(
    s.hasReadings
      ? `${fmtInt(Math.abs(s.variance))} miles ${over ? 'over' : 'under'} pace as of ${fmtDate(s.measuredOn)}`
      : 'No odometer readings logged yet',
    M,
    y,
  );
  y += 18;
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(10);
  doc.setTextColor(...MUTED);
  doc.text(
    `${Math.round(s.milesPct * 100)}% of miles used with ${Math.round(s.timePct * 100)}% of the lease elapsed.`,
    M,
    y,
  );
  y += 26;

  // Key figures (2 columns x 4 rows)
  const figures: [string, string][] = [
    ['Lease term', `${lease.termMonths} months, ${fmtDate(lease.startDate)} to ${fmtDate(s.endDate)}`],
    ['Allowance', `${fmtInt(s.totalAllowance)} mi (${fmtInt(lease.annualMiles)} mi/yr)`],
    ['Odometer', `${fmtInt(s.currentOdometer)} mi (started at ${fmtInt(lease.startOdometer)})`],
    ['Miles driven', `${fmtInt(s.milesDriven)} mi`],
    ['Miles left', `${fmtInt(Math.max(0, s.milesRemaining))} mi over ${fmtInt(s.daysLeft)} days`],
    ['Budget from today', `${fmtInt(s.budgetPerDay)}/day, ${fmtInt(s.budgetPerWeek)}/week, ${fmtInt(s.budgetPerMonth)}/month`],
    ['Projected at turn-in', `${fmtInt(s.projectedTotal)} mi at ${fmtOne(s.avgPerDay)} mi/day`],
    [
      'Projected overage',
      s.projectedOverMiles <= 0
        ? 'None expected'
        : lease.overageRate > 0
          ? `${fmtInt(s.projectedOverMiles)} mi = ${fmtMoney(s.projectedOverCost)} at $${lease.overageRate.toFixed(2)}/mi`
          : `${fmtInt(s.projectedOverMiles)} mi over (no per-mile charge entered)`,
    ],
  ];
  const colW = (W - M * 2) / 2;
  figures.forEach(([label, value], i) => {
    const x = M + (i % 2) * colW;
    const rowY = y + Math.floor(i / 2) * 40;
    doc.setFontSize(8);
    doc.setTextColor(...MUTED);
    doc.text(label.toUpperCase(), x, rowY);
    doc.setFontSize(10.5);
    doc.setTextColor(...INK);
    doc.text(doc.splitTextToSize(value, colW - 14), x, rowY + 14);
  });
  y += 4 * 40 + 10;

  // Chart: miles driven vs allowance pace
  y = drawChart(doc, data, s.endDate, s.totalAllowance, s.projectedTotal, M, y, W - M * 2, 170);
  y += 28;

  // Readings table
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(12);
  doc.setTextColor(...INK);
  doc.text(`Odometer readings (${data.readings.length})`, M, y);
  y += 16;

  const cols = [M, M + 110, M + 200, M + 290, M + 390];
  const header = () => {
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.5);
    doc.setTextColor(...MUTED);
    ['DATE', 'ODOMETER', '+ MILES', 'VS. PACE', 'NOTE'].forEach((h, i) => doc.text(h, cols[i], y));
    y += 6;
    doc.setDrawColor(...HAIR);
    doc.line(M, y, W - M, y);
    y += 14;
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(9.5);
  };
  header();

  let prevOdo = lease.startOdometer;
  const rows = data.readings.map((r) => {
    const delta = r.odometer - prevOdo;
    prevOdo = r.odometer;
    const pace = r.odometer - lease.startOdometer - allowanceAt(lease, r.date);
    return { r, delta, pace };
  });
  for (const { r, delta, pace } of rows.reverse()) {
    if (y > H - 50) {
      doc.addPage();
      y = 56;
      header();
    }
    doc.setTextColor(...INK);
    doc.text(fmtDate(r.date), cols[0], y);
    doc.text(`${fmtInt(r.odometer)}`, cols[1], y);
    doc.text(`+${fmtInt(delta)}`, cols[2], y);
    doc.setTextColor(...(pace > 0 ? BAD : GOOD));
    doc.text(`${fmtInt(Math.abs(pace))} ${pace > 0 ? 'over' : 'under'}`, cols[3], y);
    doc.setTextColor(...MUTED);
    if (r.note) doc.text(doc.splitTextToSize(r.note, W - M - cols[4])[0], cols[4], y);
    y += 16;
  }

  // Footer on every page
  const pages = doc.getNumberOfPages();
  for (let p = 1; p <= pages; p++) {
    doc.setPage(p);
    doc.setFontSize(8);
    doc.setTextColor(...MUTED);
    doc.text(`Lease Mileage Tracker  |  Page ${p} of ${pages}`, M, H - 24);
  }

  doc.save(`lease-mileage-report-${today}.pdf`);
}

function drawChart(
  doc: jsPDF,
  data: AppData,
  endDate: string,
  total: number,
  projected: number,
  x: number,
  y: number,
  w: number,
  h: number,
): number {
  const lease = data.lease!;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(12);
  doc.setTextColor(...INK);
  doc.text('Miles driven vs. allowance', x, y);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(...MUTED);
  doc.text('Blue: your miles   Gray: allowance pace   Dashed: projection', x + w, y, { align: 'right' });
  y += 14;

  const left = x + 34;
  const plotW = w - 34;
  const bottom = y + h;
  const start = dayNumber(lease.startDate);
  const end = dayNumber(endDate);
  const rawStep = (Math.max(total, projected) * 1.04) / 4 || 250;
  const pow = 10 ** Math.floor(Math.log10(rawStep));
  const step = ([1, 1.2, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10].find((m) => m * pow >= rawStep) ?? 10) * pow;
  const yMax = step * 4;
  const px = (iso: string) => left + ((dayNumber(iso) - start) / (end - start)) * plotW;
  const py = (mi: number) => bottom - (mi / yMax) * h;

  // grid + labels
  doc.setDrawColor(...HAIR);
  doc.setLineWidth(0.5);
  doc.setFontSize(7.5);
  doc.setTextColor(...MUTED);
  for (let i = 0; i <= 4; i++) {
    const v = (yMax / 4) * i;
    doc.line(left, py(v), left + plotW, py(v));
    doc.text(v >= 1000 ? `${+(v / 1000).toFixed(1)}k` : `${v}`, left - 6, py(v) + 2.5, { align: 'right' });
  }
  doc.text(fmtDate(lease.startDate, { month: 'short', year: 'numeric' }), left, bottom + 11);
  doc.text(fmtDate(endDate, { month: 'short', year: 'numeric' }), left + plotW, bottom + 11, { align: 'right' });

  // allowance pace
  doc.setDrawColor(150, 150, 150);
  doc.setLineWidth(1);
  doc.setLineDashPattern([1.5, 3], 0);
  doc.line(px(lease.startDate), py(0), px(endDate), py(total));

  // actual
  const pts = [{ d: lease.startDate, m: 0 }, ...data.readings.map((r) => ({ d: r.date, m: Math.max(0, r.odometer - lease.startOdometer) }))];
  doc.setLineDashPattern([], 0);
  doc.setDrawColor(...BLUE);
  doc.setLineWidth(1.8);
  for (let i = 1; i < pts.length; i++) doc.line(px(pts[i - 1].d), py(pts[i - 1].m), px(pts[i].d), py(pts[i].m));
  doc.setFillColor(...BLUE);
  for (const p of pts.slice(1)) doc.circle(px(p.d), py(p.m), 2, 'F');

  // projection
  const last = pts[pts.length - 1];
  if (pts.length > 1 && dayNumber(last.d) < end) {
    doc.setLineDashPattern([4, 3], 0);
    doc.line(px(last.d), py(last.m), px(endDate), py(projected));
    doc.setLineDashPattern([], 0);
  }
  doc.setLineWidth(0.5);
  return bottom + 12;
}
