import { useCallback, useEffect, useState } from 'react';
import { fmtDate, type Lease, type Reading } from '../lib/lease';
import { deleteCloudSave, errorMessage, formatCloudTimestamp, isCancelled, listCloudSaves, type CloudSaveRecord } from '../lib/cloud';
import type { CloudSync } from '../lib/useCloudSync';
import { GoogleG, IconAlert, IconCheck, IconCloud, IconDownload, IconLogOut, IconTrash, IconUpload, IconX } from './Icons';

interface Props {
  cloud: CloudSync;
  lease: Lease | null;
  readings: Reading[];
  onClose: () => void;
}

const STATUS_TEXT: Record<string, string> = {
  synced: 'Everything is synced',
  pending: 'Saving your latest changes…',
  syncing: 'Syncing…',
  unlinked: 'This device isn’t synced to a cloud save yet',
  offline: 'Offline. Changes will sync when you reconnect',
  error: 'Sync paused',
};

export function CloudSyncSheet({ cloud, lease, readings, onClose }: Props) {
  const { user } = cloud;
  const [saves, setSaves] = useState<CloudSaveRecord[]>([]);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [newName, setNewName] = useState(lease?.vehicleName || 'My lease');
  const [confirm, setConfirm] = useState<{ id: string; kind: 'delete' | 'load' } | null>(null);

  const refresh = useCallback(async (uid: string) => {
    setLoading(true);
    setError(null);
    try {
      setSaves(await listCloudSaves(uid));
    } catch (e) {
      setError(errorMessage(e, "Couldn't load your cloud saves."));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (user?.uid) void refresh(user.uid);
    else setSaves([]);
  }, [user?.uid, refresh, cloud.activeSaveId]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const run = async (fn: () => Promise<void> | void, fallback: string) => {
    setBusy(true);
    setError(null);
    try {
      await fn();
    } catch (e) {
      if (!isCancelled(e)) setError(errorMessage(e, fallback));
    } finally {
      setBusy(false);
    }
  };

  const hasLocal = !!lease;

  return (
    <div className="sheet-backdrop" onClick={onClose}>
      <div className="sheet" role="dialog" aria-modal="true" aria-labelledby="cloud-title" onClick={(e) => e.stopPropagation()}>
        <div className="sheet-grip" aria-hidden="true" />
        <div className="sheet-head">
          <h2 className="cloud-title" id="cloud-title">
            <IconCloud width={20} height={20} />
            Cloud sync
          </h2>
          <button className="icon-btn" onClick={onClose} aria-label="Close">
            <IconX />
          </button>
        </div>

        {error && (
          <p className="issue issue-error" role="alert">
            <IconAlert width={16} height={16} />
            <span>{error}</span>
          </p>
        )}

        {!user ? (
          <div className="cloud-signed-out">
            <p className="fine">
              Sign in with Google to bring back your saved lease and keep it backed up and in sync on every device.
            </p>
            <button className="btn btn-primary btn-block" onClick={() => run(cloud.signIn, "Couldn't sign in.")} disabled={busy || !cloud.authReady}>
              <GoogleG />
              {busy ? 'Signing in…' : 'Sign in with Google'}
            </button>
          </div>
        ) : (
          <div className="stack cloud-body">
            <div className="cloud-account">
              {user.photoURL && <img className="cloud-avatar lg" src={user.photoURL} alt="" referrerPolicy="no-referrer" />}
              <div className="cloud-account-info">
                <strong>{user.displayName || 'Google account'}</strong>
                <span className="muted">{user.email}</span>
              </div>
              <button className="btn btn-ghost btn-sm" onClick={() => run(cloud.signOut, "Couldn't sign out.")}>
                <IconLogOut width={16} height={16} />
                Sign out
              </button>
            </div>

            <div className={`sync-state sync-${cloud.status}`} role="status">
              <span className="sync-led" aria-hidden="true" />
              <div>
                <strong>{STATUS_TEXT[cloud.status] ?? ''}</strong>
                <span className="muted">
                  {cloud.activeSaveId
                    ? `Linked to "${cloud.activeSaveName ?? 'cloud save'}"${cloud.lastSyncedTime ? ` · last synced ${cloud.lastSyncedTime}` : ''}`
                    : 'Pick a save below, or back up this device.'}
                </span>
                {cloud.statusMessage && cloud.status !== 'synced' && <span className="muted">{cloud.statusMessage}</span>}
              </div>
              {cloud.activeSaveId && hasLocal && (
                <button className="btn btn-sm" onClick={() => run(cloud.syncNow, "Couldn't sync.")} disabled={busy || cloud.status === 'syncing'}>
                  Sync now
                </button>
              )}
            </div>

            {hasLocal && !cloud.activeSaveId && (
              <form
                className="cloud-new-row"
                onSubmit={(e) => {
                  e.preventDefault();
                  void run(() => cloud.saveAsNew(newName), "Couldn't save to the cloud.");
                }}
              >
                <input value={newName} onChange={(e) => setNewName(e.target.value)} placeholder="Name this save" maxLength={100} aria-label="Cloud save name" />
                <button type="submit" className="btn btn-primary btn-sm" disabled={busy}>
                  <IconUpload width={15} height={15} />
                  Back up ({readings.length})
                </button>
              </form>
            )}

            <div className="cloud-list-head">
              <span className="label">Your cloud saves</span>
              <button className="btn btn-ghost btn-sm" onClick={() => refresh(user.uid)} disabled={loading}>
                {loading ? 'Loading…' : 'Refresh'}
              </button>
            </div>

            {loading && saves.length === 0 ? (
              <p className="fine">Looking for your saves…</p>
            ) : saves.length === 0 ? (
              <p className="fine">No cloud saves for this account yet.</p>
            ) : (
              <ul className="cloud-list">
                {saves.map((s) => {
                  const isActive = s.id === cloud.activeSaveId;
                  const name = s.saveName || s.carMakeModel;
                  return (
                    <li key={s.id} className={isActive ? 'cloud-item active' : 'cloud-item'}>
                      <div className="cloud-item-main">
                        <div className="cloud-item-title">
                          <strong>{name}</strong>
                          {isActive && (
                            <span className="cloud-badge">
                              <IconCheck width={12} height={12} /> This device
                            </span>
                          )}
                        </div>
                        <div className="muted">
                          {s.carMakeModel} · {s.logCount} readings · started {fmtDate(s.startDate)}
                        </div>
                        <div className="cloud-item-time">Updated {formatCloudTimestamp(s.updatedAt)}</div>
                      </div>

                      {!isActive && (
                        <div className="cloud-item-actions">
                          {confirm?.id === s.id && confirm.kind === 'delete' ? (
                            <>
                              <button
                                className="btn btn-danger btn-sm"
                                onClick={() =>
                                  run(async () => {
                                    await deleteCloudSave(user.uid, s.id);
                                    setConfirm(null);
                                    await refresh(user.uid);
                                  }, "Couldn't delete that save.")
                                }
                              >
                                Delete
                              </button>
                              <button className="btn btn-ghost btn-sm" onClick={() => setConfirm(null)}>Cancel</button>
                            </>
                          ) : confirm?.id === s.id && confirm.kind === 'load' ? (
                            <>
                              <button className="btn btn-primary btn-sm" onClick={() => run(() => { cloud.mergeInto(s); onClose(); }, "Couldn't link that save.")}>
                                Combine
                              </button>
                              <button className="btn btn-sm" onClick={() => run(() => { cloud.loadSave(s); onClose(); }, "Couldn't load that save.")}>
                                Replace
                              </button>
                              <button className="btn btn-ghost btn-sm" onClick={() => setConfirm(null)}>Cancel</button>
                            </>
                          ) : (
                            <>
                              <button
                                className="btn btn-primary btn-sm"
                                onClick={() =>
                                  hasLocal
                                    ? setConfirm({ id: s.id, kind: 'load' })
                                    : run(() => { cloud.loadSave(s); onClose(); }, "Couldn't load that save.")
                                }
                              >
                                <IconDownload width={15} height={15} />
                                {hasLocal ? 'Use…' : 'Load'}
                              </button>
                              <button className="icon-btn" onClick={() => setConfirm({ id: s.id, kind: 'delete' })} aria-label={`Delete ${name}`}>
                                <IconTrash width={18} height={18} />
                              </button>
                            </>
                          )}
                        </div>
                      )}
                    </li>
                  );
                })}
              </ul>
            )}
            {saves.length > 0 && hasLocal && (
              <p className="fine">
                <strong>Combine</strong> keeps every reading from this device and the cloud. <strong>Replace</strong> swaps this device's data for the cloud copy.
              </p>
            )}
            {cloud.activeSaveId && (
              <button className="btn btn-ghost btn-sm" style={{ alignSelf: 'flex-start' }} onClick={cloud.unlink}>
                Stop syncing this device
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
