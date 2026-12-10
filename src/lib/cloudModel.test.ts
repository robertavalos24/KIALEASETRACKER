import { describe, expect, it } from 'vitest';
import { cloudSaveToAppData, dataSignature, reconcile, type CloudSaveRecord } from './cloudModel';
import type { Lease, Reading } from './lease';
import type { AppData } from './store';

const lease: Lease = {
  vehicleName: 'Kia EV6',
  bodyStyle: 'suv',
  color: '#1d3f8a',
  startDate: '2025-03-15',
  termMonths: 36,
  startOdometer: 12,
  annualMiles: 12000,
  overageRate: 0.25,
};
const r = (id: string, date: string, odometer: number): Reading => ({ id, date, odometer });
const app = (readings: Reading[], l: Lease = lease): AppData => ({ version: 2, lease: l, readings });

const base = app([r('a', '2025-04-01', 1000)]);
const baseSig = dataSignature(base.lease, base.readings);

describe('reconcile', () => {
  it('does nothing when both sides match', () => {
    expect(reconcile(base, app([...base.readings]), baseSig).kind).toBe('none');
  });

  it('takes the cloud copy when only the cloud changed', () => {
    const remote = app([...base.readings, r('b', '2025-05-01', 2000)]);
    expect(reconcile(base, remote, baseSig).kind).toBe('accept-remote');
  });

  it('pushes this device when only this device changed (e.g. offline edit, then reload)', () => {
    const local = app([...base.readings, r('b', '2025-05-01', 2000)]);
    expect(reconcile(local, base, baseSig).kind).toBe('push-local');
  });

  it('keeps readings from both devices when both changed', () => {
    const local = app([...base.readings, r('phone', '2025-05-01', 2000)]);
    const remote = app([...base.readings, r('tablet', '2025-05-03', 2100)]);
    const action = reconcile(local, remote, baseSig);
    expect(action.kind).toBe('merge');
    if (action.kind === 'merge') expect(action.data.readings.map((x) => x.id)).toEqual(['a', 'phone', 'tablet']);
  });

  it('merges instead of overwriting when the sync history is unknown', () => {
    const local = app([r('mine', '2025-05-01', 2000)]);
    const remote = app([r('cloud', '2025-04-01', 1000)]);
    const action = reconcile(local, remote, null);
    expect(action.kind).toBe('merge');
  });

  it('accepts the cloud copy when this device has nothing yet', () => {
    expect(reconcile({ version: 2, lease: null, readings: [] }, base, null).kind).toBe('accept-remote');
  });
});

describe('dataSignature', () => {
  it('ignores reading order and note whitespace', () => {
    const a = [r('1', '2025-04-01', 1000), { ...r('2', '2025-05-01', 2000), note: 'trip ' }];
    const b = [{ ...r('2', '2025-05-01', 2000), note: 'trip' }, r('1', '2025-04-01', 1000)];
    expect(dataSignature(lease, a)).toBe(dataSignature({ ...lease }, b));
  });
});

describe('cloudSaveToAppData', () => {
  const save: CloudSaveRecord = {
    id: 'x',
    ownerId: 'u',
    saveName: 'EV6',
    carMakeModel: 'Kia EV6',
    startDate: '2025-03-15',
    termMonths: 36,
    allowedMilesPerYear: 12000,
    startingOdometer: 0,
    overageCostPerMile: 0,
    logCount: 1,
    logs: [{ id: 'a', date: '2025-04-01T10:00:00.000Z', odometer: 1000, notes: 'oil change' }],
  };

  it('keeps a $0 overage rate and a 0 starting odometer', () => {
    const d = cloudSaveToAppData(save);
    expect(d.lease?.overageRate).toBe(0);
    expect(d.lease?.startOdometer).toBe(0);
  });

  it('reads notes and trims timestamps to dates', () => {
    const d = cloudSaveToAppData(save);
    expect(d.readings).toEqual([{ id: 'a', date: '2025-04-01', odometer: 1000, note: 'oil change' }]);
  });
});
