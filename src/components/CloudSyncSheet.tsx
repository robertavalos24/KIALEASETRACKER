import { useCallback, useEffect, useState } from 'react';
import type { User } from 'firebase/auth';
import { fmtDate, type Lease, type Reading } from '../lib/lease';
import {
  cloudSaveToAppData,
  deleteCloudSave,
  formatCloudTimestamp,
  listCloudSaves,
  saveToCloud,
  signInWithGoogle,
  signOutUser,
  type CloudSaveRecord,
} from '../lib/firebase';
import type { AppData } from '../lib/store';
import { IconAlert, IconCheck, IconCloud, IconDownload, IconLogOut, IconTrash, IconUpload, IconX } from './Icons';

interface Props {
  user: User | null;
  lease: Lease | null;
  readings: Reading[];
  activeSaveId: string | null;
  lastSyncedTime: string | null;
  onClose: () => void;
  onLoadSave: (data: AppData, saveId: string, label: string) => void;
  onSaved: (saveId: string, label: string) => void;
  onActiveSaveCleared: () => void;
}

export function CloudSyncSheet({
  user,
  lease,
  readings,
  activeSaveId,
  lastSyncedTime,
  onClose,
  onLoadSave,
  onSaved,
  onActiveSaveCleared,
}: Props) {
  const [saves, setSaves] = useState<CloudSaveRecord[]>([]);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [signingIn, setSigningIn] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [newName, setNewName] = useState(lease?.vehicleName || 'My Lease');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  const refreshSaves = useCallback(async (uid: string) => {
    setLoading(true);
    setError(null);
    try {
      const items = await listCloudSaves(uid);
      setSaves(items);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not load cloud saves.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (user?.uid) {
      void refreshSaves(user.uid);
    } else {
      setSaves([]);
    }
  }, [user?.uid, refreshSaves]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const handleSignIn = async () => {
    setSigningIn(true);
    setError(null);
    try {
      await signInWithGoogle();
    } catch (e) {
      const msg = e instanceof Error ? e.message : 'Sign-in failed.';
      if (!msg.includes('popup-closed-by-user')) {
        setError(msg);
      }
    } finally {
      setSigningIn(false);
    }
  };

  const handleSignOut = async () => {
    setError(null);
    try {
      await signOutUser();
      onActiveSaveCleared();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not sign out.');
    }
  };

  const handleQuickSave = async (overwriteId?: string) => {
    if (!user || !lease) return;
    setSaving(true);
    setError(null);
    try {
      const targetSave = overwriteId ? saves.find((s) => s.id === overwriteId) : undefined;
      const label = targetSave?.saveName || newName.trim() || lease.vehicleName || 'Active Lease';
      const id = await saveToCloud(user, lease, readings, label, overwriteId);
      onSaved(id, label);
      await refreshSaves(user.uid);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to save to cloud.');
    } finally {
      setSaving(false);
    }
  };

  const handleLoad = (save: CloudSaveRecord) => {
    const next = cloudSaveToAppData(save, lease);
    if (!next.lease) {
      setError('This cloud save is missing lease parameters.');
      return;
    }
    onLoadSave(next, save.id, save.saveName || save.carMakeModel);
    onClose();
  };

  const handleDelete = async (saveId: string) => {
    if (!user) return;
    setError(null);
    try {
      await deleteCloudSave(user.uid, saveId);
      if (activeSaveId === saveId) {
        onActiveSaveCleared();
      }
      setConfirmDeleteId(null);
      await refreshSaves(user.uid);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to delete save.');
    }
  };

  const activeSave = saves.find((s) => s.id === activeSaveId);

  return (
    <div className="sheet-backdrop" onClick={onClose}>
      <div className="sheet" role="dialog" aria-modal="true" aria-label="Cloud Sync" onClick={(e) => e.stopPropagation()}>
        <div className="sheet-grip" />
        <div className="sheet-head">
          <h2 className="cloud-title">
            <IconCloud width={20} height={20} />
            Cloud Sync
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
              Sign in with Google to restore your saved lease and odometer readings from Firestore and keep them synced across devices.
            </p>
            <button className="btn btn-primary btn-block" onClick={handleSignIn} disabled={signingIn}>
              <IconCloud width={18} height={18} />
              {signingIn ? 'Signing in…' : 'Sign in with Google'}
            </button>
          </div>
        ) : (
          <div className="stack cloud-body">
            <div className="cloud-account">
              <div className="cloud-account-info">
                <strong>{user.displayName || 'Google Account'}</strong>
                <span className="muted">{user.email}</span>
                {lastSyncedTime && <span className="cloud-synced">Last synced {lastSyncedTime}</span>}
              </div>
              <button className="btn btn-ghost btn-sm" onClick={handleSignOut} title="Sign out">
                <IconLogOut width={16} height={16} />
                Sign out
              </button>
            </div>

            {lease && (
              <div className="cloud-save-box">
                {activeSave ? (
                  <button
                    className="btn btn-primary btn-block"
                    style={{ marginTop: 0 }}
                    onClick={() => handleQuickSave(activeSave.id)}
                    disabled={saving}
                  >
                    <IconUpload width={18} height={18} />
                    {saving ? 'Saving…' : `Update "${activeSave.saveName}" (${readings.length} readings)`}
                  </button>
                ) : null}

                <form
                  className="cloud-new-row"
                  onSubmit={(e) => {
                    e.preventDefault();
                    void handleQuickSave();
                  }}
                >
                  <input
                    value={newName}
                    onChange={(e) => setNewName(e.target.value)}
                    placeholder="New snapshot name"
                    maxLength={100}
                    aria-label="New snapshot name"
                  />
                  <button type="submit" className={activeSave ? 'btn btn-sm' : 'btn btn-primary btn-sm'} disabled={saving}>
                    <IconUpload width={15} height={15} />
                    {saving ? 'Saving…' : 'Save new'}
                  </button>
                </form>
              </div>
            )}

            <div className="cloud-list-head">
              <span className="label">Your saved cloud snapshots</span>
              <button className="btn btn-ghost btn-sm" onClick={() => refreshSaves(user.uid)} disabled={loading}>
                {loading ? 'Loading…' : 'Refresh'}
              </button>
            </div>

            {loading && saves.length === 0 ? (
              <p className="fine">Checking your Firestore saves…</p>
            ) : saves.length === 0 ? (
              <p className="fine">No cloud saves found for this account yet. Save your current lease above to back it up.</p>
            ) : (
              <ul className="cloud-list">
                {saves.map((s) => {
                  const isActive = s.id === activeSaveId;
                  return (
                    <li key={s.id} className={isActive ? 'cloud-item active' : 'cloud-item'}>
                      <div className="cloud-item-main">
                        <div className="cloud-item-title">
                          <strong>{s.saveName || s.carMakeModel}</strong>
                          {isActive && (
                            <span className="cloud-badge">
                              <IconCheck width={12} height={12} /> Synced
                            </span>
                          )}
                        </div>
                        <div className="muted">
                          {s.carMakeModel} · {s.logCount} readings · started {fmtDate(s.startDate)}
                        </div>
                        <div className="cloud-item-time">{formatCloudTimestamp(s.updatedAt)}</div>
                      </div>

                      <div className="cloud-item-actions">
                        {confirmDeleteId === s.id ? (
                          <>
                            <button className="btn btn-danger btn-sm" onClick={() => handleDelete(s.id)}>Delete</button>
                            <button className="btn btn-ghost btn-sm" onClick={() => setConfirmDeleteId(null)}>Cancel</button>
                          </>
                        ) : (
                          <>
                            <button className="btn btn-primary btn-sm" onClick={() => handleLoad(s)}>
                              <IconDownload width={15} height={15} />
                              Load
                            </button>
                            <button
                              className="icon-btn"
                              onClick={() => setConfirmDeleteId(s.id)}
                              aria-label={`Delete ${s.saveName}`}
                            >
                              <IconTrash width={18} height={18} />
                            </button>
                          </>
                        )}
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
