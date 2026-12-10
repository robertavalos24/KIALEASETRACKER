// Pure cloud-sync logic: document shapes, conversion and conflict handling.
// No Firebase imports, so it's cheap to load and easy to test.

import { sortReadings, type Lease, type Reading } from './lease';
import { legacyV1ToAppData, type AppData } from './store';

export interface CloudSaveLog {
  id: string;
  date: string;
  odometer: number;
  notes?: string;
}

/** Firestore Timestamp-like value (kept structural so this file needs no Firebase import). */
export type CloudTimestamp = { toMillis: () => number } | string | null | undefined;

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
  createdAt?: CloudTimestamp;
  updatedAt?: CloudTimestamp;
}

export function normalizeCloudDoc(id: string, raw: Record<string, unknown>): CloudSaveRecord {
  const data = raw as Omit<CloudSaveRecord, 'id'>;
  const logs = Array.isArray(data.logs) ? data.logs : [];
  return {
    ...data,
    id,
    logs,
    logCount: typeof data.logCount === 'number' ? data.logCount : logs.length,
  };
}

export function timestampMs(ts?: CloudTimestamp): number {
  if (!ts) return 0;
  if (typeof ts === 'string') {
    const parsed = Date.parse(ts);
    return Number.isFinite(parsed) ? parsed : 0;
  }
  return typeof ts.toMillis === 'function' ? ts.toMillis() : 0;
}

export function formatCloudTimestamp(ts?: CloudTimestamp): string {
  const ms = timestampMs(ts);
  if (!ms) return 'Saving…';
  return new Date(ms).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
}

/** Converts a cloud save (from this or the previous version of the app) into app data. */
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

/** Stable fingerprint of what gets synced (field order and note whitespace don't matter). */
export function dataSignature(lease: Lease | null, readings: Reading[]): string {
  const l = lease
    ? [lease.vehicleName.trim(), lease.bodyStyle, lease.color, lease.startDate, lease.termMonths, lease.startOdometer, lease.annualMiles, lease.overageRate]
    : null;
  const r = sortReadings(readings).map((x) => [x.id, x.date, x.odometer, (x.note ?? '').trim()]);
  return JSON.stringify([l, r]);
}

/** Union of readings by id; where both sides have the same id, `preferred` wins. */
export function mergeReadings(preferred: Reading[], other: Reading[]): Reading[] {
  const byId = new Map<string, Reading>();
  for (const r of other) byId.set(r.id, r);
  for (const r of preferred) byId.set(r.id, r);
  return sortReadings([...byId.values()]);
}

export type SyncAction =
  | { kind: 'none' }
  | { kind: 'accept-remote' }
  | { kind: 'push-local' }
  | { kind: 'merge'; data: AppData };

/**
 * Decides what to do when the cloud copy arrives.
 * `lastSynced` is the signature both sides had at the last successful sync
 * (null when unknown, e.g. the first time a device links to a save).
 * The rule: never silently drop a reading that only exists on one side.
 */
export function reconcile(local: AppData, remote: AppData, lastSynced: string | null): SyncAction {
  const localSig = dataSignature(local.lease, local.readings);
  const remoteSig = dataSignature(remote.lease, remote.readings);
  if (localSig === remoteSig) return { kind: 'none' };
  if (lastSynced !== null && localSig === lastSynced) return { kind: 'accept-remote' };
  if (lastSynced !== null && remoteSig === lastSynced) return { kind: 'push-local' };
  if (!local.lease) return { kind: 'accept-remote' };
  // Both changed (or history unknown): keep this device's lease settings and every reading from both.
  const readings = mergeReadings(local.readings, remote.readings);
  const merged: AppData = { version: 2, lease: local.lease, readings };
  const mergedSig = dataSignature(merged.lease, merged.readings);
  if (mergedSig === remoteSig) return { kind: 'accept-remote' };
  if (mergedSig === localSig) return { kind: 'push-local' }; // cloud has nothing this device lacks
  return { kind: 'merge', data: merged };
}

const FRIENDLY: Record<string, string> = {
  'auth/popup-closed-by-user': 'Sign-in was cancelled.',
  'auth/cancelled-popup-request': 'Sign-in was cancelled.',
  'auth/network-request-failed': "You're offline. Check your connection and try again.",
  'auth/unauthorized-domain': "Google sign-in isn't enabled for this web address yet.",
  'auth/too-many-requests': 'Too many attempts. Wait a minute and try again.',
  'permission-denied': "Your account doesn't have access to that save. Try signing out and back in.",
  unavailable: "Can't reach the cloud right now. Your data is safe on this device and will sync when you're back online.",
  'deadline-exceeded': 'The cloud took too long to answer. Try again in a moment.',
  unauthenticated: 'Your sign-in expired. Please sign in again.',
};

export class CloudError extends Error {
  readonly code: string;
  readonly cancelled: boolean;
  constructor(code: string, action: string) {
    super(FRIENDLY[code] ?? `Cloud ${action} didn't work. Please try again.`);
    this.name = 'CloudError';
    this.code = code;
    this.cancelled = code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request';
  }
}

export function errorMessage(e: unknown, fallback: string): string {
  if (e instanceof CloudError) return e.message;
  return fallback;
}

export const isCancelled = (e: unknown) => e instanceof CloudError && e.cancelled;
