import { initializeApp } from 'firebase/app';
import { getAuth, GoogleAuthProvider, signInWithPopup, signOut, type User } from 'firebase/auth';
import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  getDocFromServer,
  getDocs,
  getFirestore,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  type Timestamp,
} from 'firebase/firestore';
import firebaseConfig from '../../firebase-applet-config.json';
import type { Lease, Reading } from './lease';
import { legacyV1ToAppData, type AppData } from './store';

const app = initializeApp(firebaseConfig);
export const db = getFirestore(app, firebaseConfig.firestoreDatabaseId);
export const auth = getAuth(app);
const googleProvider = new GoogleAuthProvider();

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function handleFirestoreError(error: unknown, operationType: OperationType, path: string | null): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

async function testConnection() {
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration.');
    }
  }
}
testConnection();

export interface CloudSaveLog {
  id: string;
  date: string;
  odometer: number;
  notes?: string;
}

export interface CloudSaveRecord {
  id: string;
  ownerId: string;
  saveName: string;
  carMakeModel: string;
  startDate: string;
  termMonths: number;
  allowedMilesPerYear: number;
  startingOdometer: number;
  overageCostPerMile: number;
  logCount: number;
  logs: CloudSaveLog[];
  color?: string;
  bodyStyle?: 'suv' | 'sedan';
  createdAt?: Timestamp | string | null;
  updatedAt?: Timestamp | string | null;
}

function clamp(n: number, min: number, max: number): number {
  if (!Number.isFinite(n)) return min;
  return Math.min(Math.max(n, min), max);
}

function sanitizeDateISO(iso: string): string {
  if (/^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(iso)) return iso;
  return new Date().toISOString().slice(0, 10);
}

function timestampMs(ts?: Timestamp | string | null): number {
  if (!ts) return 0;
  if (typeof ts === 'string') {
    const parsed = Date.parse(ts);
    return Number.isFinite(parsed) ? parsed : 0;
  }
  if (typeof (ts as Timestamp).toMillis === 'function') {
    return (ts as Timestamp).toMillis();
  }
  return 0;
}

export function formatCloudTimestamp(ts?: Timestamp | string | null): string {
  const ms = timestampMs(ts);
  if (!ms) return 'Recently saved';
  return new Date(ms).toLocaleString('en-US', {
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
}

export async function signInWithGoogle(): Promise<User> {
  const result = await signInWithPopup(auth, googleProvider);
  const user = result.user;

  const profilePath = `users/${user.uid}`;
  try {
    const profilePayload: Record<string, unknown> = {
      ownerId: user.uid.slice(0, 128),
      email: (user.email || 'unknown@user').slice(0, 256),
      updatedAt: serverTimestamp(),
    };
    if (user.displayName) {
      profilePayload.displayName = user.displayName.slice(0, 128);
    }
    if (user.photoURL) {
      profilePayload.photoURL = user.photoURL.slice(0, 1024);
    }
    await setDoc(doc(db, 'users', user.uid), profilePayload, { merge: true });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, profilePath);
  }

  return user;
}

export async function signOutUser(): Promise<void> {
  await signOut(auth);
}

export async function listCloudSaves(uid: string): Promise<CloudSaveRecord[]> {
  const colPath = `users/${uid}/cloud_saves`;
  try {
    const q = query(collection(db, 'users', uid, 'cloud_saves'), limit(50));
    const snap = await getDocs(q);
    const items: CloudSaveRecord[] = snap.docs.map((d) => {
      const data = d.data() as Omit<CloudSaveRecord, 'id'>;
      return {
        id: d.id,
        ...data,
        logs: Array.isArray(data.logs) ? data.logs : [],
        logCount: typeof data.logCount === 'number' ? data.logCount : Array.isArray(data.logs) ? data.logs.length : 0,
      };
    });
    items.sort((a, b) => timestampMs(b.updatedAt) - timestampMs(a.updatedAt));
    return items;
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, colPath);
  }
}

export async function saveToCloud(
  user: User,
  lease: Lease,
  readings: Reading[],
  saveName: string,
  existingSaveId?: string,
): Promise<string> {
  const cleanSaveName = (saveName.trim() || lease.vehicleName.trim() || 'Active Lease').slice(0, 100);
  const cleanVehicle = (lease.vehicleName.trim() || 'My Kia').slice(0, 100);
  const cleanLogs: CloudSaveLog[] = readings.slice(0, 2000).map((r) => {
    const entry: CloudSaveLog = {
      id: r.id,
      date: sanitizeDateISO(r.date),
      odometer: Number(r.odometer),
    };
    if (r.note && r.note.trim()) {
      entry.notes = r.note.trim().slice(0, 250);
    }
    return entry;
  });

  const payload = {
    ownerId: user.uid.slice(0, 128),
    saveName: cleanSaveName,
    carMakeModel: cleanVehicle,
    startDate: sanitizeDateISO(lease.startDate),
    termMonths: clamp(Math.round(lease.termMonths), 1, 120),
    allowedMilesPerYear: clamp(lease.annualMiles, 0, 1000000),
    startingOdometer: clamp(lease.startOdometer, 0, 1000000),
    overageCostPerMile: clamp(lease.overageRate, 0, 100),
    logCount: cleanLogs.length,
    logs: cleanLogs,
    color: lease.color,
    bodyStyle: lease.bodyStyle,
    updatedAt: serverTimestamp(),
  };

  if (existingSaveId) {
    const docPath = `users/${user.uid}/cloud_saves/${existingSaveId}`;
    try {
      await setDoc(doc(db, 'users', user.uid, 'cloud_saves', existingSaveId), payload, { merge: true });
      return existingSaveId;
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, docPath);
    }
  } else {
    const colPath = `users/${user.uid}/cloud_saves`;
    try {
      const ref = await addDoc(collection(db, 'users', user.uid, 'cloud_saves'), {
        ...payload,
        createdAt: serverTimestamp(),
      });
      return ref.id;
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, colPath);
    }
  }
}

export async function deleteCloudSave(uid: string, saveId: string): Promise<void> {
  const docPath = `users/${uid}/cloud_saves/${saveId}`;
  try {
    await deleteDoc(doc(db, 'users', uid, 'cloud_saves', saveId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, docPath);
  }
}

export function subscribeToCloudSave(
  uid: string,
  saveId: string,
  onData: (save: CloudSaveRecord) => void,
  onError?: (err: Error) => void,
): () => void {
  const docPath = `users/${uid}/cloud_saves/${saveId}`;
  const ref = doc(db, 'users', uid, 'cloud_saves', saveId);
  return onSnapshot(
    ref,
    (snap) => {
      if (!snap.exists()) return;
      const data = snap.data() as Omit<CloudSaveRecord, 'id'>;
      onData({
        id: snap.id,
        ...data,
        logs: Array.isArray(data.logs) ? data.logs : [],
        logCount: typeof data.logCount === 'number' ? data.logCount : Array.isArray(data.logs) ? data.logs.length : 0,
      });
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.GET, docPath);
      } catch (wrapped) {
        onError?.(wrapped instanceof Error ? wrapped : new Error(String(wrapped)));
      }
    },
  );
}

/** Converts a Firestore LeaseCloudSave document (v1 or v2) into AppData for the 3D tracker. */
export function cloudSaveToAppData(save: CloudSaveRecord, currentLease?: Lease | null): AppData {
  return legacyV1ToAppData(
    {
      carMakeModel: save.carMakeModel,
      startDate: save.startDate,
      termMonths: save.termMonths,
      allowedMilesPerYear: save.allowedMilesPerYear,
      startingOdometer: save.startingOdometer,
      overageCostPerMile: save.overageCostPerMile,
      color: save.color ?? currentLease?.color,
      bodyStyle: save.bodyStyle ?? currentLease?.bodyStyle,
    },
    save.logs,
    currentLease ? { color: currentLease.color, bodyStyle: currentLease.bodyStyle } : null,
  );
}
