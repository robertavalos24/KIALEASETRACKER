// Lazy front door to Firebase: the SDK (~150 KB gzipped) downloads in the background
// after the app has rendered instead of blocking the first screen.

import type { User } from 'firebase/auth';
import type { Lease, Reading } from './lease';
import type { CloudError, CloudSaveRecord } from './cloudModel';

export type { User };
export * from './cloudModel';

let mod: Promise<typeof import('./firebase')> | null = null;
const load = () => (mod ??= import('./firebase'));

export function watchAuth(cb: (user: User | null) => void): () => void {
  let unsub: (() => void) | null = null;
  let cancelled = false;
  load()
    .then((m) => {
      if (!cancelled) unsub = m.watchAuth(cb);
    })
    .catch(() => cb(null));
  return () => {
    cancelled = true;
    unsub?.();
  };
}

export const signInWithGoogle = async () => (await load()).signInWithGoogle();
export const signOutUser = async () => (await load()).signOutUser();
export const listCloudSaves = async (uid: string) => (await load()).listCloudSaves(uid);
export const deleteCloudSave = async (uid: string, id: string) => (await load()).deleteCloudSave(uid, id);
export const saveToCloud = async (uid: string, lease: Lease, readings: Reading[], name: string, id?: string) =>
  (await load()).saveToCloud(uid, lease, readings, name, id);

export function subscribeToCloudSave(
  uid: string,
  saveId: string,
  onData: (save: CloudSaveRecord | null) => void,
  onError?: (err: CloudError) => void,
): () => void {
  let unsub: (() => void) | null = null;
  let cancelled = false;
  load().then((m) => {
    if (!cancelled) unsub = m.subscribeToCloudSave(uid, saveId, onData, onError);
  });
  return () => {
    cancelled = true;
    unsub?.();
  };
}
