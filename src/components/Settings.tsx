import { useRef, useState } from 'react';
import { type Lease } from '../lib/lease';
import { downloadBackup, normalize, readingsToCsv, type AppData } from '../lib/store';
import type { CloudSync } from '../lib/useCloudSync';
import { LeaseForm } from './LeaseForm';
import { GoogleG, IconCloud } from './Icons';

interface Props {
  data: AppData;
  cloud: CloudSync;
  onSaveLease: (l: Lease) => void;
  onPreview: (l: Lease | null) => void;
  onReplace: (d: AppData) => void;
  onReset: () => void;
  onOpenCloudSync: () => void;
}

export function Settings({ data, cloud, onSaveLease, onPreview, onReplace, onReset, onOpenCloudSync }: Props) {
  const file = useRef<HTMLInputElement>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [confirmReset, setConfirmReset] = useState(false);
  const [pdfBusy, setPdfBusy] = useState(false);
  const { user } = cloud;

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

  const exportPdf = async () => {
    if (!data.lease) return;
    setPdfBusy(true);
    try {
      const { buildReportPdf } = await import('../lib/report'); // jsPDF loads only when needed
      buildReportPdf(data);
    } catch {
      setMsg("Couldn't create the PDF. Please try again.");
    } finally {
      setPdfBusy(false);
    }
  };

  return (
    <div className="stack">
      <section className="card">
        <div className="card-head">
          <h2>Cloud sync</h2>
          <span className="muted">{user ? (cloud.activeSaveId ? 'On' : 'Not linked') : 'Off'}</span>
        </div>
        <p className="fine" style={{ marginTop: 0 }}>
          {user
            ? cloud.activeSaveId
              ? `Signed in as ${user.email}. Every change syncs automatically${cloud.lastSyncedTime ? ` (last ${cloud.lastSyncedTime})` : ''}.`
              : `Signed in as ${user.email}. Link this device to a cloud save to keep it backed up.`
            : 'Sign in with Google to back up your lease and keep it in sync across your devices.'}
        </p>
        <div className="btn-row">
          <button className={user ? 'btn' : 'btn btn-primary'} onClick={user ? onOpenCloudSync : () => { void cloud.signIn().catch(() => {}); }}>
            {user ? <IconCloud width={16} height={16} /> : <GoogleG />}
            {user ? 'Manage cloud saves' : 'Sign in with Google'}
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
          <button className="btn" onClick={exportPdf} disabled={!data.lease || pdfBusy}>{pdfBusy ? 'Creating PDF…' : 'PDF report'}</button>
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
