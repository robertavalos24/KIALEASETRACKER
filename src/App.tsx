import { Component, lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { onAuthStateChanged, type User } from 'firebase/auth';
import { computeStats, fmtDate, fmtInt, todayISO, type Lease, type Reading } from './lib/lease';
import { normalize, useAppData } from './lib/store';
import {
  auth,
  cloudSaveToAppData,
  listCloudSaves,
  saveToCloud,
  signInWithGoogle,
  subscribeToCloudSave,
} from './lib/firebase';
import { headline, STATUS, toneFor } from './lib/status';
import { Dashboard } from './components/Dashboard';
import { History } from './components/History';
import { LogSheet } from './components/LogSheet';
import { Settings } from './components/Settings';
import { LeaseForm } from './components/LeaseForm';
import { CloudSyncSheet } from './components/CloudSyncSheet';
import {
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

const ACTIVE_SAVE_KEY = 'lease_active_cloud_save_id';
const LAST_SYNCED_KEY = 'lease_last_synced_time';

function dataSignature(lease: Lease | null, readings: Reading[]): string {
  return JSON.stringify({ lease, readings });
}

function nowTimeLabel(): string {
  return new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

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

export default function App() {
  const { data, saveLease, upsertReading, deleteReading, replaceAll, reset } = useAppData();
  const [tab, setTab] = useState<Tab>('home');
  const [sheet, setSheet] = useState<{ editing: Reading | null } | null>(null);
  const [cloudOpen, setCloudOpen] = useState(false);
  const [preview, setPreview] = useState<Lease | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const today = todayISO();

  // Firebase Auth & Cloud Sync state
  const [currentUser, setCurrentUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [activeSaveId, setActiveSaveId] = useState<string | null>(() => {
    try {
      return localStorage.getItem(ACTIVE_SAVE_KEY);
    } catch {
      return null;
    }
  });
  const [lastSyncedTime, setLastSyncedTime] = useState<string | null>(() => {
    try {
      return localStorage.getItem(LAST_SYNCED_KEY);
    } catch {
      return null;
    }
  });
  const [autoRestoring, setAutoRestoring] = useState(false);

  const importFileRef = useRef<HTMLInputElement>(null);
  const lastSyncedSigRef = useRef<string | null>(null);
  const activeSaveNameRef = useRef<string | null>(null);
  const latestLeaseRef = useRef<Lease | null>(data.lease);
  const latestReadingsRef = useRef<Reading[]>(data.readings);
  const autoCheckedUidRef = useRef<string | null>(null);

  latestLeaseRef.current = data.lease;
  latestReadingsRef.current = data.readings;

  const lease = data.lease;
  const shownLease = preview ?? lease;
  const stats = useMemo(() => (lease ? computeStats(lease, data.readings, today) : null), [lease, data.readings, today]);

  const flash = useCallback((m: string) => {
    setToast(m);
    window.setTimeout(() => setToast((cur) => (cur === m ? null : cur)), 2800);
  }, []);

  // Auth state subscription
  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, (user) => {
      setCurrentUser(user);
      setAuthReady(true);
    });
    return unsubscribe;
  }, []);

  // Persist activeSaveId and lastSyncedTime
  useEffect(() => {
    try {
      if (activeSaveId) localStorage.setItem(ACTIVE_SAVE_KEY, activeSaveId);
      else localStorage.removeItem(ACTIVE_SAVE_KEY);
    } catch {
      /* ignore */
    }
  }, [activeSaveId]);

  useEffect(() => {
    try {
      if (lastSyncedTime) localStorage.setItem(LAST_SYNCED_KEY, lastSyncedTime);
      else localStorage.removeItem(LAST_SYNCED_KEY);
    } catch {
      /* ignore */
    }
  }, [lastSyncedTime]);

  // If user is signed in and has no local lease yet, auto-restore their latest cloud save
  const uid = currentUser?.uid ?? null;
  useEffect(() => {
    if (!authReady || !uid) return;
    if (latestLeaseRef.current !== null) return;
    if (autoCheckedUidRef.current === uid) return;
    autoCheckedUidRef.current = uid;

    let cancelled = false;
    setAutoRestoring(true);
    listCloudSaves(uid)
      .then((saves) => {
        if (cancelled || saves.length === 0) return;
        const preferred = (activeSaveId && saves.find((s) => s.id === activeSaveId)) || saves[0];
        const restored = cloudSaveToAppData(preferred, latestLeaseRef.current);
        if (restored.lease) {
          lastSyncedSigRef.current = dataSignature(restored.lease, restored.readings);
          activeSaveNameRef.current = preferred.saveName || preferred.carMakeModel;
          replaceAll(restored);
          setActiveSaveId(preferred.id);
          setLastSyncedTime(nowTimeLabel());
          flash(`Restored "${preferred.saveName || preferred.carMakeModel}" (${restored.readings.length} readings)`);
        }
      })
      .catch(() => {
        /* user can still open Cloud Sync manually */
      })
      .finally(() => {
        if (!cancelled) setAutoRestoring(false);
      });

    return () => {
      cancelled = true;
    };
  }, [authReady, uid, activeSaveId, replaceAll, flash]);

  // Real-time Firestore listener for linked cloud save
  useEffect(() => {
    if (!authReady || !uid || !activeSaveId) return;

    const unsubscribe = subscribeToCloudSave(
      uid,
      activeSaveId,
      (cloudDoc) => {
        const remote = cloudSaveToAppData(cloudDoc, latestLeaseRef.current);
        if (!remote.lease) return;
        activeSaveNameRef.current = cloudDoc.saveName || cloudDoc.carMakeModel;
        const remoteSig = dataSignature(remote.lease, remote.readings);
        const localSig = dataSignature(latestLeaseRef.current, latestReadingsRef.current);
        lastSyncedSigRef.current = remoteSig;
        if (remoteSig !== localSig) {
          replaceAll(remote);
        }
        setLastSyncedTime(nowTimeLabel());
      },
      () => {
        /* permission or network error already logged with structured context */
      },
    );

    return unsubscribe;
  }, [authReady, uid, activeSaveId, replaceAll]);

  // Debounced auto-save to active cloud snapshot when local data changes
  useEffect(() => {
    if (!authReady || !currentUser || !activeSaveId || !data.lease) return;
    const currentSig = dataSignature(data.lease, data.readings);
    if (lastSyncedSigRef.current === null) {
      lastSyncedSigRef.current = currentSig;
      return;
    }
    if (currentSig === lastSyncedSigRef.current) return;

    const timer = window.setTimeout(() => {
      if (!data.lease) return;
      const saveLabel = activeSaveNameRef.current || data.lease.vehicleName || 'Active Lease';
      saveToCloud(currentUser, data.lease, data.readings, saveLabel, activeSaveId)
        .then(() => {
          lastSyncedSigRef.current = currentSig;
          setLastSyncedTime(nowTimeLabel());
        })
        .catch(() => {
          /* silent retry available via Quick Save */
        });
    }, 1500);

    return () => window.clearTimeout(timer);
  }, [authReady, currentUser, activeSaveId, data]);

  const handleQuickCloudSave = useCallback(async () => {
    if (!currentUser) {
      setCloudOpen(true);
      return;
    }
    if (!data.lease) return;
    try {
      const saveLabel = activeSaveNameRef.current || data.lease.vehicleName || 'Active Lease';
      const savedId = await saveToCloud(
        currentUser,
        data.lease,
        data.readings,
        saveLabel,
        activeSaveId || undefined,
      );
      lastSyncedSigRef.current = dataSignature(data.lease, data.readings);
      activeSaveNameRef.current = saveLabel;
      setActiveSaveId(savedId);
      const t = nowTimeLabel();
      setLastSyncedTime(t);
      flash(`Saved to cloud at ${t}`);
    } catch {
      flash('Cloud save failed — open Cloud Sync for details');
    }
  }, [currentUser, data, activeSaveId, flash]);

  const handleOnboardingCloudRestore = useCallback(async () => {
    if (currentUser) {
      setCloudOpen(true);
      return;
    }
    try {
      const user = await signInWithGoogle();
      autoCheckedUidRef.current = null;
      const saves = await listCloudSaves(user.uid);
      if (saves.length === 1) {
        const only = saves[0];
        const restored = cloudSaveToAppData(only, null);
        if (restored.lease) {
          lastSyncedSigRef.current = dataSignature(restored.lease, restored.readings);
          replaceAll(restored);
          setActiveSaveId(only.id);
          setLastSyncedTime(nowTimeLabel());
          flash(`Restored "${only.saveName || only.carMakeModel}" (${restored.readings.length} readings)`);
          return;
        }
      }
      setCloudOpen(true);
    } catch (e) {
      const msg = e instanceof Error ? e.message : '';
      if (!msg.includes('popup-closed-by-user')) {
        flash('Could not sign in — try again');
      }
    }
  }, [currentUser, replaceAll, flash]);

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

  const openLog = useCallback(() => setSheet({ editing: null }), []);
  const closeLog = useCallback(() => setSheet(null), []);

  const cloudSheetNode = cloudOpen ? (
    <CloudSyncSheet
      user={currentUser}
      lease={lease}
      readings={data.readings}
      activeSaveId={activeSaveId}
      lastSyncedTime={lastSyncedTime}
      onClose={() => setCloudOpen(false)}
      onLoadSave={(restored, saveId, label) => {
        lastSyncedSigRef.current = dataSignature(restored.lease, restored.readings);
        activeSaveNameRef.current = label;
        replaceAll(restored);
        setActiveSaveId(saveId);
        setLastSyncedTime(nowTimeLabel());
        flash(`Loaded "${label}" (${restored.readings.length} readings)`);
      }}
      onSaved={(saveId, label) => {
        lastSyncedSigRef.current = dataSignature(data.lease, data.readings);
        activeSaveNameRef.current = label;
        setActiveSaveId(saveId);
        setLastSyncedTime(nowTimeLabel());
        flash(`Saved "${label}" to cloud`);
      }}
      onActiveSaveCleared={() => {
        setActiveSaveId(null);
        setLastSyncedTime(null);
        activeSaveNameRef.current = null;
        lastSyncedSigRef.current = null;
      }}
    />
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
              <h2>Have saved data?</h2>
              <span className="muted">{currentUser ? currentUser.email : 'Cloud & JSON'}</span>
            </div>
            <p>
              {autoRestoring
                ? 'Checking Firestore for your saved lease and odometer history…'
                : 'Sign in with Google to restore your previous Firestore cloud save, or import a backup file.'}
            </p>
            <div className="btn-row" style={{ marginTop: 0 }}>
              <button className="btn btn-primary" onClick={handleOnboardingCloudRestore} disabled={autoRestoring}>
                <IconCloud width={18} height={18} />
                {currentUser ? 'Open Cloud Saves' : 'Restore from Cloud Sync'}
              </button>
              <button className="btn" onClick={() => importFileRef.current?.click()}>
                Import JSON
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
        {cloudSheetNode}
        {toast && <div className="toast" role="status">{toast}</div>}
      </div>
    );
  }

  const head = headline(stats);
  const tone = toneFor(stats);
  const variance = Math.round(stats.variance);

  return (
    <div className="app">
      <header className={tab === 'home' ? 'hero' : 'hero hero-compact'}>
        <div className="hero-top">
          <div>
            <div className="eyebrow">{lease.vehicleName}</div>
            <div className="odo-now">{fmtInt(stats.currentOdometer)} <small>mi on the odometer</small></div>
          </div>
          <button
            className={currentUser ? 'cloud-btn connected' : 'cloud-btn'}
            onClick={() => setCloudOpen(true)}
            aria-label="Cloud Sync"
            title={currentUser ? `Cloud Sync (${currentUser.email})` : 'Sign in to Cloud Sync'}
          >
            <IconCloud width={16} height={16} />
            <span>{currentUser ? 'Synced' : 'Cloud'}</span>
            {currentUser && <span className="cloud-dot" aria-hidden="true" />}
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
            user={currentUser}
            lastSyncedTime={lastSyncedTime}
            activeSaveId={activeSaveId}
            onSaveLease={(l) => { saveLease(l); flash('Lease saved'); }}
            onPreview={setPreview}
            onReplace={replaceAll}
            onReset={() => {
              setActiveSaveId(null);
              setLastSyncedTime(null);
              lastSyncedSigRef.current = null;
              reset();
              setTab('home');
            }}
            onOpenCloudSync={() => setCloudOpen(true)}
            onQuickCloudSave={() => { void handleQuickCloudSave(); }}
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
      {cloudSheetNode}
      {toast && <div className="toast" role="status">{toast}</div>}
    </div>
  );
}
