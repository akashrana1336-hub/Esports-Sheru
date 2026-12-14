import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Edit2,
  Loader2,
  PauseCircle,
  PlayCircle,
  Search,
  Shield,
  ShieldCheck,
  Trash2,
  UserPlus,
  Users,
} from 'lucide-react';
import {
  collection,
  deleteDoc,
  doc,
  onSnapshot,
  serverTimestamp,
  setDoc,
  updateDoc,
} from 'firebase/firestore';
import { auth, db, handleFirestoreError, OperationType } from '../lib/firebase';
import { StaffMember, StaffPermissions, User } from '../types';

interface AdminStaffTabProps {
  users: User[];
}

const DEFAULT_PERMISSIONS: StaffPermissions = {
  viewDashboard: true,
  manageMatches: true,
  manageUsers: false,
  manageWithdrawals: false,
  manageNotifications: false,
  manageContent: false,
};

const ROLE_PRESETS: {
  id: string;
  label: string;
  permissions: StaffPermissions;
}[] = [
  {
    id: 'match_host',
    label: 'Match Host',
    permissions: {
      viewDashboard: true,
      manageMatches: true,
      manageUsers: false,
      manageWithdrawals: false,
      manageNotifications: true,
      manageContent: false,
    },
  },
  {
    id: 'payout_staff',
    label: 'Payout & Finance Staff',
    permissions: {
      viewDashboard: true,
      manageMatches: false,
      manageUsers: true,
      manageWithdrawals: true,
      manageNotifications: false,
      manageContent: false,
    },
  },
  {
    id: 'moderator',
    label: 'Senior Moderator',
    permissions: {
      viewDashboard: true,
      manageMatches: true,
      manageUsers: true,
      manageWithdrawals: true,
      manageNotifications: true,
      manageContent: true,
    },
  },
  {
    id: 'content_manager',
    label: 'Content & Banner Manager',
    permissions: {
      viewDashboard: true,
      manageMatches: false,
      manageUsers: false,
      manageWithdrawals: false,
      manageNotifications: true,
      manageContent: true,
    },
  },
];

const PERMISSION_ITEMS: {
  key: keyof StaffPermissions;
  label: string;
  description: string;
}[] = [
  {
    key: 'viewDashboard',
    label: 'Overview Stats',
    description: 'View match & player activity counters inside Staff Panel',
  },
  {
    key: 'manageMatches',
    label: 'Manage Matches & Results',
    description: 'Create/edit matches, publish Room ID & Password, declare results',
  },
  {
    key: 'manageUsers',
    label: 'Player Moderation',
    description: 'View player profiles, adjust wallet deposit, lock/unlock players',
  },
  {
    key: 'manageWithdrawals',
    label: 'Withdrawals & Ledger',
    description: 'Approve payouts or reject & refund pending withdrawal requests',
  },
  {
    key: 'manageNotifications',
    label: 'Broadcast & Room Alerts',
    description: 'Send push notifications & in-app alerts to users or matches',
  },
  {
    key: 'manageContent',
    label: 'Games, Modes, Banners & Rules',
    description: 'Manage games, modes, banners, fair-play rules, and gift cards',
  },
];

const PRIMARY_ADMIN_UID = 'GPKoi6Urg4gAHDsqyH4ohwrtgCn1';
const PRIMARY_ADMIN_EMAIL = 'akashrana1736@gmail.com';

export default function AdminStaffTab({ users }: AdminStaffTabProps) {
  const [staffList, setStaffList] = useState<StaffMember[]>([]);
  const [loading, setLoading] = useState(true);
  const [userSearch, setUserSearch] = useState('');
  const [selectedCandidate, setSelectedCandidate] = useState<User | null>(null);
  const [editingStaffUid, setEditingStaffUid] = useState<string | null>(null);
  const [roleLabel, setRoleLabel] = useState('Match Host');
  const [permissions, setPermissions] = useState<StaffPermissions>({ ...DEFAULT_PERMISSIONS });
  const [saving, setSaving] = useState(false);
  const [busyUid, setBusyUid] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [revokeTarget, setRevokeTarget] = useState<StaffMember | null>(null);

  useEffect(() => {
    const unsub = onSnapshot(
      collection(db, 'staff'),
      (snap) => {
        const list = snap.docs.map((d) => {
          const data = d.data() as any;
          return {
            id: d.id,
            uid: data.uid || d.id,
            username: data.username || 'Staff Member',
            email: data.email || '',
            roleLabel: data.roleLabel || 'Staff',
            isActive: data.isActive !== false,
            permissions: {
              ...DEFAULT_PERMISSIONS,
              ...(data.permissions || {}),
            },
            addedBy: data.addedBy,
            addedByEmail: data.addedByEmail,
            createdAt: data.createdAt,
            updatedAt: data.updatedAt,
          } as StaffMember;
        });
        list.sort((a, b) => a.username.localeCompare(b.username));
        setStaffList(list);
        setLoading(false);
      },
      (err) => {
        handleFirestoreError(err, OperationType.LIST, 'staff');
        setLoading(false);
      }
    );
    return () => unsub();
  }, []);

  const staffUidSet = useMemo(() => new Set(staffList.map((s) => s.uid)), [staffList]);

  const matchingUsers = useMemo(() => {
    const q = userSearch.trim().toLowerCase();
    if (!q) return [];
    return users
      .filter((u) => {
        if (!u.id) return false;
        if (
          u.id === PRIMARY_ADMIN_UID ||
          (u.email || '').toLowerCase() === PRIMARY_ADMIN_EMAIL ||
          u.isAdmin
        ) {
          return false;
        }
        return (
          (u.username || '').toLowerCase().includes(q) ||
          (u.email || '').toLowerCase().includes(q) ||
          (u.id || '').toLowerCase().includes(q)
        );
      })
      .slice(0, 8);
  }, [users, userSearch]);

  const applyPreset = (presetId: string) => {
    const preset = ROLE_PRESETS.find((p) => p.id === presetId);
    if (!preset) return;
    setRoleLabel(preset.label);
    setPermissions({ ...preset.permissions });
  };

  const handleTogglePermission = (key: keyof StaffPermissions) => {
    setPermissions((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const resetForm = () => {
    setSelectedCandidate(null);
    setEditingStaffUid(null);
    setUserSearch('');
    setRoleLabel('Match Host');
    setPermissions({ ...DEFAULT_PERMISSIONS });
  };

  const startEditStaff = (member: StaffMember) => {
    setFeedback(null);
    setEditingStaffUid(member.uid);
    setSelectedCandidate({
      id: member.uid,
      username: member.username,
      email: member.email,
      phone: '',
      wallet: { deposit: 0, winnings: 0, bonus: 0 },
      isKycVerified: false,
      stats: { matchesPlayed: 0, totalWins: 0, totalKills: 0, totalWinnings: 0 },
    });
    setRoleLabel(member.roleLabel || 'Staff');
    setPermissions({
      ...DEFAULT_PERMISSIONS,
      ...(member.permissions || {}),
    });
  };

  const handleSaveStaff = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);

    const targetUid = editingStaffUid || selectedCandidate?.id;
    if (!targetUid || !selectedCandidate) {
      setFeedback({ type: 'error', text: 'Search and select a registered player first.' });
      return;
    }

    const cleanRole = roleLabel.trim().slice(0, 60);
    if (!cleanRole) {
      setFeedback({ type: 'error', text: 'Enter a role title for this staff member.' });
      return;
    }

    const hasAnyPermission = Object.values(permissions).some(Boolean);
    if (!hasAnyPermission) {
      setFeedback({ type: 'error', text: 'Enable at least one permission for the staff account.' });
      return;
    }

    setSaving(true);
    try {
      const existing = staffList.find((s) => s.uid === targetUid);
      const staffDocRef = doc(db, 'staff', targetUid);
      await setDoc(
        staffDocRef,
        {
          uid: targetUid,
          username: selectedCandidate.username || existing?.username || 'Staff Member',
          email: selectedCandidate.email || existing?.email || '',
          roleLabel: cleanRole,
          isActive: existing ? existing.isActive : true,
          permissions,
          addedBy: auth.currentUser?.uid || PRIMARY_ADMIN_UID,
          addedByEmail: auth.currentUser?.email || PRIMARY_ADMIN_EMAIL,
          updatedAt: serverTimestamp(),
          ...(existing?.createdAt ? {} : { createdAt: serverTimestamp() }),
        },
        { merge: true }
      );

      setFeedback({
        type: 'success',
        text: existing
          ? `Updated permissions for ${selectedCandidate.username}.`
          : `${selectedCandidate.username} added as ${cleanRole}.`,
      });
      resetForm();
    } catch (err: any) {
      setFeedback({
        type: 'error',
        text: err?.message || 'Failed to save staff permissions.',
      });
      handleFirestoreError(err, OperationType.WRITE, `staff/${targetUid}`);
    } finally {
      setSaving(false);
    }
  };

  const handleToggleActive = async (member: StaffMember) => {
    if (busyUid) return;
    setBusyUid(member.uid);
    setFeedback(null);
    try {
      await updateDoc(doc(db, 'staff', member.uid), {
        isActive: !member.isActive,
        updatedAt: serverTimestamp(),
      });
      setFeedback({
        type: 'success',
        text: `${member.username} is now ${!member.isActive ? 'Active' : 'Paused'}.`,
      });
    } catch (err: any) {
      setFeedback({
        type: 'error',
        text: err?.message || 'Failed to update staff status.',
      });
      handleFirestoreError(err, OperationType.UPDATE, `staff/${member.uid}`);
    } finally {
      setBusyUid(null);
    }
  };

  const handleConfirmRevoke = async () => {
    if (!revokeTarget || busyUid) return;
    setBusyUid(revokeTarget.uid);
    setFeedback(null);
    try {
      await deleteDoc(doc(db, 'staff', revokeTarget.uid));
      if (editingStaffUid === revokeTarget.uid) {
        resetForm();
      }
      setFeedback({
        type: 'success',
        text: `Staff access revoked for ${revokeTarget.username}.`,
      });
      setRevokeTarget(null);
    } catch (err: any) {
      setFeedback({
        type: 'error',
        text: err?.message || 'Failed to remove staff member.',
      });
      handleFirestoreError(err, OperationType.DELETE, `staff/${revokeTarget.uid}`);
    } finally {
      setBusyUid(null);
    }
  };

  const activeCount = staffList.filter((s) => s.isActive).length;

  return (
    <div className="space-y-5">
      {/* Header Summary Strip */}
      <div className="p-4 rounded-2xl bg-neutral-900 border border-neutral-800 flex items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <div className="w-10 h-10 rounded-xl bg-purple-600/15 border border-purple-500/30 flex items-center justify-center text-purple-400 shrink-0">
            <ShieldCheck size={20} />
          </div>
          <div className="min-w-0">
            <h3 className="text-sm font-bold text-white truncate">Staff Management</h3>
            <p className="text-[11px] text-neutral-400">
              Assign moderators and control exact section permissions
            </p>
          </div>
        </div>
        <div className="text-right shrink-0 tabular-nums">
          <p className="text-sm font-black text-white">{staffList.length}</p>
          <p className="text-[10px] text-emerald-400 font-semibold">{activeCount} Active</p>
        </div>
      </div>

      {/* Add / Edit Staff Form */}
      <form
        onSubmit={handleSaveStaff}
        className="p-4 sm:p-5 rounded-2xl bg-neutral-900 border border-neutral-800 space-y-4"
      >
        <div className="flex items-center justify-between gap-2">
          <h4 className="text-xs font-black uppercase tracking-wider text-amber-400 flex items-center gap-1.5">
            <UserPlus size={15} />
            <span>{editingStaffUid ? 'Edit Staff Permissions' : 'Assign New Staff Member'}</span>
          </h4>
          {(selectedCandidate || editingStaffUid) && (
            <button
              type="button"
              onClick={resetForm}
              className="text-[11px] font-semibold text-neutral-400 hover:text-white transition-colors"
            >
              Clear
            </button>
          )}
        </div>

        {/* User Search / Selected Account */}
        {!editingStaffUid ? (
          <div className="space-y-2">
            <label className="block text-[11px] font-semibold text-neutral-300">
              Find Registered Player
            </label>
            <div className="relative">
              <Search
                size={15}
                className="absolute left-3.5 top-1/2 -translate-y-1/2 text-neutral-500 pointer-events-none"
              />
              <input
                type="text"
                value={userSearch}
                onChange={(e) => setUserSearch(e.target.value)}
                placeholder="Search by username, email, or UID..."
                className="w-full h-11 rounded-xl bg-black border border-neutral-800 focus:border-purple-500 pl-10 pr-4 text-xs text-white placeholder:text-neutral-600 outline-none"
              />
            </div>

            {matchingUsers.length > 0 && (
              <div className="rounded-xl bg-black border border-neutral-800 divide-y divide-neutral-800 max-h-48 overflow-y-auto">
                {matchingUsers.map((candidate) => {
                  const alreadyStaff = staffUidSet.has(candidate.id!);
                  const isSelected = selectedCandidate?.id === candidate.id;
                  return (
                    <button
                      key={candidate.id}
                      type="button"
                      onClick={() => {
                        if (alreadyStaff) {
                          const existing = staffList.find((s) => s.uid === candidate.id);
                          if (existing) startEditStaff(existing);
                        } else {
                          setSelectedCandidate(candidate);
                          setUserSearch('');
                        }
                      }}
                      className={`w-full px-3.5 py-2.5 flex items-center justify-between gap-2 text-left transition-colors ${
                        isSelected ? 'bg-purple-600/20' : 'hover:bg-neutral-900'
                      }`}
                    >
                      <div className="min-w-0">
                        <p className="text-xs font-bold text-white truncate">
                          {candidate.username || 'Player'}
                        </p>
                        <p className="text-[10px] text-neutral-400 truncate">{candidate.email}</p>
                      </div>
                      <span className="text-[10px] font-bold text-amber-400 shrink-0">
                        {alreadyStaff ? 'Edit Role' : isSelected ? 'Selected' : 'Select'}
                      </span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        ) : null}

        {selectedCandidate && (
          <div className="p-3 rounded-xl bg-black border border-purple-500/35 flex items-center justify-between gap-2">
            <div className="min-w-0">
              <p className="text-xs font-bold text-white truncate">{selectedCandidate.username}</p>
              <p className="text-[10px] text-neutral-400 truncate">
                {selectedCandidate.email} · {selectedCandidate.id}
              </p>
            </div>
            <span className="text-[10px] font-bold text-purple-300 shrink-0">Selected</span>
          </div>
        )}

        {/* Role Presets */}
        <div className="space-y-1.5">
          <p className="text-[11px] font-semibold text-neutral-300">Quick Role Presets</p>
          <div className="grid grid-cols-2 gap-2">
            {ROLE_PRESETS.map((preset) => (
              <button
                key={preset.id}
                type="button"
                onClick={() => applyPreset(preset.id)}
                className={`min-h-[38px] px-3 py-1.5 rounded-xl text-[11px] font-bold border text-left transition-colors ${
                  roleLabel === preset.label
                    ? 'bg-purple-600/20 border-purple-500 text-purple-200'
                    : 'bg-black border-neutral-800 text-neutral-400 hover:text-white'
                }`}
              >
                {preset.label}
              </button>
            ))}
          </div>
        </div>

        {/* Custom Role Title */}
        <div className="space-y-1.5">
          <label className="block text-[11px] font-semibold text-neutral-300">Role Title</label>
          <input
            type="text"
            value={roleLabel}
            onChange={(e) => setRoleLabel(e.target.value)}
            maxLength={60}
            placeholder="e.g. Match Host, Tournament Referee"
            className="w-full h-11 rounded-xl bg-black border border-neutral-800 focus:border-purple-500 px-3.5 text-xs text-white outline-none"
          />
        </div>

        {/* Granular Permission Switches */}
        <div className="space-y-2">
          <p className="text-[11px] font-semibold text-neutral-300">Allowed Staff Panel Sections</p>
          <div className="divide-y divide-neutral-800 rounded-xl border border-neutral-800 bg-black overflow-hidden">
            {PERMISSION_ITEMS.map((item) => {
              const checked = permissions[item.key];
              return (
                <label
                  key={item.key}
                  className="flex items-center justify-between gap-3 px-3.5 py-3 cursor-pointer hover:bg-neutral-900/60 transition-colors"
                >
                  <div className="min-w-0">
                    <p className="text-xs font-bold text-white">{item.label}</p>
                    <p className="text-[10px] text-neutral-400 leading-snug">
                      {item.description}
                    </p>
                  </div>
                  <input
                    type="checkbox"
                    checked={checked}
                    onChange={() => handleTogglePermission(item.key)}
                    className="w-4 h-4 accent-purple-600 rounded shrink-0 cursor-pointer"
                  />
                </label>
              );
            })}
          </div>
          <p className="text-[10px] text-neutral-500 leading-relaxed">
            Restricted Admin-only areas (Payment Gateways, App Settings, IP Security, Referral Config,
            WebApp Builder, and Staff Management) remain strictly locked for all staff members.
          </p>
        </div>

        {feedback && (
          <div
            className={`p-3 rounded-xl border text-xs font-semibold flex items-center gap-2 ${
              feedback.type === 'success'
                ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-300'
                : 'bg-red-500/10 border-red-500/30 text-red-300'
            }`}
          >
            {feedback.type === 'success' ? (
              <CheckCircle2 size={15} className="shrink-0" />
            ) : (
              <AlertCircle size={15} className="shrink-0" />
            )}
            <span>{feedback.text}</span>
          </div>
        )}

        <button
          type="submit"
          disabled={saving || (!selectedCandidate && !editingStaffUid)}
          className="w-full min-h-[46px] rounded-xl bg-purple-600 hover:bg-purple-500 disabled:opacity-50 text-white text-xs font-black uppercase tracking-wider flex items-center justify-center gap-2 transition-colors"
        >
          {saving ? <Loader2 size={15} className="animate-spin" /> : <ShieldCheck size={15} />}
          <span>{editingStaffUid ? 'Save Staff Permissions' : 'Save & Grant Staff Access'}</span>
        </button>
      </form>

      {/* Active Staff Directory */}
      <div className="p-4 sm:p-5 rounded-2xl bg-neutral-900 border border-neutral-800 space-y-3">
        <div className="flex items-center justify-between">
          <h4 className="text-xs font-black uppercase tracking-wider text-white flex items-center gap-2">
            <Users size={15} className="text-purple-400" />
            <span>Staff Team ({staffList.length})</span>
          </h4>
        </div>

        {loading ? (
          <div className="py-8 flex items-center justify-center gap-2 text-xs text-neutral-400">
            <Loader2 size={15} className="animate-spin" />
            <span>Loading staff records...</span>
          </div>
        ) : staffList.length === 0 ? (
          <div className="py-8 px-4 rounded-xl bg-black border border-dashed border-neutral-800 text-center space-y-1.5">
            <Shield size={22} className="mx-auto text-neutral-600" />
            <p className="text-xs font-bold text-neutral-300">No Staff Members Assigned Yet</p>
            <p className="text-[11px] text-neutral-500">
              Search a player above to delegate match hosting, payout checks, or alert permissions.
            </p>
          </div>
        ) : (
          <div className="space-y-2.5">
            {staffList.map((member) => {
              const enabledLabels = PERMISSION_ITEMS.filter((p) => member.permissions?.[p.key]).map(
                (p) => p.label
              );
              const busy = busyUid === member.uid;
              return (
                <div
                  key={member.uid}
                  className={`p-3.5 rounded-xl bg-black border space-y-2.5 ${
                    member.isActive ? 'border-neutral-800' : 'border-red-500/30 opacity-85'
                  }`}
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-1.5 text-xs">
                        <span className="font-bold text-white truncate">{member.username}</span>
                        <span className="text-neutral-600" aria-hidden="true">
                          ·
                        </span>
                        <span className="font-semibold text-purple-300">{member.roleLabel}</span>
                        <span className="text-neutral-600" aria-hidden="true">
                          ·
                        </span>
                        <span
                          className={`font-semibold ${
                            member.isActive ? 'text-emerald-400' : 'text-amber-400'
                          }`}
                        >
                          {member.isActive ? 'Active' : 'Paused'}
                        </span>
                      </div>
                      <p className="text-[11px] text-neutral-400 truncate mt-0.5">
                        {member.email}
                      </p>
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => startEditStaff(member)}
                        disabled={busy}
                        title="Edit Permissions"
                        className="w-8 h-8 rounded-lg bg-neutral-900 hover:bg-neutral-800 border border-neutral-800 text-neutral-300 hover:text-white flex items-center justify-center"
                      >
                        <Edit2 size={14} />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleToggleActive(member)}
                        disabled={busy}
                        title={member.isActive ? 'Pause Staff Access' : 'Activate Staff Access'}
                        className={`w-8 h-8 rounded-lg border flex items-center justify-center ${
                          member.isActive
                            ? 'bg-amber-500/10 border-amber-500/30 text-amber-300 hover:bg-amber-500/20'
                            : 'bg-emerald-500/10 border-emerald-500/30 text-emerald-300 hover:bg-emerald-500/20'
                        }`}
                      >
                        {member.isActive ? <PauseCircle size={14} /> : <PlayCircle size={14} />}
                      </button>
                      <button
                        type="button"
                        onClick={() => setRevokeTarget(member)}
                        disabled={busy}
                        title="Revoke Staff Access"
                        className="w-8 h-8 rounded-lg bg-red-500/10 hover:bg-red-500/20 border border-red-500/30 text-red-400 flex items-center justify-center"
                      >
                        <Trash2 size={14} />
                      </button>
                    </div>
                  </div>

                  <p className="text-[11px] text-neutral-400">
                    Access:{' '}
                    <span className="text-neutral-200">
                      {enabledLabels.length > 0 ? enabledLabels.join(' · ') : 'None'}
                    </span>
                  </p>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Revoke Confirmation Modal */}
      {revokeTarget && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4"
          onClick={() => setRevokeTarget(null)}
        >
          <div
            className="w-full max-w-sm rounded-2xl bg-neutral-900 border border-red-500/30 p-5 space-y-4 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="space-y-1">
              <h4 className="text-sm font-bold text-white">Revoke Staff Access?</h4>
              <p className="text-xs text-neutral-400 leading-relaxed">
                Remove {revokeTarget.username} ({revokeTarget.roleLabel}) from the Staff Panel?
                Their regular player account remains intact.
              </p>
            </div>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => setRevokeTarget(null)}
                className="flex-1 py-2.5 rounded-xl bg-neutral-800 hover:bg-neutral-700 text-xs font-bold text-white"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleConfirmRevoke}
                disabled={Boolean(busyUid)}
                className="flex-1 py-2.5 rounded-xl bg-red-600 hover:bg-red-500 text-xs font-bold text-white disabled:opacity-50"
              >
                {busyUid ? 'Removing...' : 'Revoke Access'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
