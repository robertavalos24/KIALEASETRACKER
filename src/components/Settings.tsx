import { useRef, useState } from 'react';
import type { Lease } from '../lib/lease';
import { downloadBackup, normalize, readingsToCsv, type AppData } from '../lib/store';
import { LeaseForm } from './LeaseForm';

interface Props {
  data: AppData;
  onSaveLease: (l: Lease) => void;
  onPreview: (l: Lease | null) => void;
  onReplace: (d: AppData) => void;
  onReset: () => void;
}

export function Settings({ data, onSaveLease, onPreview, onReplace, onReset }: Props) {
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

  return (
    <div className="stack">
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
        <p className="fine">Everything is stored on this device only. Make a backup now and then, especially before switching phones.</p>
        <div className="btn-row">
          <button className="btn" onClick={() => downloadBackup(data)}>Download backup</button>
          <button className="btn" onClick={() => file.current?.click()}>Restore backup</button>
          <button className="btn" onClick={exportCsv} disabled={!data.readings.length}>Export CSV</button>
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
              <span>Erase the lease and all readings?</span>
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
