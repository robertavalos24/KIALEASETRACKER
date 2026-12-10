// Firebase runtime (auth + Firestore). Only ever imported dynamically through
// ./cloud.ts so the Firebase SDK isn't part of the app's first download.

import { initializeApp } from 'firebase/app';
import {
  browserLocalPersistence,
  getAuth,
  getRedirectResult,
  GoogleAuthProvider,
  onAuthStateChanged,
  setPersistence,
  signInWithPopup,
  signInWithRedirect,
  signOut,
  type User,
} from 'firebase/auth';
import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  getDocs,
  getFirestore,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
} from 'firebase/firestore';
import firebaseConfig from '../../firebase-applet-config.json';
import type { Lease, Reading } from './lease';
import { CloudError, normalizeCloudDoc, timestampMs, type CloudSaveLog, type CloudSaveRecord } from './cloudModel';

const app = initializeApp(firebaseConfig);
const db = getFirestore(app, firebaseConfig.firestoreDatabaseId);
const auth = getAuth(app);
setPersistence(auth, browserLocalPersistence).catch(() => {});

const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({ prompt: 'select_account' });

/** Finishes a redirect sign-in (used where popups are blocked, e.g. home-screen apps on iPhone). */
const redirectDone = getRedirectResult(auth)
  .then((res) => (res?.user ? writeProfile(res.user) : undefined))
  .catch((e) => console.warn('Redirect sign-in failed', e));

function fail(error: unknown, action: string): never {
  const code = (error as { code?: string })?.code ?? '';
  console.error(`Cloud ${action} failed`, code || error);
  throw new CloudError(code, action);
}

async function writeProfile(user: User) {
  const profile: Record<string, unknown> = {
    ownerId: user.uid.slice(0, 128),
    email: (user.email || 'unknown@user').slice(0, 256),
    updatedAt: serverTimestamp(),
  };
  if (user.displayName) profile.displayName = user.displayName.slice(0, 128);
  if (user.photoURL) profile.photoURL = user.photoURL.slice(0, 1024);
  try {
    await setDoc(doc(db, 'users', user.uid), profile, { merge: true });
  } catch (e) {
    // A profile write failing must never block sign-in or loading saves.
    console.warn('Could not update profile', e);
  }
}

export function watchAuth(cb: (user: User | null) => void): () => void {
  let unsub = () => {};
  let cancelled = false;
  redirectDone.finally(() => {
    if (!cancelled) unsub = onAuthStateChanged(auth, cb);
  });
  return () => {
    cancelled = true;
    unsub();
  };
}

/** Resolves with the user, or with null when the page is navigating away for a redirect sign-in. */
export async function signInWithGoogle(): Promise<User | null> {
  try {
    const { user } = await signInWithPopup(auth, googleProvider);
    void writeProfile(user);
    return user;
  } catch (e) {
    const code = (e as { code?: string })?.code ?? '';
    if (code === 'auth/popup-blocked' || code === 'auth/operation-not-supported-in-this-environment' || code === 'auth/web-storage-unsupported') {
      await signInWithRedirect(auth, googleProvider);
      return null;
    }
    if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
      throw new CloudError(code, 'sign-in');
    }
    fail(e, 'sign-in');
  }
}

export async function signOutUser(): Promise<void> {
  await signOut(auth);
}

export async function listCloudSaves(uid: string): Promise<CloudSaveRecord[]> {
  try {
    const snap = await getDocs(query(collection(db, 'users', uid, 'cloud_saves'), limit(50)));
    const items = snap.docs.map((d) => normalizeCloudDoc(d.id, d.data()));
    items.sort((a, b) => timestampMs(b.updatedAt) - timestampMs(a.updatedAt));
    return items;
  } catch (e) {
    fail(e, 'list');
  }
}

export async function saveToCloud(
  uid: string,
  lease: Lease,
  readings: Reading[],
  saveName: string,
  existingSaveId?: string,
): Promise<string> {
  const logs: CloudSaveLog[] = readings.slice(-2000).map((r) => {
    const entry: CloudSaveLog = { id: r.id, date: r.date, odometer: Number(r.odometer) };
    if (r.note && r.note.trim()) entry.notes = r.note.trim().slice(0, 250);
    return entry;
  });
  const clamp = (n: number, lo: number, hi: number) => (Number.isFinite(n) ? Math.min(Math.max(n, lo), hi) : lo);
  const payload = {
    ownerId: uid.slice(0, 128),
    saveName: (saveName.trim() || lease.vehicleName.trim() || 'Active Lease').slice(0, 100),
    carMakeModel: (lease.vehicleName.trim() || 'My Kia').slice(0, 100),
    startDate: lease.startDate,
    termMonths: clamp(Math.round(lease.termMonths), 1, 120),
    allowedMilesPerYear: clamp(lease.annualMiles, 0, 1_000_000),
    startingOdometer: clamp(lease.startOdometer, 0, 1_000_000),
    overageCostPerMile: clamp(lease.overageRate, 0, 100),
    logCount: logs.length,
    logs,
    color: lease.color,
    bodyStyle: lease.bodyStyle,
    updatedAt: serverTimestamp(),
  };
  try {
    if (existingSaveId) {
      await setDoc(doc(db, 'users', uid, 'cloud_saves', existingSaveId), payload, { merge: true });
      return existingSaveId;
    }
    const ref = await addDoc(collection(db, 'users', uid, 'cloud_saves'), { ...payload, createdAt: serverTimestamp() });
    return ref.id;
  } catch (e) {
    fail(e, 'save');
  }
}

export async function deleteCloudSave(uid: string, saveId: string): Promise<void> {
  try {
    await deleteDoc(doc(db, 'users', uid, 'cloud_saves', saveId));
  } catch (e) {
    fail(e, 'delete');
  }
}

export function subscribeToCloudSave(
  uid: string,
  saveId: string,
  onData: (save: CloudSaveRecord | null) => void,
  onError?: (err: CloudError) => void,
): () => void {
  return onSnapshot(
    doc(db, 'users', uid, 'cloud_saves', saveId),
    (snap) => onData(snap.exists() ? normalizeCloudDoc(snap.id, snap.data()) : null),
    (error) => {
      console.error('Cloud sync listener failed', error.code);
      onError?.(new CloudError(error.code, 'sync'));
    },
  );
}
