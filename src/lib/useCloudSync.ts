import { useCallback, useEffect, useRef, useState } from 'react';
import {
  cloudSaveToAppData,
  dataSignature,
  errorMessage,
  isCancelled,
  listCloudSaves,
  reconcile,
  saveToCloud,
  signInWithGoogle,
  signOutUser,
  subscribeToCloudSave,
  watchAuth,
  type CloudSaveRecord,
  type User,
} from './cloud';
import type { AppData } from './store';

export type SyncStatus = 'off' | 'unlinked' | 'pending' | 'syncing' | 'synced' | 'offline' | 'error';

const ACTIVE_SAVE_KEY = 'lease_active_cloud_save_id';
const ACTIVE_NAME_KEY = 'lease_active_cloud_save_name';
const LAST_SYNCED_KEY = 'lease_last_synced_time';
const SYNC_SIG_KEY = 'lease_last_synced_sig';
const PUSH_DELAY_MS = 1200;

const read = (k: string) => {
  try {
    return localStorage.getItem(k);
  } catch {
    return null;
  }
};
const write = (k: string, v: string | null) => {
  try {
    if (v === null) localStorage.removeItem(k);
    else localStorage.setItem(k, v);
  } catch {
    /* storage unavailable */
  }
};
const timeLabel = () => new Date().toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });

/**
 * Google sign-in + automatic two-way sync of the lease with one Firestore cloud save.
 * Local data is the source of truth on this device; nothing is ever dropped silently:
 * if this device and the cloud both changed, readings from both are kept.
 */
export function useCloudSync(data: AppData, replaceAll: (d: AppData) => void, flash: (m: string) => void) {
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [activeSaveId, setActiveSaveIdState] = useState<string | null>(() => read(ACTIVE_SAVE_KEY));
  const [activeSaveName, setActiveSaveNameState] = useState<string | null>(() => read(ACTIVE_NAME_KEY));
  const [lastSyncedTime, setLastSyncedTime] = useState<string | null>(() => read(LAST_SYNCED_KEY));
  const [status, setStatus] = useState<SyncStatus>('off');
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [restoring, setRestoring] = useState(false);
  /** Cloud saves found on sign-in while this device already has its own lease. */
  const [suggestions, setSuggestions] = useState<CloudSaveRecord[] | null>(null);
  const [retryTick, setRetryTick] = useState(0);

  const dataRef = useRef(data);
  dataRef.current = data;
  const lastSigRef = useRef<string | null>(read(SYNC_SIG_KEY));
  const checkedUidRef = useRef<string | null>(null);

  const setActive = useCallback((id: string | null, name: string | null) => {
    setActiveSaveIdState(id);
    setActiveSaveNameState(name);
    write(ACTIVE_SAVE_KEY, id);
    write(ACTIVE_NAME_KEY, name);
  }, []);

  const markSynced = useCallback((sig: string) => {
    lastSigRef.current = sig;
    write(SYNC_SIG_KEY, sig);
    const t = timeLabel();
    setLastSyncedTime(t);
    write(LAST_SYNCED_KEY, t);
    setStatus('synced');
    setStatusMessage(null);
  }, []);

  const applyRemote = useCallback(
    (next: AppData) => {
      markSynced(dataSignature(next.lease, next.readings));
      replaceAll(next);
    },
    [markSynced, replaceAll],
  );

  // --- auth ---
  useEffect(
    () =>
      watchAuth((u) => {
        setUser(u);
        setAuthReady(true);
      }),
    [],
  );

  // --- first sign-in on this device: restore, link, or offer a choice ---
  const uid = user?.uid ?? null;
  const hasLease = !!data.lease;
  useEffect(() => {
    if (!authReady || !uid || activeSaveId || checkedUidRef.current === uid) return;
    checkedUidRef.current = uid;
    let cancelled = false;
    setRestoring(true);
    listCloudSaves(uid)
      .then(async (saves) => {
        if (cancelled) return;
        const local = dataRef.current;
        if (!local.lease) {
          if (!saves.length) {
            checkedUidRef.current = null; // check again (and back up) once a lease is set up
            return;
          }
          const newest = saves[0];
          const restored = cloudSaveToAppData(newest, null);
          if (!restored.lease) return;
          setActive(newest.id, newest.saveName || newest.carMakeModel);
          applyRemote(restored);
          flash(`Restored "${newest.saveName || newest.carMakeModel}" · ${restored.readings.length} readings`);
        } else if (!saves.length) {
          // Nothing in the cloud yet: back this device up automatically.
          const name = local.lease.vehicleName || 'My lease';
          const id = await saveToCloud(uid, local.lease, local.readings, name);
          if (cancelled) return;
          setActive(id, name);
          markSynced(dataSignature(local.lease, local.readings));
          flash('Backed up to the cloud. Sync is on.');
        } else {
          setSuggestions(saves);
        }
      })
      .catch((e) => {
        setStatus('error');
        setStatusMessage(errorMessage(e, "Couldn't check your cloud saves."));
      })
      .finally(() => {
        if (!cancelled) setRestoring(false);
      });
    return () => {
      cancelled = true;
    };
  }, [authReady, uid, activeSaveId, hasLease, setActive, applyRemote, markSynced, flash]);

  // --- live updates from the cloud (other devices) ---
  useEffect(() => {
    if (!authReady || !uid || !activeSaveId) return;
    return subscribeToCloudSave(
      uid,
      activeSaveId,
      (save) => {
        if (!save) {
          setActive(null, null);
          lastSigRef.current = null;
          write(SYNC_SIG_KEY, null);
          flash('That cloud save was deleted on another device. Sync is off.');
          return;
        }
        const local = dataRef.current;
        const remote = cloudSaveToAppData(save, local.lease);
        if (!remote.lease) return;
        const action = reconcile(local, remote, lastSigRef.current);
        if (action.kind === 'none') markSynced(dataSignature(remote.lease, remote.readings));
        else if (action.kind === 'accept-remote') applyRemote(remote);
        else if (action.kind === 'merge') {
          replaceAll(action.data); // differs from lastSig, so the push effect uploads it
          flash('Combined readings from your other device');
        }
        // push-local: the push effect below uploads this device's changes
      },
      (err) => {
        setStatus(err.code === 'unavailable' ? 'offline' : 'error');
        setStatusMessage(err.message);
      },
    );
  }, [authReady, uid, activeSaveId, setActive, applyRemote, markSynced, replaceAll, flash]);

  // --- push local changes (debounced) ---
  useEffect(() => {
    if (!authReady) return;
    if (!uid) {
      setStatus('off');
      return;
    }
    if (!activeSaveId) {
      setStatus('unlinked');
      return;
    }
    if (!data.lease) return;
    const sig = dataSignature(data.lease, data.readings);
    if (sig === lastSigRef.current) {
      setStatus((st) => (st === 'off' || st === 'unlinked' || st === 'pending' ? 'synced' : st));
      return;
    }
    setStatus('pending');
    const lease = data.lease;
    const readings = data.readings;
    const timer = window.setTimeout(() => {
      setStatus('syncing');
      saveToCloud(uid, lease, readings, activeSaveName || lease.vehicleName, activeSaveId)
        .then(() => markSynced(sig))
        .catch((e) => {
          const offline = typeof navigator !== 'undefined' && navigator.onLine === false;
          setStatus(offline ? 'offline' : 'error');
          setStatusMessage(offline ? "You're offline. Changes are saved on this device and will sync when you reconnect." : errorMessage(e, "Couldn't sync. Will retry."));
        });
    }, PUSH_DELAY_MS);
    return () => window.clearTimeout(timer);
  }, [authReady, uid, activeSaveId, activeSaveName, data, markSynced, retryTick]);

  // Retry when the connection comes back.
  useEffect(() => {
    const onOnline = () => setRetryTick((n) => n + 1);
    window.addEventListener('online', onOnline);
    return () => window.removeEventListener('online', onOnline);
  }, []);

  // --- actions ---
  const signIn = useCallback(async () => {
    try {
      await signInWithGoogle();
    } catch (e) {
      if (!isCancelled(e)) flash(errorMessage(e, "Couldn't sign in. Please try again."));
      throw e;
    }
  }, [flash]);

  const signOut = useCallback(async () => {
    await signOutUser();
    setActive(null, null);
    lastSigRef.current = null;
    write(SYNC_SIG_KEY, null);
    checkedUidRef.current = null;
    setSuggestions(null);
    flash('Signed out. Your data stays on this device.');
  }, [setActive, flash]);

  /** Replace this device's data with a cloud save and keep them in sync from now on. */
  const loadSave = useCallback(
    (save: CloudSaveRecord) => {
      const next = cloudSaveToAppData(save, dataRef.current.lease);
      if (!next.lease) throw new Error('This cloud save is missing lease details.');
      const name = save.saveName || save.carMakeModel;
      setActive(save.id, name);
      applyRemote(next);
      setSuggestions(null);
      flash(`Loaded "${name}" · ${next.readings.length} readings`);
    },
    [setActive, applyRemote, flash],
  );

  /** Combine this device's readings into a cloud save and keep them in sync. */
  const mergeInto = useCallback(
    (save: CloudSaveRecord) => {
      const local = dataRef.current;
      const remote = cloudSaveToAppData(save, local.lease);
      const name = save.saveName || save.carMakeModel;
      lastSigRef.current = null; // unknown history → reconcile merges instead of overwriting
      write(SYNC_SIG_KEY, null);
      setActive(save.id, name);
      const action = reconcile(local, remote, null);
      if (action.kind === 'merge') replaceAll(action.data);
      else if (action.kind === 'accept-remote') applyRemote(remote);
      setSuggestions(null);
      flash(`Syncing with "${name}"`);
    },
    [setActive, replaceAll, applyRemote, flash],
  );

  /** Upload this device's lease as a new cloud save and sync with it. */
  const saveAsNew = useCallback(
    async (name: string) => {
      const local = dataRef.current;
      if (!uid || !local.lease) return;
      const label = name.trim() || local.lease.vehicleName || 'My lease';
      const id = await saveToCloud(uid, local.lease, local.readings, label);
      setActive(id, label);
      markSynced(dataSignature(local.lease, local.readings));
      setSuggestions(null);
      flash(`Saved "${label}" to the cloud. Sync is on.`);
    },
    [uid, setActive, markSynced, flash],
  );

  const syncNow = useCallback(async () => {
    const local = dataRef.current;
    if (!uid || !activeSaveId || !local.lease) return;
    setStatus('syncing');
    try {
      await saveToCloud(uid, local.lease, local.readings, activeSaveName || local.lease.vehicleName, activeSaveId);
      markSynced(dataSignature(local.lease, local.readings));
      flash('Synced');
    } catch (e) {
      setStatus('error');
      setStatusMessage(errorMessage(e, "Couldn't sync."));
      flash(errorMessage(e, "Couldn't sync."));
    }
  }, [uid, activeSaveId, activeSaveName, markSynced, flash]);

  const unlink = useCallback(() => {
    setActive(null, null);
    lastSigRef.current = null;
    write(SYNC_SIG_KEY, null);
  }, [setActive]);

  /** Called after "Erase all data": stop syncing so the empty state isn't uploaded. */
  const resetLocal = useCallback(() => {
    unlink();
    checkedUidRef.current = uid; // don't immediately re-download what was just erased
  }, [unlink, uid]);

  return {
    user,
    authReady,
    status,
    statusMessage,
    activeSaveId,
    activeSaveName,
    lastSyncedTime,
    restoring,
    suggestions,
    dismissSuggestions: () => setSuggestions(null),
    signIn,
    signOut,
    loadSave,
    mergeInto,
    saveAsNew,
    syncNow,
    unlink,
    resetLocal,
  };
}

export type CloudSync = ReturnType<typeof useCloudSync>;
