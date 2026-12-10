import { useCallback, useEffect, useState } from 'react';
import { newId, sortReadings, type Lease, type Reading } from './lease';

const KEY = 'kia-lease-tracker:v2';

export interface AppData {
  version: 2;
  lease: Lease | null;
  readings: Reading[];
}

const empty: AppData = { version: 2, lease: null, readings: [] };

function load(): AppData {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return empty;
    return normalize(JSON.parse(raw));
  } catch {
    return empty;
  }
}

/** Accepts saved data or an imported backup and returns a clean AppData. */
export function normalize(input: unknown): AppData {
  if (!input || typeof input !== 'object') throw new Error('Not a backup file');
  const obj = input as Record<string, unknown>;
  const l = obj.lease as Partial<Lease> | null | undefined;
  const lease: Lease | null =
    l && typeof l === 'object' && typeof l.startDate === 'string'
      ? {
          vehicleName: String(l.vehicleName ?? 'My Kia'),
          bodyStyle: l.bodyStyle === 'sedan' ? 'sedan' : 'suv',
          color: typeof l.color === 'string' ? l.color : '#c8102e',
          startDate: l.startDate,
          termMonths: Number(l.termMonths) || 36,
          startOdometer: Number(l.startOdometer) || 0,
          annualMiles: Number(l.annualMiles) || 12000,
          overageRate: Number(l.overageRate) || 0,
        }
      : null;
  const readings = Array.isArray(obj.readings)
    ? (obj.readings as Partial<Reading>[])
        .filter((r) => r && typeof r.date === 'string' && Number.isFinite(Number(r.odometer)))
        .map((r) => ({
          id: typeof r.id === 'string' ? r.id : newId(),
          date: r.date as string,
          odometer: Number(r.odometer),
          note: typeof r.note === 'string' && r.note ? r.note : undefined,
        }))
    : [];
  return { version: 2, lease, readings: sortReadings(readings) };
}

export function useAppData() {
  const [data, setData] = useState<AppData>(load);

  useEffect(() => {
    try {
      localStorage.setItem(KEY, JSON.stringify(data));
    } catch {
      /* storage full or disabled — keep working in memory */
    }
  }, [data]);

  // Keep multiple open tabs in sync.
  useEffect(() => {
    const onStorage = (e: StorageEvent) => {
      if (e.key === KEY) setData(load());
    };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, []);

  const saveLease = useCallback((lease: Lease) => setData((d) => ({ ...d, lease })), []);

  const upsertReading = useCallback((reading: Reading) => {
    setData((d) => {
      const others = d.readings.filter((r) => r.id !== reading.id);
      return { ...d, readings: sortReadings([...others, reading]) };
    });
  }, []);

  const deleteReading = useCallback((id: string) => {
    setData((d) => ({ ...d, readings: d.readings.filter((r) => r.id !== id) }));
  }, []);

  const replaceAll = useCallback((next: AppData) => setData(next), []);
  const reset = useCallback(() => setData(empty), []);

  return { data, saveLease, upsertReading, deleteReading, replaceAll, reset };
}

export function downloadBackup(data: AppData) {
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `lease-tracker-backup-${new Date().toISOString().slice(0, 10)}.json`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function readingsToCsv(readings: Reading[]): string {
  const rows = [['date', 'odometer', 'note'], ...readings.map((r) => [r.date, String(r.odometer), r.note ?? ''])];
  return rows.map((row) => row.map((c) => (/[",\n]/.test(c) ? `"${c.replace(/"/g, '""')}"` : c)).join(',')).join('\n');
}
