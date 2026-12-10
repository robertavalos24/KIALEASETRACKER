import { Component, lazy, Suspense, useCallback, useMemo, useRef, useState, type ReactNode } from 'react';
import { computeStats, fmtDate, fmtInt, todayISO, type Lease, type Reading } from './lib/lease';
import { normalize, useAppData } from './lib/store';
import { useCloudSync, type SyncStatus } from './lib/useCloudSync';
import { isCancelled } from './lib/cloud';
import { headline, STATUS, toneFor } from './lib/status';
import { Dashboard } from './components/Dashboard';
import { History } from './components/History';
import { LogSheet } from './components/LogSheet';
import { Settings } from './components/Settings';
import { LeaseForm } from './components/LeaseForm';
import { CloudSyncSheet } from './components/CloudSyncSheet';
import {
  GoogleG,
  IconAlert,
  IconArrowDown,
  IconCheck,
  IconCloud,
  IconGauge,
  IconList,
  IconPlus,
  IconSettings,
} from './components/Icons';

const CarScene = lazy(() => import('./three/CarScene'));

type Tab = 'home' | 'history' | 'settings';

/** If WebGL isn't available, keep the app fully usable without the 3D scene. */
class SceneBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  render() {
    return this.state.failed ? <div className="scene scene-fallback" /> : this.props.children;
  }
}

const BADGE: Record<SyncStatus, { label: string; cls: string }> = {
  off: { label: 'Sign in', cls: '' },
  unlinked: { label: 'Not synced', cls: 'warn' },
  pending: { label: 'Saving…', cls: 'busy' },
  syncing: { label: 'Syncing…', cls: 'busy' },
  synced: { label: 'Synced', cls: 'connected' },
  offline: { label: 'Offline', cls: 'warn' },
  error: { label: 'Sync issue', cls: 'warn' },
};

export default function App() {
  const { data, saveLease, upsertReading, deleteReading, replaceAll, reset } = useAppData();
  const [tab, setTab] = useState<Tab>('home');
  const [sheet, setSheet] = useState<{ editing: Reading | null } | null>(null);
  const [cloudOpen, setCloudOpen] = useState(false);
  const [preview, setPreview] = useState<Lease | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const importFileRef = useRef<HTMLInputElement>(null);
  const today = todayISO();

  const flash = useCallback((m: string) => {
    setToast(m);
    window.setTimeout(() => setToast((cur) => (cur === m ? null : cur)), 2800);
  }, []);

  const cloud = useCloudSync(data, replaceAll, flash);

  const lease = data.lease;
  const shownLease = preview ?? lease;
  const stats = useMemo(() => (lease ? computeStats(lease, data.readings, today) : null), [lease, data.readings, today]);

  const openLog = useCallback(() => setSheet({ editing: null }), []);
  const closeLog = useCallback(() => setSheet(null), []);

  const handleImportJson = useCallback(
    async (file: File) => {
      try {
        const next = normalize(JSON.parse(await file.text()));
        if (!next.lease) throw new Error('No lease found in that file');
        replaceAll(next);
        flash(`Restored ${next.readings.length} readings from backup`);
      } catch (e) {
        flash(`Couldn't import: ${(e as Error).message}`);
      }
    },
    [replaceAll, flash],
  );

  const signInFromOnboarding = useCallback(async () => {
    if (cloud.user) {
      setCloudOpen(true);
      return;
    }
    try {
      await cloud.signIn(); // the sync hook restores the newest save automatically
    } catch (e) {
      if (!isCancelled(e)) setCloudOpen(true);
    }
  }, [cloud]);

  const cloudSheet = cloudOpen ? (
    <CloudSyncSheet cloud={cloud} lease={lease} readings={data.readings} onClose={() => setCloudOpen(false)} />
  ) : null;

  if (!lease || !stats) {
    return (
      <div className="app onboarding">
        <header className="onb-hero">
          <SceneBoundary>
            <Suspense fallback={<div className="scene" />}>
              <CarScene
                color={(preview ?? lease)?.color ?? '#b5121b'}
                bodyStyle={(preview ?? lease)?.bodyStyle ?? 'suv'}
                milesPct={0.35}
                timePct={0.4}
                ringColor={STATUS.good}
              />
            </Suspense>
          </SceneBoundary>
          <div className="onb-copy">
            <h1>Lease Mileage Tracker</h1>
            <p>Know exactly where you stand on miles, every day of your lease.</p>
            <IconArrowDown className="bounce" />
          </div>
        </header>
        <main className="content">
          <section className="card callout onb-restore">
            <div className="card-head">
              <h2>Already tracking?</h2>
              <span className="muted">{cloud.user ? cloud.user.email : ''}</span>
            </div>
            <p>
              {cloud.restoring
                ? 'Looking for your saved lease…'
                : cloud.user
                  ? 'No cloud save found for this account yet. Set up your lease below and it will back up automatically.'
                  : 'Sign in with Google to bring back your lease and odometer history.'}
            </p>
            <div className="btn-row" style={{ marginTop: 0 }}>
              <button className="btn btn-primary" onClick={signInFromOnboarding} disabled={cloud.restoring || !cloud.authReady}>
                <GoogleG />
                {cloud.user ? 'Open cloud saves' : 'Sign in with Google'}
              </button>
              <button className="btn" onClick={() => importFileRef.current?.click()}>
                Import backup file
              </button>
            </div>
            <input
              ref={importFileRef}
              type="file"
              accept="application/json,.json"
              hidden
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) void handleImportJson(f);
                e.target.value = '';
              }}
            />
          </section>

          <section className="card">
            <div className="card-head"><h2>Set up your lease</h2></div>
            <LeaseForm initial={null} onPreview={setPreview} onSave={(l) => { saveLease(l); setPreview(null); }} submitLabel="Start tracking" />
          </section>
        </main>
        {cloudSheet}
        {toast && <div className="toast" role="status">{toast}</div>}
      </div>
    );
  }

  const head = headline(stats);
  const tone = toneFor(stats);
  const variance = Math.round(stats.variance);
  const badge = BADGE[cloud.authReady ? cloud.status : 'off'];
  const suggestion = cloud.suggestions?.[0];

  return (
    <div className="app">
      <header className={tab === 'home' ? 'hero' : 'hero hero-compact'}>
        <div className="hero-top">
          <div>
            <div className="eyebrow">{lease.vehicleName}</div>
            <div className="odo-now">{fmtInt(stats.currentOdometer)} <small>mi on the odometer</small></div>
          </div>
          <button
            className={`cloud-btn ${badge.cls}`}
            onClick={() => setCloudOpen(true)}
            aria-label={`Cloud sync: ${badge.label}`}
            title={cloud.statusMessage ?? (cloud.user ? `Signed in as ${cloud.user.email}` : 'Sign in to sync')}
          >
            {cloud.user?.photoURL ? (
              <img className="cloud-avatar" src={cloud.user.photoURL} alt="" referrerPolicy="no-referrer" />
            ) : (
              <IconCloud width={16} height={16} />
            )}
            <span>{badge.label}</span>
            {cloud.status === 'synced' && <span className="cloud-dot" aria-hidden="true" />}
          </button>
        </div>

        <SceneBoundary>
          <Suspense fallback={<div className="scene" />}>
            <CarScene
              color={shownLease!.color}
              bodyStyle={shownLease!.bodyStyle}
              milesPct={stats.milesPct}
              timePct={stats.timePct}
              ringColor={STATUS[tone]}
            />
          </Suspense>
        </SceneBoundary>

        <div className="hero-bottom">
          {stats.hasReadings ? (
            <div className="variance">
              <span className="big">{fmtInt(Math.abs(variance))}</span>
              <span className="big-unit">mi {variance > 0 ? 'over' : 'under'} pace</span>
            </div>
          ) : (
            <div className="variance"><span className="big-unit">No readings yet</span></div>
          )}
          <span className={`pill pill-${head.tone}`}>
            {head.tone === 'good' ? <IconCheck width={16} height={16} /> : <IconAlert width={16} height={16} />}
            {head.label}
          </span>
          <p className="ring-key">
            Ring = miles used ({Math.round(stats.milesPct * 100)}%) · white tick = time elapsed ({Math.round(stats.timePct * 100)}%)
            {stats.hasReadings && <> · as of {fmtDate(stats.measuredOn, { month: 'short', day: 'numeric' })}</>}
          </p>
        </div>
      </header>

      <main className="content">
        {suggestion && (
          <section className="card callout cloud-suggest" style={{ marginBottom: 12 }}>
            <h2>{cloud.suggestions!.length === 1 ? 'Found your cloud save' : `Found ${cloud.suggestions!.length} cloud saves`}</h2>
            <p>
              "{suggestion.saveName || suggestion.carMakeModel}" has {suggestion.logCount} readings; this device has{' '}
              {data.readings.length}. Combine them to keep every reading, or replace this device's data with the cloud copy.
            </p>
            <div className="btn-row" style={{ marginTop: 0 }}>
              <button className="btn btn-primary" onClick={() => cloud.mergeInto(suggestion)}>Combine both</button>
              <button className="btn" onClick={() => cloud.loadSave(suggestion)}>Use cloud copy</button>
              {cloud.suggestions!.length > 1 ? (
                <button className="btn btn-ghost" onClick={() => setCloudOpen(true)}>Choose another…</button>
              ) : (
                <button className="btn btn-ghost" onClick={cloud.dismissSuggestions}>Not now</button>
              )}
            </div>
          </section>
        )}

        {tab === 'home' && <Dashboard lease={lease} readings={data.readings} stats={stats} today={today} onLog={openLog} />}
        {tab === 'history' && (
          <History
            lease={lease}
            readings={data.readings}
            onAdd={openLog}
            onEdit={(r) => setSheet({ editing: r })}
            onDelete={(id) => { deleteReading(id); flash('Reading deleted'); }}
          />
        )}
        {tab === 'settings' && (
          <Settings
            data={data}
            cloud={cloud}
            onSaveLease={(l) => { saveLease(l); flash('Lease saved'); }}
            onPreview={setPreview}
            onReplace={replaceAll}
            onReset={() => {
              cloud.resetLocal();
              reset();
              setTab('home');
            }}
            onOpenCloudSync={() => setCloudOpen(true)}
          />
        )}
      </main>

      {tab !== 'settings' && (
        <button className="fab" onClick={openLog} aria-label="Log odometer reading">
          <IconPlus width={26} height={26} />
          <span>Log miles</span>
        </button>
      )}

      <nav className="tabbar" aria-label="Sections">
        {([
          ['home', 'Dashboard', IconGauge],
          ['history', 'History', IconList],
          ['settings', 'Settings', IconSettings],
        ] as const).map(([id, label, Icon]) => (
          <button
            key={id}
            className={tab === id ? 'on' : ''}
            aria-current={tab === id ? 'page' : undefined}
            onClick={() => {
              setTab(id);
              if (id !== 'settings') setPreview(null);
              window.scrollTo({ top: 0, behavior: 'smooth' });
            }}
          >
            <Icon />
            <span>{label}</span>
          </button>
        ))}
      </nav>

      {sheet && (
        <LogSheet
          lease={lease}
          readings={data.readings}
          editing={sheet.editing}
          onClose={closeLog}
          onSave={(r) => {
            upsertReading(r);
            setSheet(null);
            flash(sheet.editing ? 'Reading updated' : `Saved ${fmtInt(r.odometer)} mi`);
          }}
        />
      )}
      {cloudSheet}
      {toast && <div className="toast" role="status">{toast}</div>}
    </div>
  );
}
