import { useCallback, useEffect, useState } from 'react';
import { newId, sortReadings, type BodyStyle, type Lease, type Reading } from './lease';

const KEY = 'kia-lease-tracker:v2';
const APPEARANCE_KEY = 'kia-lease-tracker:appearance';
const LEGACY_SETTINGS_KEY = 'lease_settings_v1';
const LEGACY_LOGS_KEY = 'lease_logs_v1';

export interface AppData {
  version: 2;
  lease: Lease | null;
  readings: Reading[];
}

export interface VehicleAppearance {
  color: string;
  bodyStyle: BodyStyle;
}

const empty: AppData = { version: 2, lease: null, readings: [] };

export function inferBodyStyle(name: string): BodyStyle {
  const lower = name.toLowerCase();
  if (/\b(k5|k4|forte|stinger|rio|cadenza|k900|sedan|civic|accord|camry|corolla|model 3|elantra|sonata)\b/.test(lower)) {
    return 'sedan';
  }
  return 'suv';
}

export function loadSavedAppearance(): VehicleAppearance | null {
  try {
    const raw = localStorage.getItem(APPEARANCE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<VehicleAppearance>;
    if (typeof parsed.color === 'string') {
      return {
        color: parsed.color,
        bodyStyle: parsed.bodyStyle === 'sedan' ? 'sedan' : 'suv',
      };
    }
    return null;
  } catch {
    return null;
  }
}

export function saveAppearance(appearance: VehicleAppearance) {
  try {
    localStorage.setItem(APPEARANCE_KEY, JSON.stringify(appearance));
  } catch {
    /* ignore storage errors */
  }
}

function numOr(v: unknown, fallback: number): number {
  if (v === null || v === undefined || v === '') return fallback;
  const n = Number(v);
  return Number.isFinite(n) && n >= 0 ? n : fallback;
}

/** Converts previous-build (v1) settings & logs into v2 AppData. */
export function legacyV1ToAppData(
  settingsInput: Record<string, unknown> | null | undefined,
  logsInput: unknown,
  fallbackAppearance?: Partial<VehicleAppearance> | null,
): AppData {
  const savedApp = fallbackAppearance ?? loadSavedAppearance();
  const lease: Lease | null =
    settingsInput && typeof settingsInput === 'object' && typeof settingsInput.startDate === 'string'
      ? {
          vehicleName: String(settingsInput.carMakeModel ?? settingsInput.vehicleName ?? '2025 Kia EV6 AWD').trim() || 'My Kia',
          bodyStyle:
            settingsInput.bodyStyle === 'sedan' || settingsInput.bodyStyle === 'suv'
              ? settingsInput.bodyStyle
              : savedApp?.bodyStyle ?? inferBodyStyle(String(settingsInput.carMakeModel ?? '')),
          color:
            typeof settingsInput.color === 'string'
              ? settingsInput.color
              : savedApp?.color ?? '#b5121b',
          startDate: settingsInput.startDate,
          termMonths: Number(settingsInput.termMonths) || 36,
          startOdometer: numOr(settingsInput.startingOdometer ?? settingsInput.startOdometer, 0),
          annualMiles: Number(settingsInput.allowedMilesPerYear ?? settingsInput.annualMiles) || 10000,
          // A $0 overage rate is valid (some leases have none), so only default when missing.
          overageRate: numOr(settingsInput.overageCostPerMile ?? settingsInput.overageRate, 0.2),
        }
      : null;

  const readings: Reading[] = Array.isArray(logsInput)
    ? (logsInput as Record<string, unknown>[])
        .filter((r) => r && typeof r.date === 'string' && /^\d{4}-\d{2}-\d{2}/.test(r.date) && r.odometer !== '' && r.odometer !== null && Number.isFinite(Number(r.odometer)))
        .map((r) => {
          const noteVal = typeof r.note === 'string' ? r.note : typeof r.notes === 'string' ? r.notes : '';
          return {
            // Stable fallback id so the same old entry gets the same id every time it's read.
            id: typeof r.id === 'string' && r.id ? r.id : `legacy-${String(r.date).slice(0, 10)}-${Number(r.odometer)}`,
            date: (r.date as string).slice(0, 10),
            odometer: Number(r.odometer),
            note: noteVal.trim() ? noteVal.trim() : undefined,
          };
        })
    : [];

  return { version: 2, lease, readings: sortReadings(readings) };
}

function tryLoadLegacyV1(): AppData | null {
  try {
    const rawSettings = localStorage.getItem(LEGACY_SETTINGS_KEY);
    const rawLogs = localStorage.getItem(LEGACY_LOGS_KEY);
    if (!rawSettings && !rawLogs) return null;
    const settingsObj = rawSettings ? (JSON.parse(rawSettings) as Record<string, unknown>) : null;
    const logsArr = rawLogs ? JSON.parse(rawLogs) : [];
    const migrated = legacyV1ToAppData(settingsObj, logsArr);
    if (migrated.lease || migrated.readings.length > 0) {
      return migrated;
    }
    return null;
  } catch {
    return null;
  }
}

function load(): AppData {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) {
      const parsed = normalize(JSON.parse(raw));
      if (parsed.lease || parsed.readings.length > 0) {
        return parsed;
      }
    }
    // Automatically recover saved data from the previous build's localStorage keys
    const legacy = tryLoadLegacyV1();
    if (legacy) {
      try {
        localStorage.setItem(KEY, JSON.stringify(legacy));
      } catch {
        /* ignore */
      }
      return legacy;
    }
    return empty;
  } catch {
    return tryLoadLegacyV1() ?? empty;
  }
}

/** Accepts v2 saved data/backups OR v1 backups from the previous build and returns clean AppData. */
export function normalize(input: unknown): AppData {
  if (!input || typeof input !== 'object') throw new Error('Not a backup file');
  const obj = input as Record<string, unknown>;

  // Support previous build (v1) JSON backups: { version: "lease_mileage_tracker_v1", settings, logs }
  if (!obj.lease && obj.settings && typeof obj.settings === 'object') {
    return legacyV1ToAppData(obj.settings as Record<string, unknown>, obj.logs);
  }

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

  const rawReadings = Array.isArray(obj.readings) ? obj.readings : Array.isArray(obj.logs) ? obj.logs : [];
  const readings = (rawReadings as Record<string, unknown>[])
    .filter((r) => r && typeof r.date === 'string' && /^\d{4}-\d{2}-\d{2}/.test(r.date) && r.odometer !== '' && r.odometer !== null && Number.isFinite(Number(r.odometer)))
    .map((r) => {
      const noteVal = typeof r.note === 'string' ? r.note : typeof r.notes === 'string' ? r.notes : '';
      return {
        id: typeof r.id === 'string' && r.id ? r.id : newId(),
        date: (r.date as string).slice(0, 10),
        odometer: Number(r.odometer),
        note: noteVal ? noteVal : undefined,
      };
    });

  return { version: 2, lease, readings: sortReadings(readings) };
}

export function useAppData() {
  const [data, setData] = useState<AppData>(load);

  useEffect(() => {
    try {
      localStorage.setItem(KEY, JSON.stringify(data));
      if (data.lease) {
        saveAppearance({ color: data.lease.color, bodyStyle: data.lease.bodyStyle });
      }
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
  const reset = useCallback(() => {
    try {
      localStorage.removeItem(LEGACY_SETTINGS_KEY);
      localStorage.removeItem(LEGACY_LOGS_KEY);
    } catch {
      /* ignore */
    }
    setData(empty);
  }, []);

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
