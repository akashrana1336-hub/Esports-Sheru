import React, { useState, useRef, useEffect } from 'react';
import {
  ArrowLeft,
  User as UserIcon,
  Mail,
  Phone,
  Lock,
  Edit2,
  Check,
  X,
  Loader2,
  Gamepad2,
  Camera,
  Trash2,
  Upload,
} from 'lucide-react';
import { Page, User } from '../types';
import { db, auth, handleFirestoreError, OperationType } from '../lib/firebase';
import { doc, updateDoc } from 'firebase/firestore';
import { sendPasswordResetEmail } from 'firebase/auth';
import SafeImage from '../components/SafeImage';
import { useBranding } from '../context/BrandingContext';

interface ProfileDetailsProps {
  user: User;
  onPageChange: (page: Page) => void;
}

const PRESET_AVATARS = [
  'data:image/svg+xml;utf8,' +
    encodeURIComponent(
      `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 120"><defs><linearGradient id="g1" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#f59e0b"/><stop offset="100%" stop-color="#dc2626"/></linearGradient></defs><rect width="120" height="120" rx="60" fill="#0f172a"/><circle cx="60" cy="60" r="52" fill="url(#g1)" opacity="0.2"/><path d="M60 22 L84 36 L78 68 L60 94 L42 68 L36 36 Z" fill="url(#g1)"/><circle cx="50" cy="52" r="5" fill="#fff"/><circle cx="70" cy="52" r="5" fill="#fff"/></svg>`
    ),
  'data:image/svg+xml;utf8,' +
    encodeURIComponent(
      `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 120"><defs><linearGradient id="g2" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#06b6d4"/><stop offset="100%" stop-color="#3b82f6"/></linearGradient></defs><rect width="120" height="120" rx="60" fill="#071124"/><polygon points="60,20 92,42 84,84 60,100 36,84 28,42" fill="url(#g2)"/><polygon points="60,34 76,58 60,82 44,58" fill="#071124"/><circle cx="60" cy="58" r="6" fill="#38bdf8"/></svg>`
    ),
  'data:image/svg+xml;utf8,' +
    encodeURIComponent(
      `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 120"><defs><linearGradient id="g3" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#a855f7"/><stop offset="100%" stop-color="#ec4899"/></linearGradient></defs><rect width="120" height="120" rx="60" fill="#120b24"/><circle cx="60" cy="48" r="20" fill="url(#g3)"/><path d="M26 98 C28 74 92 74 94 98" fill="url(#g3)"/><circle cx="60" cy="48" r="9" fill="#120b24"/></svg>`
    ),
  'data:image/svg+xml;utf8,' +
    encodeURIComponent(
      `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 120"><defs><linearGradient id="g4" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#10b981"/><stop offset="100%" stop-color="#059669"/></linearGradient></defs><rect width="120" height="120" rx="60" fill="#061914"/><rect x="30" y="34" width="60" height="44" rx="14" fill="url(#g4)"/><circle cx="48" cy="54" r="6" fill="#061914"/><circle cx="72" cy="54" r="6" fill="#061914"/><rect x="48" y="66" width="24" height="4" rx="2" fill="#061914"/></svg>`
    ),
];

async function compressAvatarFile(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Could not read selected image.'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('Invalid image file.'));
      img.onload = () => {
        const size = 256;
        const canvas = document.createElement('canvas');
        canvas.width = size;
        canvas.height = size;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          reject(new Error('Canvas is unavailable.'));
          return;
        }
        const minSide = Math.min(img.width, img.height);
        const sx = (img.width - minSide) / 2;
        const sy = (img.height - minSide) / 2;
        ctx.drawImage(img, sx, sy, minSide, minSide, 0, 0, size, size);
        const dataUrl = canvas.toDataURL('image/jpeg', 0.82);
        resolve(dataUrl);
      };
      img.src = reader.result as string;
    };
    reader.readAsDataURL(file);
  });
}

export default function ProfileDetails({ user, onPageChange }: ProfileDetailsProps) {
  const { logoUrl } = useBranding();
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [isEditing, setIsEditing] = useState(false);
  const [username, setUsername] = useState(user.username);
  const [phone, setPhone] = useState(user.phone);
  const [photoURL, setPhotoURL] = useState(user.photoURL || '');
  const [ffIgn, setFfIgn] = useState(user.gameIGNs?.freefire || user.ign || '');
  const [bgmiIgn, setBgmiIgn] = useState(user.gameIGNs?.bgmi || '');
  const [codmIgn, setCodmIgn] = useState(user.gameIGNs?.codm || '');
  const [loading, setLoading] = useState(false);
  const [dpUploading, setDpUploading] = useState(false);
  const [resetSent, setResetSent] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  useEffect(() => {
    setPhotoURL(user.photoURL || '');
    if (!isEditing) {
      setUsername(user.username);
      setPhone(user.phone || '');
      setFfIgn(user.gameIGNs?.freefire || user.ign || '');
      setBgmiIgn(user.gameIGNs?.bgmi || '');
      setCodmIgn(user.gameIGNs?.codm || '');
    }
  }, [user, isEditing]);

  const saveAvatarValue = async (nextUrl: string, successMessage: string) => {
    if (!auth.currentUser) return;
    setDpUploading(true);
    setFeedback(null);
    try {
      await updateDoc(doc(db, 'users', auth.currentUser.uid), {
        photoURL: nextUrl,
      });
      setPhotoURL(nextUrl);
      setFeedback({ type: 'success', text: successMessage });
    } catch (err: any) {
      console.error('DP update error:', err);
      handleFirestoreError(err, OperationType.UPDATE, `users/${auth.currentUser.uid}`);
      const msg = String(err?.message || '').toLowerCase().includes('permission')
        ? 'Permission denied. Please update Firestore rules in Firebase Console and retry.'
        : err?.message || 'Could not update profile picture.';
      setFeedback({ type: 'error', text: msg });
    } finally {
      setDpUploading(false);
    }
  };

  const handleDpFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !auth.currentUser) return;
    if (!file.type.startsWith('image/')) {
      setFeedback({ type: 'error', text: 'Please select an image file (JPG, PNG, or WebP).' });
      return;
    }

    setDpUploading(true);
    setFeedback(null);
    try {
      const compressed = await compressAvatarFile(file);
      await saveAvatarValue(compressed, 'Profile DP updated successfully!');
    } catch (err: any) {
      setFeedback({ type: 'error', text: err?.message || 'Could not process selected photo.' });
      setDpUploading(false);
    } finally {
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const handleRemoveDp = async () => {
    await saveAvatarValue('', 'Profile DP reset to default app logo.');
  };

  const handleUpdateProfile = async () => {
    if (!auth.currentUser) return;
    setLoading(true);
    setFeedback(null);
    try {
      await updateDoc(doc(db, 'users', auth.currentUser.uid), {
        username: username.trim() || user.username,
        phone: phone.trim(),
        photoURL,
        ign: ffIgn.trim(),
        gameIGNs: {
          freefire: ffIgn.trim(),
          bgmi: bgmiIgn.trim(),
          codm: codmIgn.trim(),
        },
      });
      setIsEditing(false);
      setFeedback({ type: 'success', text: 'Profile details saved!' });
    } catch (e: any) {
      handleFirestoreError(e, OperationType.UPDATE, `users/${auth.currentUser.uid}`);
      setFeedback({ type: 'error', text: e?.message || 'Failed to save profile details.' });
    } finally {
      setLoading(false);
    }
  };

  const handleResetPassword = async () => {
    if (!user.email) return;
    setLoading(true);
    try {
      await sendPasswordResetEmail(auth, user.email);
      setResetSent(true);
      setTimeout(() => setResetSent(false), 5000);
    } catch (e) {
      console.error(e);
      setFeedback({ type: 'error', text: 'Failed to send password reset email. Please try again.' });
    } finally {
      setLoading(false);
    }
  };

  const previewAvatar = photoURL || user.photoURL || logoUrl;

  return (
    <div className="pb-24 max-w-lg mx-auto bg-background min-h-[100dvh]">
      <div className="px-4 sm:px-5 py-4 space-y-4">
        {/* Header */}
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-3">
            <button
              onClick={() => onPageChange(Page.PROFILE)}
              className="p-2.5 bg-neutral-900 border border-neutral-800 rounded-xl text-neutral-400 hover:text-white transition-colors"
              aria-label="Back to Profile"
            >
              <ArrowLeft size={18} />
            </button>
            <div>
              <h2 className="text-lg font-bold tracking-tight uppercase italic text-white leading-none">
                My <span className="text-amber-400">Profile</span>
              </h2>
              <p className="text-[9px] font-bold uppercase tracking-widest text-neutral-500 mt-0.5">
                Set your DP, name &amp; game IGNs
              </p>
            </div>
          </div>

          {!isEditing ? (
            <button
              onClick={() => setIsEditing(true)}
              className="px-3.5 py-2 bg-white text-black rounded-xl text-[11px] font-black uppercase tracking-wider flex items-center gap-1.5 active:scale-95 transition-transform shadow"
            >
              <Edit2 size={13} /> Edit
            </button>
          ) : (
            <div className="flex gap-2">
              <button
                onClick={() => setIsEditing(false)}
                className="p-2.5 bg-neutral-800 text-neutral-300 rounded-xl hover:text-white transition-colors"
                aria-label="Cancel edits"
              >
                <X size={16} />
              </button>
              <button
                onClick={handleUpdateProfile}
                disabled={loading}
                className="px-3.5 py-2 bg-amber-500 text-black rounded-xl text-[11px] font-black uppercase tracking-wider flex items-center gap-1 shadow active:scale-95 transition-all"
              >
                {loading ? <Loader2 size={14} className="animate-spin" /> : <Check size={14} />}
                Save
              </button>
            </div>
          )}
        </div>

        {feedback && (
          <div
            className={`px-3.5 py-2.5 rounded-xl border text-xs font-semibold ${
              feedback.type === 'success'
                ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-300'
                : 'bg-red-500/10 border-red-500/30 text-red-300'
            }`}
          >
            {feedback.text}
          </div>
        )}

        {/* Prominent Profile Picture (DP) Upload & Presets Card */}
        <div className="p-4 sm:p-5 bg-neutral-900 border border-neutral-800 rounded-2xl space-y-4">
          <div className="flex items-center gap-4">
            <button
              type="button"
              disabled={dpUploading}
              onClick={() => fileInputRef.current?.click()}
              className="relative w-20 h-20 rounded-full bg-black border-2 border-amber-400/70 overflow-hidden shrink-0 group active:scale-95 transition-transform"
              aria-label="Upload DP from device"
            >
              <SafeImage src={previewAvatar} alt={user.username} className="w-full h-full object-cover" />
              <div className="absolute inset-0 bg-black/45 opacity-0 group-hover:opacity-100 flex items-center justify-center transition-opacity">
                <Camera size={20} className="text-white" />
              </div>
              {dpUploading && (
                <div className="absolute inset-0 bg-black/75 flex items-center justify-center">
                  <Loader2 size={20} className="animate-spin text-amber-400" />
                </div>
              )}
            </button>

            <div className="flex-1 min-w-0 space-y-2">
              <div>
                <p className="text-xs font-black text-white uppercase tracking-wide">
                  Profile Picture (DP)
                </p>
                <p className="text-[11px] text-neutral-400">
                  Upload from gallery or pick an arena avatar below
                </p>
              </div>
              <div className="flex items-center gap-2 flex-wrap">
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/*"
                  onChange={handleDpFileChange}
                  className="hidden"
                />
                <button
                  type="button"
                  disabled={dpUploading}
                  onClick={() => fileInputRef.current?.click()}
                  className="px-3.5 py-2 bg-amber-500 hover:bg-amber-400 text-black rounded-xl text-[10px] font-black uppercase tracking-wider inline-flex items-center gap-1.5 transition-colors disabled:opacity-50"
                >
                  <Upload size={12} />
                  {photoURL ? 'Change DP' : 'Upload DP'}
                </button>
                {photoURL && (
                  <button
                    type="button"
                    disabled={dpUploading}
                    onClick={handleRemoveDp}
                    className="px-3 py-2 bg-red-500/15 hover:bg-red-500/25 text-red-400 border border-red-500/20 rounded-xl text-[10px] font-bold uppercase tracking-wider inline-flex items-center gap-1 transition-colors disabled:opacity-50"
                  >
                    <Trash2 size={11} /> Remove
                  </button>
                )}
              </div>
            </div>
          </div>

          {/* Quick Gaming Avatar Presets */}
          <div className="pt-3 border-t border-neutral-800">
            <p className="text-[10px] font-bold uppercase tracking-wider text-neutral-400 mb-2">
              Quick Gaming Avatars (1-Tap)
            </p>
            <div className="flex items-center gap-2.5">
              {PRESET_AVATARS.map((presetUrl, index) => {
                const isSelected = photoURL === presetUrl;
                return (
                  <button
                    key={index}
                    type="button"
                    disabled={dpUploading}
                    onClick={() => saveAvatarValue(presetUrl, 'Gaming avatar DP updated!')}
                    className={`w-12 h-12 rounded-full overflow-hidden border-2 transition-all active:scale-90 ${
                      isSelected
                        ? 'border-amber-400 ring-2 ring-amber-400/30 scale-105'
                        : 'border-neutral-700 hover:border-neutral-500'
                    }`}
                    aria-label={`Select gaming avatar ${index + 1}`}
                  >
                    <img src={presetUrl} alt={`Avatar ${index + 1}`} className="w-full h-full object-cover" />
                  </button>
                );
              })}
            </div>
          </div>

          {/* Account Fields */}
          <div className="grid grid-cols-1 gap-3 pt-2 border-t border-neutral-800">
            <div>
              <label className="text-[10px] font-bold uppercase tracking-wider text-neutral-500 mb-1 block">
                Username
              </label>
              {isEditing ? (
                <input
                  autoFocus
                  type="text"
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  className="w-full bg-black border border-neutral-700 rounded-xl px-3.5 py-2.5 text-sm font-bold text-white outline-none focus:border-amber-500"
                />
              ) : (
                <div className="flex items-center gap-2.5 px-3.5 py-2.5 bg-black/40 border border-neutral-800 rounded-xl">
                  <UserIcon size={14} className="text-neutral-500" />
                  <span className="text-sm font-bold text-neutral-200">{user.username}</span>
                </div>
              )}
            </div>

            <div>
              <label className="text-[10px] font-bold uppercase tracking-wider text-neutral-500 mb-1 block">
                Mobile Number
              </label>
              {isEditing ? (
                <input
                  type="tel"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  className="w-full bg-black border border-neutral-700 rounded-xl px-3.5 py-2.5 text-sm font-bold text-white outline-none focus:border-amber-500"
                />
              ) : (
                <div className="flex items-center gap-2.5 px-3.5 py-2.5 bg-black/40 border border-neutral-800 rounded-xl">
                  <Phone size={14} className="text-neutral-500" />
                  <span className="text-sm font-bold text-neutral-200">{user.phone || 'Not set'}</span>
                </div>
              )}
            </div>

            <div>
              <label className="text-[10px] font-bold uppercase tracking-wider text-neutral-500 mb-1 block">
                Email Address
              </label>
              <div className="flex items-center justify-between px-3.5 py-2.5 bg-black/25 border border-neutral-800 rounded-xl opacity-75">
                <div className="flex items-center gap-2.5 min-w-0">
                  <Mail size={14} className="text-neutral-500 shrink-0" />
                  <span className="text-xs sm:text-sm font-semibold text-neutral-400 truncate">
                    {user.email}
                  </span>
                </div>
                <Lock size={12} className="text-neutral-600 shrink-0" />
              </div>
            </div>
          </div>
        </div>

        {/* Game In-Game Names (IGN) */}
        <div className="p-4 bg-neutral-900 border border-neutral-800 rounded-2xl space-y-3">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Gamepad2 size={15} className="text-cyan-400" />
              <h4 className="text-[10px] font-black uppercase tracking-widest text-neutral-300">
                Game In-Game Names (IGN)
              </h4>
            </div>
            {!isEditing && (
              <button
                onClick={() => setIsEditing(true)}
                className="text-[10px] font-black uppercase text-amber-400 hover:underline"
              >
                Edit IGNs
              </button>
            )}
          </div>

          <div className="grid grid-cols-1 gap-2.5">
            <div>
              <label className="text-[9px] font-bold uppercase text-neutral-500 mb-1 block">
                Free Fire IGN
              </label>
              {isEditing ? (
                <input
                  type="text"
                  placeholder="Enter Free Fire IGN"
                  value={ffIgn}
                  onChange={(e) => setFfIgn(e.target.value)}
                  className="w-full bg-black border border-neutral-700 rounded-xl px-3.5 py-2 text-xs font-bold text-white outline-none focus:border-cyan-400"
                />
              ) : (
                <div className="px-3.5 py-2 bg-black/40 border border-neutral-800 rounded-xl text-xs font-bold text-neutral-200">
                  {ffIgn || <span className="text-neutral-600 italic">Not set</span>}
                </div>
              )}
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label className="text-[9px] font-bold uppercase text-neutral-500 mb-1 block">
                  BGMI IGN
                </label>
                {isEditing ? (
                  <input
                    type="text"
                    placeholder="BGMI IGN"
                    value={bgmiIgn}
                    onChange={(e) => setBgmiIgn(e.target.value)}
                    className="w-full bg-black border border-neutral-700 rounded-xl px-3.5 py-2 text-xs font-bold text-white outline-none focus:border-cyan-400"
                  />
                ) : (
                  <div className="px-3.5 py-2 bg-black/40 border border-neutral-800 rounded-xl text-xs font-bold text-neutral-200 truncate">
                    {bgmiIgn || <span className="text-neutral-600 italic">Not set</span>}
                  </div>
                )}
              </div>

              <div>
                <label className="text-[9px] font-bold uppercase text-neutral-500 mb-1 block">
                  COD Mobile IGN
                </label>
                {isEditing ? (
                  <input
                    type="text"
                    placeholder="CODM IGN"
                    value={codmIgn}
                    onChange={(e) => setCodmIgn(e.target.value)}
                    className="w-full bg-black border border-neutral-700 rounded-xl px-3.5 py-2 text-xs font-bold text-white outline-none focus:border-cyan-400"
                  />
                ) : (
                  <div className="px-3.5 py-2 bg-black/40 border border-neutral-800 rounded-xl text-xs font-bold text-neutral-200 truncate">
                    {codmIgn || <span className="text-neutral-600 italic">Not set</span>}
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>

        {/* Security Action */}
        <div className="p-4 bg-neutral-900 border border-neutral-800 rounded-2xl">
          <button
            onClick={handleResetPassword}
            disabled={loading || resetSent}
            className={`w-full py-3 text-[10px] font-black uppercase tracking-widest rounded-xl flex items-center justify-center gap-2 transition-all ${
              resetSent
                ? 'bg-emerald-500/15 text-emerald-400 border border-emerald-500/30'
                : 'bg-black text-white hover:bg-neutral-800 active:scale-[0.98]'
            }`}
          >
            {resetSent ? (
              <>
                <Check size={15} />
                Password Reset Link Sent to Email
              </>
            ) : (
              <>
                <Lock size={15} className="text-amber-400" />
                Change Password via Email Link
              </>
            )}
          </button>
        </div>
      </div>
    </div>
  );
}
