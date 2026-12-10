import { useRef, useState } from 'react';
import type { User } from 'firebase/auth';
import { jsPDF } from 'jspdf';
import { computeStats, fmtDate, fmtInt, fmtMoney, fmtOne, todayISO, type Lease } from '../lib/lease';
import { downloadBackup, normalize, readingsToCsv, type AppData } from '../lib/store';
import { LeaseForm } from './LeaseForm';
import { IconCloud, IconUpload } from './Icons';

interface Props {
  data: AppData;
  user: User | null;
  lastSyncedTime: string | null;
  activeSaveId: string | null;
  onSaveLease: (l: Lease) => void;
  onPreview: (l: Lease | null) => void;
  onReplace: (d: AppData) => void;
  onReset: () => void;
  onOpenCloudSync: () => void;
  onQuickCloudSave: () => void;
}

export function Settings({
  data,
  user,
  lastSyncedTime,
  activeSaveId,
  onSaveLease,
  onPreview,
  onReplace,
  onReset,
  onOpenCloudSync,
  onQuickCloudSave,
}: Props) {
  const file = useRef<HTMLInputElement>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [confirmReset, setConfirmReset] = useState(false);

  const importFile = async (f: File) => {
    try {
      const next = normalize(JSON.parse(await f.text()));
      if (!next.lease) throw new Error('No lease found in that file');
      onReplace(next);
      setMsg(`Imported ${next.readings.length} readings.`);
    } catch (e) {
      setMsg(`Couldn't import: ${(e as Error).message}`);
    }
  };

  const exportCsv = () => {
    const blob = new Blob([readingsToCsv(data.readings)], { type: 'text/csv' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'lease-readings.csv';
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const exportPdf = () => {
    if (!data.lease) return;
    const today = todayISO();
    const s = computeStats(data.lease, data.readings, today);
    const doc = new jsPDF({ unit: 'pt', format: 'letter' });
    let y = 50;

    doc.setFontSize(18);
    doc.text('Lease Mileage Report', 44, y);
    y += 20;
    doc.setFontSize(10);
    doc.setTextColor(100);
    doc.text(`${data.lease.vehicleName}  ·  Generated ${fmtDate(today)}`, 44, y);
    y += 28;

    doc.setTextColor(20);
    doc.setFontSize(12);
    doc.text('Lease Summary', 44, y);
    y += 18;
    doc.setFontSize(10);
    const summaryLines = [
      `Term: ${data.lease.termMonths} months (${fmtDate(data.lease.startDate)} to ${fmtDate(s.endDate)})`,
      `Total Allowance: ${fmtInt(s.totalAllowance)} mi (${fmtInt(data.lease.annualMiles)} mi/yr)`,
      `Current Odometer: ${fmtInt(s.currentOdometer)} mi (${fmtInt(s.milesDriven)} mi driven)`,
      `Remaining Allowance: ${fmtInt(Math.max(0, s.milesRemaining))} mi (${fmtOne(s.budgetPerDay)} mi/day budget)`,
      `Projected End Miles: ${fmtInt(s.projectedTotal)} mi · Projected Overage Cost: ${fmtMoney(s.projectedOverCost)}`,
    ];
    for (const line of summaryLines) {
      doc.text(line, 44, y);
      y += 16;
    }

    y += 14;
    doc.setFontSize(12);
    doc.text(`Odometer Readings (${data.readings.length})`, 44, y);
    y += 18;
    doc.setFontSize(10);
    for (const r of [...data.readings].reverse()) {
      if (y > 730) {
        doc.addPage();
        y = 50;
      }
      const notePart = r.note ? `  —  ${r.note}` : '';
      doc.text(`${r.date}    ${fmtInt(r.odometer)} mi${notePart}`, 44, y);
      y += 15;
    }

    doc.save(`lease-mileage-report-${today}.pdf`);
  };

  return (
    <div className="stack">
      <section className="card">
        <div className="card-head">
          <h2>Cloud Sync</h2>
          <span className="muted">{user ? 'Connected' : 'Local only'}</span>
        </div>
        <p className="fine" style={{ marginTop: 0 }}>
          {user
            ? `Signed in as ${user.email}.${lastSyncedTime ? ` Last synced ${lastSyncedTime}.` : ''}${activeSaveId ? ' Auto-sync is active for your linked snapshot.' : ''}`
            : 'Sign in with Google to load your saved lease from Firestore or back up your readings across devices.'}
        </p>
        <div className="btn-row">
          {user && data.lease && (
            <button className="btn btn-primary" onClick={onQuickCloudSave}>
              <IconUpload width={16} height={16} />
              Quick Save
            </button>
          )}
          <button className={user ? 'btn' : 'btn btn-primary'} onClick={onOpenCloudSync}>
            <IconCloud width={16} height={16} />
            {user ? 'Manage cloud saves' : 'Sign in & restore'}
          </button>
        </div>
      </section>

      <section className="card">
        <div className="card-head"><h2>Lease details</h2></div>
        <LeaseForm
          key={JSON.stringify(data.lease)}
          initial={data.lease}
          onPreview={onPreview}
          onSave={(l) => {
            onSaveLease(l);
            onPreview(null);
            setMsg('Lease details saved.');
          }}
          submitLabel="Save lease details"
        />
      </section>

      <section className="card">
        <div className="card-head"><h2>Your data</h2></div>
        <p className="fine">Export backups or restore JSON backups from this or previous versions of Lease Mileage Tracker.</p>
        <div className="btn-row">
          <button className="btn" onClick={() => downloadBackup(data)}>Download backup</button>
          <button className="btn" onClick={() => file.current?.click()}>Restore backup</button>
          <button className="btn" onClick={exportCsv} disabled={!data.readings.length}>Export CSV</button>
          <button className="btn" onClick={exportPdf} disabled={!data.lease}>Export PDF</button>
        </div>
        <input
          ref={file}
          type="file"
          accept="application/json,.json"
          hidden
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) importFile(f);
            e.target.value = '';
          }}
        />
        {msg && <p className="fine" role="status">{msg}</p>}
        <div className="danger-zone">
          {confirmReset ? (
            <>
              <span>Erase the local lease and all readings?</span>
              <button className="btn btn-danger btn-sm" onClick={() => { onReset(); setConfirmReset(false); }}>Erase</button>
              <button className="btn btn-ghost btn-sm" onClick={() => setConfirmReset(false)}>Cancel</button>
            </>
          ) : (
            <button className="btn btn-ghost btn-sm" onClick={() => setConfirmReset(true)}>Erase all data…</button>
          )}
        </div>
      </section>
    </div>
  );
}
